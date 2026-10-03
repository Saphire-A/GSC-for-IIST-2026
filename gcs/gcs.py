"""
gcs.py — CanSat Ground Control Station entry point.

Usage
-----
  # Real hardware (adjust COM port)
  python gcs.py --port COM3

  # Pipe from simulator
  python simulate.py --drop 0.1 --corrupt 0.05 | python gcs.py --stdin

  # Replay a saved raw log at real-time speed
  python gcs.py --replay logs/raw_20260103T120000Z.log

  # Generate post-flight KML from SD-card CSV
  python gcs.py --postflight flight.csv --kml postflight.kml

Options
-------
  --port      COM port, e.g. COM3 or /dev/ttyUSB0
  --baud      baud rate (default 115200)
  --stdin     read from stdin instead of serial (for simulator pipe)
  --replay    path to a raw log file (replayed at real-time speed)
  --log-dir   directory for raw logs (default: logs/)
  --kml       path for the live KML file (default: live.kml)
  --no-kml    disable KML writing
  --postflight generate post-flight KML from SD CSV, then exit
"""

import argparse
import logging
import queue
import signal
import sys
import threading
import time

# ── Configure logging before any module imports print anything ──
logging.basicConfig(
    level    = logging.INFO,
    format   = "%(asctime)s [%(levelname)s] %(name)s: %(message)s",
    datefmt  = "%H:%M:%S",
)
log = logging.getLogger("gcs")

from reader    import SerialReader, StdinReader, LinkState, RawLogger
from decoder   import Packet
from dashboard import Dashboard
from kml_writer import (
    write_live_kml,
    write_network_link_kml,
    write_postflight_kml,
)


# ── KML writer helper (runs in main loop) ────────────────────
KML_WRITE_INTERVAL = 1.0   # seconds
KML_MAX_POINTS     = 2000  # trim history to avoid giant files


class GCS:
    def __init__(self, args: argparse.Namespace):
        self._args       = args
        self._link_state = LinkState()
        self._raw_logger = RawLogger(args.log_dir)
        self._pkt_queue  = queue.Queue(maxsize=512)
        self._points     = []        # list of dicts for KML
        self._reader     = None
        self._dashboard  = None
        self._stop       = threading.Event()
        self._last_kml   = 0.0

    # ── Lifecycle ────────────────────────────────────────────
    def start(self):
        # Choose reader
        if self._args.stdin or self._args.replay:
            if self._args.replay:
                # Inject replay into stdin via a subprocess pipe
                self._start_replay_reader()
            else:
                self._reader = StdinReader(
                    pkt_queue  = self._pkt_queue,
                    link_state = self._link_state,
                    raw_logger = self._raw_logger,
                    log_dir    = self._args.log_dir,
                )
        else:
            if not self._args.port:
                log.error("Specify --port, --stdin, or --replay")
                sys.exit(1)
            self._reader = SerialReader(
                port       = self._args.port,
                baud       = self._args.baud,
                pkt_queue  = self._pkt_queue,
                link_state = self._link_state,
                raw_logger = self._raw_logger,
                log_dir    = self._args.log_dir,
            )

        if self._reader:
            self._reader.start()

        # Dashboard
        self._dashboard = Dashboard(self._link_state)
        self._dashboard.start()

        # KML network link (write once)
        if not self._args.no_kml:
            try:
                write_network_link_kml(
                    live_kml_path = self._args.kml,
                    output_path   = "live_network.kml",
                )
            except Exception as exc:
                log.warning("Could not write network link KML: %s", exc)

        log.info("GCS running. Raw log: %s", self._raw_logger.path)
        log.info("Press Ctrl+C to stop.")

    def _start_replay_reader(self):
        """
        For --replay: simulate.py's _replay() writes to stdout, we read stdin.
        Launch the simulator in a thread that pipes into our queue directly.
        """
        import importlib.util, pathlib

        # Import simulate._replay and run it in a thread, printing to our
        # own stdin-piping StdinReader via a local queue bridge.
        #
        # Simplest approach: run simulate.py --replay as a subprocess and
        # attach StdinReader to its stdout.

        import subprocess
        proc = subprocess.Popen(
            [sys.executable, "simulate.py", "--replay", self._args.replay],
            stdout  = subprocess.PIPE,
            stderr  = subprocess.PIPE,
            text    = True,
            bufsize = 1,
        )

        def _pipe():
            for line in proc.stdout:
                line = line.rstrip()
                if not line:
                    continue
                self._raw_logger.write(line)
                from decoder import decode_line, DecodeError
                try:
                    pkt = decode_line(line)
                    self._link_state.update(pkt)
                    try:
                        self._pkt_queue.put_nowait(pkt)
                    except queue.Full:
                        pass
                except DecodeError as exc:
                    log.debug("Decode error: %s", exc)
                    self._link_state.update(None, bad=True)
            self._link_state.connected = False

        t = threading.Thread(target=_pipe, daemon=True, name="ReplayPipe")
        t.start()
        self._link_state.connected = True

    def run(self):
        """Main loop: drain the packet queue and update KML."""
        try:
            while not self._stop.is_set():
                # Drain queue
                while True:
                    try:
                        pkt: Packet = self._pkt_queue.get_nowait()
                        self._on_packet(pkt)
                    except queue.Empty:
                        break

                # Write KML periodically
                if not self._args.no_kml:
                    now = time.monotonic()
                    if now - self._last_kml >= KML_WRITE_INTERVAL and len(self._points) >= 2:
                        self._write_kml()
                        self._last_kml = now

                time.sleep(0.05)

        except KeyboardInterrupt:
            pass
        finally:
            self.stop()

    def stop(self):
        self._stop.set()
        if self._dashboard:
            self._dashboard.stop()
        if self._reader:
            self._reader.stop()
        # Final KML write
        if not self._args.no_kml and len(self._points) >= 2:
            self._write_kml()
        log.info("GCS stopped. Raw log saved to %s", self._raw_logger.path)

    # ── Packet handler ───────────────────────────────────────
    def _on_packet(self, pkt: Packet):
        self._points.append({
            "lat":      pkt.lat,
            "lon":      pkt.lon,
            "alt_baro": pkt.alt_baro,
            "velocity": pkt.velocity,
        })
        # Trim to keep memory bounded
        if len(self._points) > KML_MAX_POINTS:
            self._points = self._points[-KML_MAX_POINTS:]

    # ── KML ──────────────────────────────────────────────────
    def _write_kml(self):
        try:
            write_live_kml(self._points, self._args.kml)
        except RuntimeError as exc:
            # simplekml not installed — warn once then disable
            log.warning("%s  (KML disabled)", exc)
            self._args.no_kml = True
        except Exception as exc:
            log.warning("KML write error: %s", exc)


# ── Entry point ───────────────────────────────────────────────
def main():
    ap = argparse.ArgumentParser(description="CanSat Ground Control Station")
    ap.add_argument("--port",        type=str,  default=None,
                    help="Serial port (e.g. COM3 or /dev/ttyUSB0)")
    ap.add_argument("--baud",        type=int,  default=115_200)
    ap.add_argument("--stdin",       action="store_true",
                    help="Read from stdin (pipe from simulate.py)")
    ap.add_argument("--replay",      type=str,  default=None,
                    help="Replay a raw log file at real-time speed")
    ap.add_argument("--log-dir",     type=str,  default="logs",
                    dest="log_dir")
    ap.add_argument("--kml",         type=str,  default="live.kml",
                    help="Path for the live KML output")
    ap.add_argument("--no-kml",      action="store_true",
                    dest="no_kml",
                    help="Disable KML writing")
    ap.add_argument("--postflight",  type=str,  default=None, metavar="CSV",
                    help="Generate post-flight KML from SD-card CSV then exit")

    args = ap.parse_args()

    # ── Post-flight mode (no dashboard) ──────────────────────
    if args.postflight:
        out = args.kml if args.kml != "live.kml" else "postflight.kml"
        n = write_postflight_kml(args.postflight, out)
        print(f"Post-flight KML: {n} points written to {out}")
        return

    gcs = GCS(args)
    gcs.start()
    gcs.run()


if __name__ == "__main__":
    main()
