"""
simulate.py — CanSat flight simulator with fault injection.

All flight parameters come from config.py defaults and are overridable
via CLI arguments. Nothing is hardcoded here.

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
from decoder import encode_packet


# ── Flight model ──────────────────────────────────────────────
def enu_to_latlon(east: float, north: float, lat0: float, lon0: float) -> tuple[float, float]:
    """Convert ENU coordinates (meters) to latitude/longitude."""
    R = 6371000
    lat = lat0 + math.degrees(north / R)
    lon = lon0 + math.degrees(east / (R * math.cos(math.radians(lat0))))
    return lat, lon


def flight_profile(
    apogee_m: float, ascent_rate: float, descent_rate: float,
    lat0: float, lon0: float, wind_lat: float, wind_lon: float, hz: float,
):
    """
    Generator yielding one telemetry step dict per tick.

    Phase 0: PAD · Phase 1: ASCENT (vertical) · Phase 2: APOGEE
    Phase 3: DESCENT (ballistic w/ wind) · Phase 4: LANDED
    """
    dt = 1.0 / hz
    pad_time, apogee_hold = 2.0, 0.5
    ascent_t = apogee_m / ascent_rate
    descent_t = apogee_m / descent_rate
    total = pad_time + ascent_t + apogee_hold + descent_t + 1.0

    t_asc = pad_time
    t_ape = t_asc + ascent_t
    t_des = t_ape + apogee_hold
    t_land = t_des + descent_t

    east = north = 0.0          # ENU position
    d_e_vel = d_n_vel = 0.0     # descent horizontal velocity
    drag = 0.15                 # wind-coupling factor

    t = 0.0
    while t <= total:
        if t < t_asc or t >= t_land:                    # PAD / LANDED
            state = 0 if t < t_asc else 4
            alt = vel = 0.0
            ax = ay = 0.0
            az = -1.0
        elif t < t_ape:                                 # ASCENT — perfectly vertical
            state = 1
            alt = apogee_m * (t - t_asc) / ascent_t
            vel = -ascent_rate
            east = north = 0.0
            ax = ay = 0.0
            az = -1.5
        elif t < t_des:                                 # APOGEE — release point
            state, alt, vel = 2, apogee_m, 0.0
            ax = ay = 0.0
            az = -1.0
            d_e_vel = d_n_vel = 0.0                     # start descent at zero velocity
        else:                                           # DESCENT — chute at terminal vel
            state = 3
            alt = max(0.0, apogee_m - descent_rate * (t - t_des))
            vel = descent_rate
            e_acc = (wind_lon - d_e_vel) * drag
            n_acc = (wind_lat - d_n_vel) * drag
            d_e_vel += e_acc * dt
            d_n_vel += n_acc * dt
            east  += d_e_vel * dt
            north += d_n_vel * dt
            ax, ay, az = e_acc, n_acc, -1.0             # near 1g — chute absorbs gravity

        lat, lon = enu_to_latlon(east, north, lat0, lon0)
        yield {
            "t": t, "alt": alt, "vel": vel, "lat": lat, "lon": lon,
            "ax": ax, "ay": ay, "az": az, "state": state,
        }
        t += dt


# ── Fault injection ───────────────────────────────────────────
def maybe_corrupt(line: str) -> str:
    """Flip one random bit in the hex payload (CRC will reject it)."""
    if not line.startswith("$"):
        return line
    hex_part, rest = line[1:].split(",", 1)
    raw = bytearray.fromhex(hex_part)
    raw[random.randrange(len(raw))] ^= 1 << random.randrange(8)
    return f"${raw.hex().upper()},{rest}"


# ── CLI ───────────────────────────────────────────────────────
# (flag, type, config attr, help — {d} = default value)
_PROFILE_ARGS = [
    ("--lat",          float, "SIM_LAT0",               "launch latitude (default {d})"),
    ("--lon",          float, "SIM_LON0",               "launch longitude (default {d})"),
    ("--apogee",       float, "SIM_APOGEE_M",           "apogee altitude m (default {d})"),
    ("--ascent-rate",  float, "SIM_ASCENT_RATE_MS",     "ascent rate m/s (default {d})"),
    ("--descent-rate", float, "SIM_DESCENT_RATE_MS",    "descent rate m/s (default {d})"),
    ("--wind-lat",     float, "SIM_WIND_DRIFT_LAT",     "northward drift rate m/s during descent"),
    ("--wind-lon",     float, "SIM_WIND_DRIFT_LON",     "eastward drift rate m/s during descent"),
    ("--batt-start",   float, "SIM_BATT_START_V",       "initial battery voltage V (default {d})"),
    ("--batt-drain",   float, "SIM_BATT_DRAIN_PER_PKT", "V drained per packet"),
    ("--pressure-sl",  float, "SIM_PRESSURE_SL_PA",     "sea-level pressure Pa (default {d})"),
    ("--temp-sl",      float, "SIM_TEMP_SL_C",          "surface temperature °C (default {d})"),
    ("--temp-lapse",   float, "SIM_TEMP_LAPSE",         "temperature lapse rate °C/m"),
    ("--hum-sl",       int,   "SIM_HUM_SL",             "surface humidity %%"),
    ("--hum-lapse",    float, "SIM_HUM_LAPSE",          "humidity lapse %%/m"),
    ("--gas-min",      int,   "SIM_GAS_ADC_MIN",        "gas ADC min"),
    ("--gas-max",      int,   "SIM_GAS_ADC_MAX",        "gas ADC max"),
]


def make_parser() -> argparse.ArgumentParser:
    ap = argparse.ArgumentParser(description="CanSat flight simulator")
    for flag, typ, attr, help_fmt in _PROFILE_ARGS:
        d = getattr(config, attr)
        ap.add_argument(flag, type=typ, default=d,
                        help=help_fmt.format(d=d) if "{d}" in help_fmt else help_fmt)
    ap.add_argument("--drop",    type=float, default=0.0, help="packet drop probability 0-1")
    ap.add_argument("--corrupt", type=float, default=0.0, help="packet corruption probability 0-1")
    ap.add_argument("--pause",   type=float, default=0.0, help="seconds to pause mid-flight (NO LINK test)")
    ap.add_argument("--jitter",  type=float, default=0.05, help="max extra delay between packets s")
    ap.add_argument("--hz",      type=float, default=4.0, help="simulated transmit rate Hz")
    ap.add_argument("--log",     type=str,   default=None, help="also write output to log file")
    ap.add_argument("--replay",  type=str,   default=None, help="replay a raw log file at real-time speed")
    return ap


# ── Main ──────────────────────────────────────────────────────
def main():
    args = make_parser().parse_args()
    if args.replay:
        _replay(args.replay)
        return

    log_fh    = open(args.log, "w", buffering=1) if args.log else None
    pause_done, seq, t_boot_ms = False, 0, 0

    # During descent emit 1 packet per second regardless of --hz.
    # We still tick the physics at full rate so the flight model stays accurate;
    # we just skip transmission on most ticks.
    descent_emit_every = max(1, round(args.hz / 1.0))  # e.g. hz=4 → emit every 4th tick
    descent_tick = 0

    try:
        for step in flight_profile(
            args.apogee, args.ascent_rate, args.descent_rate,
            args.lat, args.lon, args.wind_lat, args.wind_lon, args.hz,
        ):
            # During descent, only transmit every descent_emit_every ticks
            if step["state"] == 3:
                descent_tick += 1
                if descent_tick % descent_emit_every != 0:
                    t_boot_ms += int(1000 / args.hz)
                    continue
            else:
                descent_tick = 0  # reset counter outside descent

            # NO LINK pause — once during descent
            if args.pause > 0 and not pause_done and step["state"] == 3 and seq > 10:
                sys.stderr.write(f"[sim] PAUSING {args.pause:.1f}s (NO LINK test)\n")
                time.sleep(args.pause)
                pause_done = True

            # Derive environment from altitude
            alt      = step["alt"]
            batt     = max(config.BATT_MIN_V, args.batt_start - seq * args.batt_drain)
            temp     = args.temp_sl - alt * args.temp_lapse
            hum      = max(0, min(100, int(args.hum_sl - alt * args.hum_lapse)))
            pressure = int(args.pressure_sl * math.exp(-alt / 8500.0))  # P = P0·e^(−alt/H)
            gas      = random.randint(args.gas_min, args.gas_max)

            line = encode_packet(
                seq=seq & 0xFFFF, t_ms=t_boot_ms,
                lat=step["lat"], lon=step["lon"],
                alt_baro=alt, alt_gps=alt + random.uniform(-1, 1),
                velocity=step["vel"],
                ax=step["ax"], ay=step["ay"], az=step["az"],
                gx=random.gauss(0, 0.5), gy=random.gauss(0, 0.5), gz=random.gauss(0, 0.5),
                batt=batt, temp=temp, hum=hum, gas=gas, pressure=pressure,
                sats=9 if step["state"] >= 1 else 0,
                state=step["state"],
                rssi=random.randint(-95, -70),
                snr=round(random.uniform(5.0, 12.0), 1),
            )

            if random.random() < args.drop:
                sys.stderr.write(f"[sim] DROP seq={seq}\n")   # silent drop — no sleep, no output
            else:
                if random.random() < args.corrupt:
                    sys.stderr.write(f"[sim] CORRUPT seq={seq}\n")
                    line = maybe_corrupt(line)
                print(line, flush=True)
                if log_fh:
                    log_fh.write(line + "\n")
                    log_fh.flush()
                time.sleep((1.0 / args.hz) + random.uniform(0, args.jitter))

            seq += 1
            t_boot_ms += int(1000 / args.hz)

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
        for raw in fh:
            raw = raw.rstrip()
            if not raw:
                continue
            try:
                p = decode_line(raw)
                gap = (p.t_ms - prev_t_ms) / 1000.0 if prev_t_ms is not None else 0.0
                if 0 < gap < 5.0:
                    time.sleep(gap)
                prev_t_ms = p.t_ms
            except DecodeError:
                pass
            print(raw, flush=True)


if __name__ == "__main__":
    main()