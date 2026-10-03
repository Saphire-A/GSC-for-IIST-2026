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

# ── Shared pipeline objects (module-level singletons) ─────────
link_state = LinkState()
pkt_queue: queue.Queue = queue.Queue(maxsize=512)

# _cli_args is written by main() into this module's namespace
# AND also stored as an env-var string so the re-imported module
# can recover it when uvicorn spawns the worker.
_cli_args: argparse.Namespace | None = None

# ── WebSocket client registry ─────────────────────────────────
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
        "link_ok":      snap["connected"],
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
            payload = json.dumps(packet_to_dict(pkt, snap))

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
        age  = time.monotonic() - snap["last_rx_time"] if snap["last_rx_time"] else 9999

        msg = json.dumps({
            "type":         "heartbeat",
            "link_ok":      age < 2.0,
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


# ─────────────────────────────────────────────────────────────
# Input source starters
# ─────────────────────────────────────────────────────────────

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
    cmd = [sys.executable, "simulate.py", "--hz", "4"]
    if args.sim_drop:    cmd += ["--drop",    str(args.sim_drop)]
    if args.sim_corrupt: cmd += ["--corrupt", str(args.sim_corrupt)]
    if args.sim_pause:   cmd += ["--pause",   str(args.sim_pause)]

    def _loop():
        """Restart the simulator after each flight so the GCS stays live."""
        while True:
            proc = subprocess.Popen(
                cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                text=True, bufsize=1, cwd=Path(__file__).parent,
            )
            log.info("Simulator PID %d", proc.pid)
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
            log.info("Simulator flight complete — restarting in 2 s")
            link_state.connected = False
            time.sleep(2)   # brief gap so the NO LINK banner triggers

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
    # ── Startup ──────────────────────────────────────────────
    args       = _get_args()
    raw_logger = RawLogger("logs")

    if args.port:
        reader = SerialReader(
            port       = args.port,
            baud       = args.baud,
            pkt_queue  = pkt_queue,
            link_state = link_state,
            raw_logger = raw_logger,
        )
        reader.start()
        log.info("Serial reader on %s", args.port)
    elif args.replay:
        _start_replay(args.replay, raw_logger)
    else:
        _start_simulator(args, raw_logger)

    broadcast_task  = asyncio.create_task(_broadcast_loop())
    heartbeat_task  = asyncio.create_task(_heartbeat_loop())
    log.info("GCS ready → http://localhost:%d", args.http_port)

    yield   # ← server runs here

    # ── Shutdown ─────────────────────────────────────────────
    broadcast_task.cancel()
    heartbeat_task.cancel()
    raw_logger.close()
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
            await ws.receive_text()   # keep alive; client sends pings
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
