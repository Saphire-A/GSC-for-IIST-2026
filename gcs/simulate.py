"""
simulate.py — CanSat flight simulator with fault injection.

All flight parameters come from config.py defaults and are
overridable via CLI arguments. Nothing is hardcoded here.

Usage
-----
  python simulate.py                        # defaults from config.py
  python simulate.py --lat 12.9716 --lon 77.5946 --apogee 150
  python simulate.py --drop 0.2 --corrupt 0.05 --pause 5
  python simulate.py --log flight_sim.log
  python simulate.py --replay flight_sim.log

Fault modes
-----------
  --drop    N   probability (0-1) that a packet is silently dropped
  --corrupt N   probability (0-1) that a packet has a random bit flipped
  --pause   S   pause for S seconds once during descent (NO LINK test)
  --jitter  S   max random extra delay between packets
"""

import argparse
import math
import random
import sys
import time

import config
from decoder import encode_packet, PACKET_LEN


# ── Flight model ──────────────────────────────────────────────
def flight_profile(
    apogee_m:      float,
    ascent_rate:   float,
    descent_rate:  float,
    lat0:          float,
    lon0:          float,
    wind_lat:      float,
    wind_lon:      float,
    hz:            float,
):
    """
    Generator yielding one telemetry step dict per tick.

    Phase 0  0–2 s      : PAD — sitting still
    Phase 1  2–t_apex s : ASCENT at ascent_rate m/s
    Phase 2  one tick   : APOGEE
    Phase 3  t_apex–end : DESCENT at descent_rate m/s
    Phase 4  final tick : LANDED
    """
    dt          = 1.0 / hz
    ascent_time = apogee_m / ascent_rate   # seconds to reach apogee
    descent_time = apogee_m / descent_rate
    pad_time    = 2.0
    apogee_hold = 0.5                      # seconds to hold at apogee
    total       = pad_time + ascent_time + apogee_hold + descent_time + 1.0

    t = 0.0
    t_ascent_start  = pad_time
    t_apogee_start  = t_ascent_start + ascent_time
    t_descent_start = t_apogee_start + apogee_hold

    while t <= total:
        if t < t_ascent_start:
            state = 0                      # PAD
            alt   = 0.0
            vel   = 0.0
            ax, ay, az = 0.0, 0.0, -1.0

        elif t < t_apogee_start:
            state  = 1                     # ASCENT
            frac   = (t - t_ascent_start) / ascent_time
            alt    = apogee_m * frac
            vel    = -ascent_rate          # negative = upward
            ax     = 0.0
            ay     = random.uniform(-0.05, 0.05)
            az     = -1.5                  # launch G-force

        elif t < t_descent_start:
            state = 2                      # APOGEE
            alt   = apogee_m
            vel   = 0.0
            ax = ay = 0.0
            az = -1.0

        elif alt > 0.0:
            state  = 3                     # DESCENT
            elapsed = t - t_descent_start
            alt    = max(0.0, apogee_m - descent_rate * elapsed)
            vel    = descent_rate + random.uniform(-0.2, 0.2)
            ax     = random.gauss(0, 0.03)
            ay     = random.gauss(0, 0.03)
            az     = -0.95 + random.gauss(0, 0.02)

        else:
            state = 4                      # LANDED
            alt   = 0.0
            vel   = 0.0
            ax, ay, az = 0.0, 0.0, -1.0

        elapsed_drift = max(0.0, t - t_descent_start)
        yield {
            "t":     t,
            "alt":   alt,
            "vel":   vel,
            "lat":   lat0 + wind_lat * elapsed_drift,
            "lon":   lon0 + wind_lon * elapsed_drift,
            "ax":    ax,
            "ay":    ay,
            "az":    az,
            "state": state,
        }
        t += dt


# ── Fault injection ───────────────────────────────────────────
def maybe_corrupt(line: str) -> str:
    """Flip one random bit in the hex payload (CRC will reject it)."""
    if not line.startswith("$"):
        return line
    hex_part, rest = line[1:].split(",", 1)
    raw = bytearray(bytes.fromhex(hex_part))
    idx = random.randrange(len(raw))
    raw[idx] ^= (1 << random.randrange(8))
    return "$" + raw.hex().upper() + "," + rest


# ── CLI ───────────────────────────────────────────────────────
def make_parser() -> argparse.ArgumentParser:
    ap = argparse.ArgumentParser(description="CanSat flight simulator")

    # Launch site
    ap.add_argument("--lat",           type=float, default=config.SIM_LAT0,
                    help=f"launch latitude  (default {config.SIM_LAT0})")
    ap.add_argument("--lon",           type=float, default=config.SIM_LON0,
                    help=f"launch longitude (default {config.SIM_LON0})")

    # Flight profile
    ap.add_argument("--apogee",        type=float, default=config.SIM_APOGEE_M,
                    help=f"apogee altitude m (default {config.SIM_APOGEE_M})")
    ap.add_argument("--ascent-rate",   type=float, default=config.SIM_ASCENT_RATE_MS,
                    dest="ascent_rate",
                    help=f"ascent rate m/s (default {config.SIM_ASCENT_RATE_MS})")
    ap.add_argument("--descent-rate",  type=float, default=config.SIM_DESCENT_RATE_MS,
                    dest="descent_rate",
                    help=f"descent rate m/s (default {config.SIM_DESCENT_RATE_MS})")

    # Wind
    ap.add_argument("--wind-lat",      type=float, default=config.SIM_WIND_DRIFT_LAT,
                    dest="wind_lat",
                    help="northward drift rate deg/s")
    ap.add_argument("--wind-lon",      type=float, default=config.SIM_WIND_DRIFT_LON,
                    dest="wind_lon",
                    help="eastward drift rate deg/s")

    # Battery
    ap.add_argument("--batt-start",    type=float, default=config.SIM_BATT_START_V,
                    dest="batt_start",
                    help=f"initial battery voltage V (default {config.SIM_BATT_START_V})")
    ap.add_argument("--batt-drain",    type=float, default=config.SIM_BATT_DRAIN_PER_PKT,
                    dest="batt_drain",
                    help="V drained per packet")

    # Environment
    ap.add_argument("--pressure-sl",   type=float, default=config.SIM_PRESSURE_SL_PA,
                    dest="pressure_sl",
                    help=f"sea-level pressure Pa (default {config.SIM_PRESSURE_SL_PA})")
    ap.add_argument("--temp-sl",       type=float, default=config.SIM_TEMP_SL_C,
                    dest="temp_sl",
                    help=f"surface temperature °C (default {config.SIM_TEMP_SL_C})")
    ap.add_argument("--temp-lapse",    type=float, default=config.SIM_TEMP_LAPSE,
                    dest="temp_lapse",
                    help="temperature lapse rate °C/m")
    ap.add_argument("--hum-sl",        type=int,   default=config.SIM_HUM_SL,
                    dest="hum_sl",
                    help="surface humidity %%")
    ap.add_argument("--hum-lapse",     type=float, default=config.SIM_HUM_LAPSE,
                    dest="hum_lapse",
                    help="humidity lapse %%/m")
    ap.add_argument("--gas-min",       type=int,   default=config.SIM_GAS_ADC_MIN,
                    dest="gas_min")
    ap.add_argument("--gas-max",       type=int,   default=config.SIM_GAS_ADC_MAX,
                    dest="gas_max")

    # Fault injection
    ap.add_argument("--drop",          type=float, default=0.0,
                    help="packet drop probability 0-1")
    ap.add_argument("--corrupt",       type=float, default=0.0,
                    help="packet corruption probability 0-1")
    ap.add_argument("--pause",         type=float, default=0.0,
                    help="seconds to pause mid-flight (NO LINK test)")
    ap.add_argument("--jitter",        type=float, default=0.05,
                    help="max extra delay between packets s")

    # Transmit rate
    ap.add_argument("--hz",            type=float, default=4.0,
                    help="simulated transmit rate Hz")

    # I/O
    ap.add_argument("--log",           type=str,   default=None,
                    help="also write output to log file")
    ap.add_argument("--replay",        type=str,   default=None,
                    help="replay a raw log file at real-time speed")
    return ap


# ── Main ──────────────────────────────────────────────────────
def main():
    args = make_parser().parse_args()

    if args.replay:
        _replay(args.replay)
        return

    log_fh     = open(args.log, "w", buffering=1) if args.log else None
    pause_done = False
    seq        = 0
    t_boot_ms  = 0

    try:
        for step in flight_profile(
            apogee_m     = args.apogee,
            ascent_rate  = args.ascent_rate,
            descent_rate = args.descent_rate,
            lat0         = args.lat,
            lon0         = args.lon,
            wind_lat     = args.wind_lat,
            wind_lon     = args.wind_lon,
            hz           = args.hz,
        ):
            # NO LINK pause — once during descent
            if args.pause > 0 and step["state"] == 3 and not pause_done and seq > 10:
                sys.stderr.write(f"[sim] PAUSING {args.pause:.1f}s (NO LINK test)\n")
                time.sleep(args.pause)
                pause_done = True

            # Derive environment from altitude
            alt  = step["alt"]
            batt = max(
                config.BATT_MIN_V,
                args.batt_start - seq * args.batt_drain,
            )
            temp = args.temp_sl - alt * args.temp_lapse
            hum  = max(0, min(100, int(args.hum_sl - alt * args.hum_lapse)))
            # Barometric formula: P = P0 * exp(-alt / H)  where H ≈ 8500 m
            pressure = int(args.pressure_sl * math.exp(-alt / 8500.0))
            gas      = random.randint(args.gas_min, args.gas_max)

            line = encode_packet(
                seq      = seq & 0xFFFF,
                t_ms     = t_boot_ms,
                lat      = step["lat"],
                lon      = step["lon"],
                alt_baro = alt,
                alt_gps  = alt + random.uniform(-1, 1),
                velocity = step["vel"],
                ax       = step["ax"],
                ay       = step["ay"],
                az       = step["az"],
                gx       = random.gauss(0, 0.5),
                gy       = random.gauss(0, 0.5),
                gz       = random.gauss(0, 0.5),
                batt     = batt,
                temp     = temp,
                hum      = hum,
                gas      = gas,
                pressure = pressure,
                sats     = 9 if step["state"] >= 1 else 0,
                state    = step["state"],
                rssi     = random.randint(-95, -70),
                snr      = round(random.uniform(5.0, 12.0), 1),
            )

            # Drop fault
            if random.random() < args.drop:
                sys.stderr.write(f"[sim] DROP seq={seq}\n")
                seq       += 1
                t_boot_ms += int(1000 / args.hz)
                continue

            # Corrupt fault
            if random.random() < args.corrupt:
                sys.stderr.write(f"[sim] CORRUPT seq={seq}\n")
                line = maybe_corrupt(line)

            print(line, flush=True)
            if log_fh:
                log_fh.write(line + "\n")
                log_fh.flush()

            seq       += 1
            t_boot_ms += int(1000 / args.hz)

            delay = (1.0 / args.hz) + random.uniform(0, args.jitter)
            time.sleep(delay)

    except KeyboardInterrupt:
        pass
    finally:
        if log_fh:
            log_fh.close()


def _replay(path: str):
    """Replay a raw log at real-time speed based on the t_ms field."""
    from decoder import decode_line, DecodeError
    prev_t_ms = None
    with open(path) as fh:
        for raw_line in fh:
            raw_line = raw_line.rstrip()
            if not raw_line:
                continue
            try:
                p = decode_line(raw_line)
                if prev_t_ms is not None:
                    gap = (p.t_ms - prev_t_ms) / 1000.0
                    if 0 < gap < 5.0:
                        time.sleep(gap)
                prev_t_ms = p.t_ms
            except DecodeError:
                pass
            print(raw_line, flush=True)


if __name__ == "__main__":
    main()
