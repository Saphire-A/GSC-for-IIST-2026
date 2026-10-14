"""
reader.py — Serial reader thread with auto-reconnect and raw logger.

Responsibilities:
  1. Open the serial port (retry every second if unavailable).
  2. On USB disconnect, detect the error and reconnect automatically.
  3. Write EVERY raw line to disk BEFORE decoding (data is never lost).
  4. Push decoded Packet objects (or None on bad packets) into a queue.
  5. Maintain packet statistics (received, bad, lost via seq gaps).

The main thread / UI never touches the serial port.
"""

import queue
import threading
import time
import logging
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional

import serial
import serial.tools.list_ports

from decoder import Packet, decode_line, DecodeError

log = logging.getLogger(__name__)


# ── Public shared state (thread-safe via lock) ───────────────
@dataclass
class LinkState:
    connected:      bool    = False
    last_rx_time:   float   = 0.0   # time.monotonic()
    packets_rx:     int     = 0
    packets_bad:    int     = 0
    packets_lost:   int     = 0     # gaps in seq
    last_seq:       int     = -1
    last_packet:    Optional[Packet] = None

    _lock: threading.Lock = field(default_factory=threading.Lock, repr=False)

    def reset_seq(self):
        """Call before a simulator restart to avoid false packet-loss warnings."""
        with self._lock:
            self.last_seq    = -1
            self.packets_rx   = 0
            self.packets_bad  = 0
            self.packets_lost = 0

    def update(self, pkt: Optional[Packet], bad: bool = False):
        with self._lock:
            self.last_rx_time = time.monotonic()
            if bad:
                self.packets_bad += 1
                return
            self.packets_rx += 1
            self.last_packet = pkt
            if pkt is not None:
                if self.last_seq >= 0:
                    gap = (pkt.seq - self.last_seq - 1) & 0xFFFF
                    if gap > 0:
                        self.packets_lost += gap
                        log.warning("seq gap: expected %d got %d (%d lost)",
                                    (self.last_seq + 1) & 0xFFFF, pkt.seq, gap)
                self.last_seq = pkt.seq

    def snapshot(self) -> dict:
        with self._lock:
            total = self.packets_rx + self.packets_lost
            loss_pct = 100.0 * self.packets_lost / total if total > 0 else 0.0
            return {
                "connected":    self.connected,
                "last_rx_time": self.last_rx_time,
                "packets_rx":   self.packets_rx,
                "packets_bad":  self.packets_bad,
                "packets_lost": self.packets_lost,
                "loss_pct":     loss_pct,
                "last_packet":  self.last_packet,
            }


# ── Raw-line logger ──────────────────────────────────────────
class RawLogger:
    """
    Logs every line received from the bridge to a timestamped file.
    Written BEFORE decoding — the data is safe even if the parser crashes.
    """

    def __init__(self, log_dir: str = "logs"):
        self._dir  = Path(log_dir)
        self._dir.mkdir(parents=True, exist_ok=True)
        ts = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
        self._path = self._dir / f"raw_{ts}.log"
        self._fh   = self._path.open("w", buffering=1)   # line-buffered
        log.info("Raw log: %s", self._path)

    def write(self, line: str):
        self._fh.write(line + "\n")

    def close(self):
        self._fh.close()

    @property
    def path(self) -> Path:
        return self._path


# ── Reader thread ────────────────────────────────────────────
class SerialReader(threading.Thread):
    """
    Background thread that owns the serial port.

    Args:
        port:       COM port name, e.g. "COM3" or "/dev/ttyUSB0"
        baud:       baud rate (default 115200)
        pkt_queue:  queue.Queue where decoded Packet objects are pushed
        link_state: shared LinkState updated on every line
        raw_logger: RawLogger instance (created internally if None)
        log_dir:    directory for the raw log (used if raw_logger is None)
    """

    RECONNECT_INTERVAL = 1.0   # seconds between reconnect attempts

    def __init__(
        self,
        port:       str,
        baud:       int           = 115_200,
        pkt_queue:  queue.Queue   = None,
        link_state: LinkState     = None,
        raw_logger: RawLogger     = None,
        log_dir:    str           = "logs",
    ):
        super().__init__(daemon=True, name="SerialReader")
        self._port        = port
        self._baud        = baud
        self._queue       = pkt_queue  if pkt_queue  is not None else queue.Queue(maxsize=256)
        self._state       = link_state if link_state is not None else LinkState()
        self._logger      = raw_logger if raw_logger is not None else RawLogger(log_dir)
        self._stop_event  = threading.Event()
        self._gs_callback = None   # optional callable(line) for #GS: sideband lines

    # ── Public API ───────────────────────────────────────────
    @property
    def queue(self) -> queue.Queue:
        return self._queue

    @property
    def link_state(self) -> LinkState:
        return self._state

    @property
    def raw_log_path(self) -> Path:
        return self._logger.path

    def stop(self):
        self._stop_event.set()

    # ── Thread body ──────────────────────────────────────────
    def run(self):
        log.info("Reader thread started on %s @ %d baud", self._port, self._baud)
        while not self._stop_event.is_set():
            try:
                self._open_and_read()
            except Exception as exc:
                log.warning("Reader exception: %s — retrying in %.1fs",
                            exc, self.RECONNECT_INTERVAL)
            finally:
                with threading.Lock():
                    self._state.connected = False
            if not self._stop_event.is_set():
                time.sleep(self.RECONNECT_INTERVAL)

        self._logger.close()
        log.info("Reader thread stopped")

    def _open_and_read(self):
        log.info("Opening %s …", self._port)
        with serial.Serial(
            self._port,
            self._baud,
            timeout=2.0,
        ) as ser:
            self._state.connected = True
            log.info("Port open")
            while not self._stop_event.is_set():
                try:
                    raw = ser.readline()
                except serial.SerialException as exc:
                    raise RuntimeError(f"serial read error: {exc}") from exc

                if not raw:
                    continue   # timeout — loop and check stop_event

                line = raw.decode("ascii", errors="replace").strip()
                if not line:
                    continue

                # Skip informational lines from the bridge
                if line.startswith("#"):
                    log.info("Bridge: %s", line)
                    # Pass GS sideband lines to optional callback
                    if self._gs_callback and line.startswith("#GS"):
                        self._gs_callback(line)
                    continue

                # ① Log raw BEFORE decoding
                self._logger.write(line)

                # ② Decode
                try:
                    pkt = decode_line(line)
                    self._state.update(pkt)
                    # Non-blocking push; drop if the queue is full
                    try:
                        self._queue.put_nowait(pkt)
                    except queue.Full:
                        log.warning("Packet queue full — dropping packet")
                except DecodeError as exc:
                    log.debug("Decode error: %s", exc)
                    self._state.update(None, bad=True)


# ── Stdin reader (for simulator piping) ─────────────────────
class StdinReader(threading.Thread):
    """
    Same interface as SerialReader but reads from stdin.
    Use with:  python simulate.py | python gcs.py --stdin
    """

    def __init__(
        self,
        pkt_queue:  queue.Queue = None,
        link_state: LinkState   = None,
        raw_logger: RawLogger   = None,
        log_dir:    str         = "logs",
    ):
        super().__init__(daemon=True, name="StdinReader")
        self._queue  = pkt_queue  if pkt_queue  is not None else queue.Queue(maxsize=256)
        self._state  = link_state if link_state is not None else LinkState()
        self._logger = raw_logger if raw_logger is not None else RawLogger(log_dir)
        self._stop_event = threading.Event()

    @property
    def queue(self) -> queue.Queue:
        return self._queue

    @property
    def link_state(self) -> LinkState:
        return self._state

    @property
    def raw_log_path(self) -> Path:
        return self._logger.path

    def stop(self):
        self._stop_event.set()

    def run(self):
        import sys
        self._state.connected = True
        log.info("StdinReader started")
        for line in sys.stdin:
            if self._stop_event.is_set():
                break
            line = line.strip()
            if not line or line.startswith("#"):
                continue
            self._logger.write(line)
            try:
                pkt = decode_line(line)
                self._state.update(pkt)
                try:
                    self._queue.put_nowait(pkt)
                except queue.Full:
                    pass
            except DecodeError as exc:
                log.debug("Decode error: %s", exc)
                self._state.update(None, bad=True)
        self._state.connected = False
        self._logger.close()
        log.info("StdinReader stopped")
