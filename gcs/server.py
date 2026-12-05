"""
server.py — CanSat GCS FastAPI backend.

Usage
-----
  python server.py                          # simulator (default)
  python server.py --port COM3              # real hardware
  python server.py --replay logs/raw_*.log  # replay saved log
  python server.py --sim-drop 0.15 --sim-corrupt 0.05 --sim-pause 5
"""

import argparse
import asyncio
import csv
import json
import logging
import os
import queue
import subprocess
import sys
import threading
import time
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Set

import uvicorn
from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from decoder import DecodeError, Packet, decode_line
from reader import LinkState, RawLogger, SerialReader
import config as gcs_config

# ── Logging ───────────────────────────────────────────────────
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
    datefmt="%H:%M:%S",
)
log = logging.getLogger("server")

# ── CSV logger ────────────────────────────────────────────────
CSV_FIELDS = [
    "seq", "t_ms",
    "lat", "lon", "alt_baro", "alt_gps",
    "velocity",
    "ax", "ay", "az",
    "gx", "gy", "gz",
    "batt", "temp", "hum", "gas", "pressure",
    "sats", "state", "state_name",
    "rssi", "snr",
    "packets_rx", "packets_bad", "packets_lost", "loss_pct",
]

class CsvLogger:
    """Writes one decoded packet per row to a timestamped CSV file."""

    def __init__(self, log_dir: str = "logs"):
        from datetime import datetime, timezone
        self._dir = Path(log_dir)
        self._dir.mkdir(parents=True, exist_ok=True)
        ts = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
        self._path = self._dir / f"flight_{ts}.csv"
        self._fh   = self._path.open("w", newline="", buffering=1)
        self._writer = csv.DictWriter(self._fh, fieldnames=CSV_FIELDS)
        self._writer.writeheader()
        log.info("CSV log: %s", self._path)

    def write(self, row: dict):
        # Only keep the fields we care about (drop link_ok and ws-only fields)
        self._writer.writerow({k: row[k] for k in CSV_FIELDS if k in row})

    def close(self):
        self._fh.close()

    @property
    def path(self) -> Path:
        return self._path


# ── Shared pipeline objects (module-level singletons) ─────────
link_state = LinkState()
pkt_queue: queue.Queue = queue.Queue(maxsize=512)
csv_logger: CsvLogger | None = None   # created in lifespan
ground_station_coords: dict | None = None  # {lat, lon} from frontend geolocation
simulator_process: subprocess.Popen | None = None  # Track simulator process
simulator_lock = threading.Lock()  # Protect simulator restart

# ── Ground station GPS state ──────────────────────────────────
# Updated from real #GS: serial lines (source="lora") or browser fallback (source="browser")
_gs_lock = threading.Lock()
_gs_state: dict = {
    "lat":    None,
    "lon":    None,
    "alt":    None,
    "sats":   None,
    "source": "none",   # "lora" | "browser" | "none"
    "fix":    False,
}
_gs_changed = threading.Event()   # set when _gs_state is updated

# ── Simulator restart debounce ────────────────────────────────
# Prevents rapid watchPosition callbacks from killing the simulator repeatedly
_last_sim_restart: float = 0.0
_SIM_RESTART_COOLDOWN_S = 10.0   # minimum seconds between GPS-triggered restarts

# ── Runtime mode ─────────────────────────────────────────────
# Set in lifespan, read by frontend via GET /api/mode
_runtime_mode: str = "simulator"   # "simulator" | "hardware" | "replay"

# ── Ground station coords wait event (simulator mode only) ───
# Browser posts GPS → this fires → simulator starts with real coords
_gs_coords_ready = threading.Event()

# ── WebSocket client registry ─────────────────────────────────
_cli_args: argparse.Namespace | None = None
_clients: Set[WebSocket] = set()
_clients_lock = threading.Lock()


# ─────────────────────────────────────────────────────────────
# Helpers
# ─────────────────────────────────────────────────────────────

def _get_args() -> argparse.Namespace:
    """Return CLI args, rebuilding from env-var if re-imported by uvicorn."""
    global _cli_args
    if _cli_args is not None:
        return _cli_args

    # uvicorn re-imports this module; recover args from env
    ap = _make_parser()
    raw = os.environ.get("CANSAT_GCS_ARGS", "")
    _cli_args = ap.parse_args(raw.split() if raw else [])
    return _cli_args


def _make_parser() -> argparse.ArgumentParser:
    ap = argparse.ArgumentParser(description="CanSat GCS server")
    ap.add_argument("--port",        type=str,   default=None)
    ap.add_argument("--baud",        type=int,   default=115_200)
    ap.add_argument("--replay",      type=str,   default=None)
    ap.add_argument("--sim-drop",    type=float, default=0.0,  dest="sim_drop")
    ap.add_argument("--sim-corrupt", type=float, default=0.0,  dest="sim_corrupt")
    ap.add_argument("--sim-pause",   type=float, default=0.0,  dest="sim_pause")
    ap.add_argument("--http-port",   type=int,   default=8000, dest="http_port")
    return ap


def _link_ok(snap: dict) -> bool:
    """True only when a decoded packet arrived within LINK_TIMEOUT_S (not merely serial-port open)."""
    last = snap.get("last_rx_time") or 0
    if not last:
        return False
    return (time.monotonic() - last) < gcs_config.LINK_TIMEOUT_S


def packet_to_dict(pkt: Packet, snap: dict) -> dict:
    return {
        "seq":        pkt.seq,
        "t_ms":       pkt.t_ms,
        "lat":        round(pkt.lat,      6),
        "lon":        round(pkt.lon,      6),
        "alt_baro":   round(pkt.alt_baro, 2),
        "alt_gps":    round(pkt.alt_gps,  2),
        "velocity":   round(pkt.velocity, 3),
        "ax":         round(pkt.ax,       4),
        "ay":         round(pkt.ay,       4),
        "az":         round(pkt.az,       4),
        "gx":         round(pkt.gx,       2),
        "gy":         round(pkt.gy,       2),
        "gz":         round(pkt.gz,       2),
        "batt":       round(pkt.batt,     3),
        "temp":       round(pkt.temp,     2),
        "hum":        pkt.hum,
        "gas":        pkt.gas,
        "pressure":   pkt.pressure,
        "sats":       pkt.sats,
        "state":      pkt.state,
        "state_name": pkt.state_name,
        "rssi":       pkt.rssi,
        "snr":        round(pkt.snr, 1),
        "packets_rx":   snap["packets_rx"],
        "packets_bad":  snap["packets_bad"],
        "packets_lost": snap["packets_lost"],
        "loss_pct":     round(snap["loss_pct"], 1),
        "link_ok":      _link_ok(snap),
    }


# ─────────────────────────────────────────────────────────────
# Async broadcast tasks
# ─────────────────────────────────────────────────────────────

async def _broadcast_loop():
    while True:
        await asyncio.sleep(0.02)
        while True:
            try:
                pkt: Packet = pkt_queue.get_nowait()
            except queue.Empty:
                break

            snap    = link_state.snapshot()
            row     = packet_to_dict(pkt, snap)
            payload = json.dumps(row)

            # ── CSV log ───────────────────────────────────────
            if csv_logger is not None:
                csv_logger.write(row)

            dead = set()
            with _clients_lock:
                clients_copy = set(_clients)
            for ws in clients_copy:
                try:
                    await ws.send_text(payload)
                except Exception:
                    dead.add(ws)
            with _clients_lock:
                _clients.difference_update(dead)


async def _heartbeat_loop():
    while True:
        await asyncio.sleep(0.5)
        snap = link_state.snapshot()
        last = snap["last_rx_time"]
        age  = time.monotonic() - last if last else 9999

        msg = json.dumps({
            "type":         "heartbeat",
            "link_ok":      _link_ok(snap),
            "age_s":        round(age, 2),
            "packets_rx":   snap["packets_rx"],
            "packets_bad":  snap["packets_bad"],
            "packets_lost": snap["packets_lost"],
            "loss_pct":     round(snap["loss_pct"], 1),
        })

        dead = set()
        with _clients_lock:
            clients_copy = set(_clients)
        for ws in clients_copy:
            try:
                await ws.send_text(msg)
            except Exception:
                dead.add(ws)
        with _clients_lock:
            _clients.difference_update(dead)


async def _gs_broadcast_loop():
    """Push GS position to all clients whenever it changes."""
    loop = asyncio.get_event_loop()
    while True:
        # Poll the threading.Event every 0.2 s from async context
        await asyncio.sleep(0.2)
        if not _gs_changed.is_set():
            continue
        _gs_changed.clear()

        with _gs_lock:
            state = dict(_gs_state)

        if state["lat"] is None:
            continue

        msg = json.dumps({
            "type":   "gs_update",
            "lat":    round(state["lat"],  6),
            "lon":    round(state["lon"],  6),
            "alt":    round(state["alt"],  1) if state["alt"] is not None else None,
            "sats":   state["sats"],
            "source": state["source"],
            "fix":    state["fix"],
        })

        dead = set()
        with _clients_lock:
            clients_copy = set(_clients)
        for ws in clients_copy:
            try:
                await ws.send_text(msg)
            except Exception:
                dead.add(ws)
        with _clients_lock:
            _clients.difference_update(dead)


# ─────────────────────────────────────────────────────────────
# Input source starters
# ─────────────────────────────────────────────────────────────

def _parse_gs_line(line: str):
    """
    Parse ground station GPS sideband lines emitted by ground_bridge.ino.

    Formats:
      #GS:<lat>,<lon>,<alt>,<sats>   — valid fix
      #GS_NOFIX:<sats>               — GPS present, acquiring
    Updates _gs_state in place and broadcasts to WS clients.
    """
    global ground_station_coords
    with _gs_lock:
        if line.startswith("#GS:"):
            try:
                parts = line[4:].split(",")
                lat, lon, alt, sats = float(parts[0]), float(parts[1]), float(parts[2]), int(parts[3])
                _gs_state.update(lat=lat, lon=lon, alt=alt, sats=sats, source="lora", fix=True)
                ground_station_coords = {"lat": lat, "lon": lon}
                _gs_changed.set()
                log.info("GS GPS fix  lat=%.6f lon=%.6f alt=%.1f sats=%d", lat, lon, alt, sats)
            except (IndexError, ValueError) as exc:
                log.debug("Bad #GS line: %s — %s", line, exc)

        elif line.startswith("#GS_NOFIX:"):
            try:
                sats = int(line[10:])
                _gs_state.update(sats=sats, source="lora", fix=False)
                log.debug("GS GPS acquiring, sats=%d", sats)
            except ValueError:
                pass


def _make_feeder(proc: subprocess.Popen, raw_logger: RawLogger, name: str):
    """Return a thread that pipes proc.stdout into the pipeline."""
    def _feed():
        for line in proc.stdout:
            line = line.strip()
            if not line:
                continue
            raw_logger.write(line)
            try:
                pkt = decode_line(line)
                link_state.update(pkt)
                try:
                    pkt_queue.put_nowait(pkt)
                except queue.Full:
                    pass
            except DecodeError as exc:
                log.debug("Decode error: %s", exc)
                link_state.update(None, bad=True)
        link_state.connected = False
        log.info("%s finished", name)

    t = threading.Thread(target=_feed, daemon=True, name=name)
    t.start()
    link_state.connected = True
    return t


def _start_simulator(args: argparse.Namespace, raw_logger: RawLogger):
    global simulator_process

    def _build_cmd():
        cmd = [sys.executable, "simulate.py", "--hz", "4"]
        if ground_station_coords:
            cmd += ["--lat", str(ground_station_coords["lat"])]
            cmd += ["--lon", str(ground_station_coords["lon"])]
        if args.sim_drop:    cmd += ["--drop",    str(args.sim_drop)]
        if args.sim_corrupt: cmd += ["--corrupt", str(args.sim_corrupt)]
        if args.sim_pause:   cmd += ["--pause",   str(args.sim_pause)]
        return cmd

    def _loop():
        """
        Wait up to 5 seconds for the browser to POST real GPS coords,
        then start the simulator using those coords as the launch site.
        On subsequent restarts, use whatever coords are current.
        """
        global _last_sim_restart

        # Wait for browser GPS before starting — no default fallback.
        # This prevents a ghost flight at default coords before real GPS arrives.
        log.info("Simulator waiting for browser GPS location (no timeout)...")
        _gs_coords_ready.wait()
        log.info("Browser GPS received — launching simulator at lat=%.6f lon=%.6f",
                 ground_station_coords["lat"], ground_station_coords["lon"])

        while True:
            # Reset seq counter so restarts don't show false packet loss
            link_state.reset_seq()

            with simulator_lock:
                current_cmd = _build_cmd()
                proc = subprocess.Popen(
                    current_cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                    text=True, bufsize=1, cwd=Path(__file__).parent,
                )
                simulator_process = proc
                _last_sim_restart = time.monotonic()   # mark restart time for cooldown
                log.info("Simulator PID %d  lat=%s lon=%s",
                         proc.pid,
                         ground_station_coords["lat"] if ground_station_coords else "default",
                         ground_station_coords["lon"] if ground_station_coords else "default")
                link_state.connected = True

            for line in proc.stdout:
                line = line.strip()
                if not line:
                    continue
                raw_logger.write(line)
                try:
                    pkt = decode_line(line)
                    link_state.update(pkt)
                    try:
                        pkt_queue.put_nowait(pkt)
                    except queue.Full:
                        pass
                except DecodeError as exc:
                    log.debug("Decode error: %s", exc)
                    link_state.update(None, bad=True)

            log.info("Simulator flight complete — CanSat landed, simulation stopped")
            link_state.connected = False
            break

    t = threading.Thread(target=_loop, daemon=True, name="SimFeeder")
    t.start()


def _start_replay(path: str, raw_logger: RawLogger):
    proc = subprocess.Popen(
        [sys.executable, "simulate.py", "--replay", path],
        stdout=subprocess.PIPE, stderr=subprocess.PIPE,
        text=True, bufsize=1, cwd=Path(__file__).parent,
    )
    log.info("Replay PID %d from %s", proc.pid, path)
    _make_feeder(proc, raw_logger, "ReplayFeeder")
    return proc


# ─────────────────────────────────────────────────────────────
# Lifespan (modern, no deprecation warning)
# ─────────────────────────────────────────────────────────────

@asynccontextmanager
async def lifespan(app: FastAPI):
    global _runtime_mode, csv_logger
    # ── Startup ──────────────────────────────────────────────
    args       = _get_args()
    raw_logger = RawLogger("logs")
    csv_logger = CsvLogger("logs")

    if args.port:
        _runtime_mode = "hardware"
        reader = SerialReader(
            port       = args.port,
            baud       = args.baud,
            pkt_queue  = pkt_queue,
            link_state = link_state,
            raw_logger = raw_logger,
        )
        reader._gs_callback = _parse_gs_line   # wire GS sideband parser
        reader.start()
        log.info("Hardware mode — serial reader on %s", args.port)
    elif args.replay:
        _runtime_mode = "replay"
        _start_replay(args.replay, raw_logger)
        log.info("Replay mode — %s", args.replay)
    else:
        _runtime_mode = "simulator"
        _start_simulator(args, raw_logger)
        log.info("Simulator mode — waiting for browser GPS before first launch")

    broadcast_task  = asyncio.create_task(_broadcast_loop())
    heartbeat_task  = asyncio.create_task(_heartbeat_loop())
    gs_task         = asyncio.create_task(_gs_broadcast_loop())
    log.info("GCS ready → http://localhost:%d", args.http_port)

    yield   # ← server runs here

    # ── Shutdown ─────────────────────────────────────────────
    broadcast_task.cancel()
    heartbeat_task.cancel()
    gs_task.cancel()
    raw_logger.close()
    if csv_logger is not None:
        csv_logger.close()
    log.info("GCS stopped")


# ─────────────────────────────────────────────────────────────
# FastAPI app
# ─────────────────────────────────────────────────────────────

app = FastAPI(title="CanSat GCS", lifespan=lifespan)


@app.websocket("/ws")
async def websocket_endpoint(ws: WebSocket):
    await ws.accept()
    with _clients_lock:
        _clients.add(ws)
    log.info("WS client connected  (%d total)", len(_clients))
    try:
        while True:
            # Keep the connection alive by waiting for any client message.
            # The client doesn't need to send anything — we just need this
            # loop to block so the connection stays open.
            # Use a timeout so we can detect a dead connection gracefully.
            try:
                await asyncio.wait_for(ws.receive_text(), timeout=30.0)
            except asyncio.TimeoutError:
                # No message from client in 30 s — that's fine, just loop
                pass
    except WebSocketDisconnect:
        pass
    finally:
        with _clients_lock:
            _clients.discard(ws)
        log.info("WS client disconnected (%d total)", len(_clients))


# ── Static frontend ───────────────────────────────────────────
STATIC_DIR = Path(__file__).parent / "frontend" / "dist"


@app.get("/api/config")
async def get_config():
    """Serve all GCS thresholds and hardware config to the frontend."""
    return JSONResponse(gcs_config.to_dict())


@app.get("/api/mode")
async def get_mode():
    """
    Tell the frontend which input mode is active.
    simulator → show browser GPS prompt, use laptop location
    hardware  → GPS comes from LoRa ground bridge, hide browser prompt
    replay    → replaying a saved log
    """
    return JSONResponse({
        "mode": _runtime_mode,
        "gs_ready": ground_station_coords is not None,
    })


@app.post("/api/ground-station")
async def set_ground_station(data: dict):
    """
    Receive ground station coordinates from the frontend.

    In simulator mode:  called by browser navigator.geolocation — real laptop GPS.
    In hardware mode:   ignored — GS coords come from LoRa #GS: lines instead.
    """
    global ground_station_coords, simulator_process, _last_sim_restart

    if "lat" not in data or "lon" not in data:
        return JSONResponse({"status": "error", "message": "Missing lat/lon"}, status_code=400)

    lat, lon = float(data["lat"]), float(data["lon"])

    # Only accept browser GPS in simulator mode
    # In hardware mode, GS coords come from the LoRa ground bridge GPS
    if _runtime_mode == "hardware":
        log.info("Hardware mode — ignoring browser GPS (%.6f, %.6f)", lat, lon)
        return JSONResponse({"status": "ignored", "reason": "hardware mode uses LoRa GS GPS"})

    ground_station_coords = {"lat": lat, "lon": lon}
    log.info("GS coords from browser GPS: lat=%.6f lon=%.6f", lat, lon)

    # Update GS state so the frontend gets a gs_update WebSocket message
    with _gs_lock:
        _gs_state.update(lat=lat, lon=lon, alt=0.0, sats=0, source="browser", fix=True)
        _gs_changed.set()

    # Signal the simulator startup thread that coords are ready
    # (no-op if already set — just updates ground_station_coords for next restart)
    _gs_coords_ready.set()

    # Restart simulator if already running so it uses the new location.
    # Debounced: watchPosition fires repeatedly — only restart once per cooldown window
    # to avoid killing the simulator on every GPS update.
    now = time.monotonic()
    with simulator_lock:
        elapsed = now - _last_sim_restart
        if simulator_process and simulator_process.poll() is None:
            if elapsed >= _SIM_RESTART_COOLDOWN_S:
                log.info("Restarting simulator with browser GPS coords (cooldown elapsed)...")
                _last_sim_restart = now
                simulator_process.terminate()
                try:
                    simulator_process.wait(timeout=2)
                except subprocess.TimeoutExpired:
                    simulator_process.kill()
                simulator_process = None
            else:
                log.debug(
                    "GS coords updated (%.6f, %.6f) — skipping simulator restart, "
                    "cooldown %.0fs remaining",
                    lat, lon, _SIM_RESTART_COOLDOWN_S - elapsed,
                )

    return JSONResponse({"status": "ok", "lat": lat, "lon": lon, "mode": _runtime_mode})


@app.get("/")
async def serve_index():
    index = STATIC_DIR / "index.html"
    if index.exists():
        return FileResponse(str(index))
    return JSONResponse({
        "status":   "GCS backend running",
        "frontend": "not built yet — run: cd gcs/frontend && npm install && npm run build",
    })


@app.get("/{full_path:path}")
async def serve_static(full_path: str):
    """Serve any file from dist/ (JS chunks, CSS, assets)."""
    target = STATIC_DIR / full_path
    if target.exists() and target.is_file():
        return FileResponse(str(target))
    # SPA fallback
    index = STATIC_DIR / "index.html"
    if index.exists():
        return FileResponse(str(index))
    return JSONResponse({"error": "not found"}, status_code=404)


# ─────────────────────────────────────────────────────────────
# Entry point
# ─────────────────────────────────────────────────────────────

def main():
    global _cli_args
    _cli_args = _make_parser().parse_args()

    # Encode args as env-var so the re-imported module can recover them
    parts = []
    if _cli_args.port:        parts += ["--port",        _cli_args.port]
    if _cli_args.baud != 115_200: parts += ["--baud",    str(_cli_args.baud)]
    if _cli_args.replay:      parts += ["--replay",      _cli_args.replay]
    if _cli_args.sim_drop:    parts += ["--sim-drop",    str(_cli_args.sim_drop)]
    if _cli_args.sim_corrupt: parts += ["--sim-corrupt", str(_cli_args.sim_corrupt)]
    if _cli_args.sim_pause:   parts += ["--sim-pause",   str(_cli_args.sim_pause)]
    parts += ["--http-port", str(_cli_args.http_port)]
    os.environ["CANSAT_GCS_ARGS"] = " ".join(parts)

    uvicorn.run(
        "server:app",
        host      = "0.0.0.0",
        port      = _cli_args.http_port,
        log_level = "warning",
        reload    = False,
    )


if __name__ == "__main__":
    main()
