"""
kml_writer.py — Live and post-flight KML writer for Google Earth.

Live mode
---------
  write_live_kml(points, path)  →  atomic write to path (via .tmp)

  Points is a list of dicts with keys: lat, lon, alt_baro, velocity.
  Each segment is colored green→yellow→red by speed.

  In Google Earth, open live_network.kml which contains a NetworkLink
  that refreshes live.kml every second.

Post-flight
-----------
  write_postflight_kml(csv_path, kml_path)
  Reads the SD-card CSV dump and generates a full annotated flight KML.
"""

import csv
import colorsys
import os
from pathlib import Path
from typing import List, Dict, Optional

try:
    import simplekml
except ImportError:
    simplekml = None   # type: ignore  — dashboard will warn the user


# ── Speed-to-colour mapping ───────────────────────────────────
# KML colours: aabbggrr (alpha, blue, green, red) all hex
def _speed_color(vel_ms: float, v_min: float = 0.0, v_max: float = 10.0) -> str:
    """Return a KML color string: slow=green, fast=red, fully opaque."""
    t = max(0.0, min(1.0, (vel_ms - v_min) / max(v_max - v_min, 1.0)))
    # hue: 120° (green) → 0° (red)
    h = (1.0 - t) * 120.0 / 360.0
    r, g, b = colorsys.hsv_to_rgb(h, 1.0, 1.0)
    ri, gi, bi = int(r * 255), int(g * 255), int(b * 255)
    return f"ff{bi:02x}{gi:02x}{ri:02x}"   # KML: aabbggrr


# ── Live KML (curtain) ────────────────────────────────────────
def write_live_kml(
    points: List[Dict],
    path:   str = "live.kml",
    v_min:  float = 0.0,
    v_max:  float = 10.0,
) -> None:
    """
    Atomically write a curtain KML from a list of telemetry dicts.
    Each dict must have: lat, lon, alt_baro (m), velocity (m/s).
    """
    if simplekml is None:
        raise RuntimeError("simplekml is not installed — run: pip install simplekml")

    if len(points) < 2:
        return   # not enough points to draw a line

    k = simplekml.Kml()
    k.document.name = "CanSat Live Track"

    folder = k.newfolder(name="Flight path")

    for a, b in zip(points, points[1:]):
        ls = folder.newlinestring(
            coords=[
                (a["lon"], a["lat"], a["alt_baro"]),
                (b["lon"], b["lat"], b["alt_baro"]),
            ]
        )
        ls.altitudemode  = simplekml.AltitudeMode.relativetoground
        ls.extrude       = 1          # draw vertical curtain to ground
        ls.style.linestyle.width = 3
        ls.style.linestyle.color = _speed_color(b.get("velocity", 0.0), v_min, v_max)

    # Latest position marker
    last = points[-1]
    pt = k.newpoint(
        name   = f"Latest  {last.get('alt_baro', 0):.0f} m",
        coords = [(last["lon"], last["lat"], last["alt_baro"])],
    )
    pt.altitudemode = simplekml.AltitudeMode.relativetoground
    pt.style.iconstyle.icon.href = (
        "http://maps.google.com/mapfiles/kml/shapes/arrow.png"
    )

    # Atomic write
    tmp = path + ".tmp"
    k.save(tmp)
    os.replace(tmp, path)


# ── NetworkLink KML (open this once in Google Earth) ─────────
def write_network_link_kml(
    live_kml_path: str = "live.kml",
    output_path:   str = "live_network.kml",
    refresh_secs:  int = 1,
) -> None:
    """
    Write a NetworkLink KML that points Google Earth at live.kml.
    Open this file once; Google Earth will poll live.kml every refresh_secs.
    """
    abs_live = Path(live_kml_path).resolve().as_posix()
    xml = f"""<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
  <NetworkLink>
    <name>CanSat Live Feed</name>
    <open>1</open>
    <Link>
      <href>{abs_live}</href>
      <refreshMode>onInterval</refreshMode>
      <refreshInterval>{refresh_secs}</refreshInterval>
    </Link>
  </NetworkLink>
</kml>
"""
    Path(output_path).write_text(xml, encoding="utf-8")
    print(f"NetworkLink KML written to {output_path}")
    print(f"  → Open {output_path} in Google Earth once.")


# ── Post-flight KML from SD-card CSV ─────────────────────────
def write_postflight_kml(
    csv_path:  str,
    kml_path:  str = "postflight.kml",
    v_min:     float = 0.0,
    v_max:     float = 10.0,
) -> int:
    """
    Read an SD-card CSV (columns: t_ms,lat,lon,alt_baro,alt_gps,velocity,…)
    and write a full annotated KML.  Returns the number of points written.

    Expected CSV header (at minimum):
      t_ms, lat, lon, alt_baro, velocity, state
    """
    if simplekml is None:
        raise RuntimeError("simplekml is not installed — run: pip install simplekml")

    points = []
    with open(csv_path, newline="") as fh:
        reader = csv.DictReader(fh)
        for row in reader:
            try:
                points.append({
                    "t_ms":     int(row["t_ms"]),
                    "lat":      float(row["lat"]),
                    "lon":      float(row["lon"]),
                    "alt_baro": float(row["alt_baro"]),
                    "velocity": float(row.get("velocity", 0)),
                    "state":    int(row.get("state", 0)),
                })
            except (ValueError, KeyError):
                continue

    if len(points) < 2:
        raise ValueError(f"Not enough valid points in {csv_path}")

    k = simplekml.Kml()
    k.document.name = "CanSat Post-flight"

    folder = k.newfolder(name="Flight path")
    for a, b in zip(points, points[1:]):
        ls = folder.newlinestring(
            coords=[
                (a["lon"], a["lat"], a["alt_baro"]),
                (b["lon"], b["lat"], b["alt_baro"]),
            ]
        )
        ls.altitudemode  = simplekml.AltitudeMode.relativetoground
        ls.extrude       = 1
        ls.style.linestyle.width = 2
        ls.style.linestyle.color = _speed_color(b["velocity"], v_min, v_max)

    # Label key events
    events = {0: "Launch", 2: "Apogee", 4: "Landed"}
    seen_states = set()
    for p in points:
        s = p["state"]
        if s in events and s not in seen_states:
            seen_states.add(s)
            pt = k.newpoint(
                name   = events[s],
                coords = [(p["lon"], p["lat"], p["alt_baro"])],
            )
            pt.altitudemode = simplekml.AltitudeMode.relativetoground

    tmp = kml_path + ".tmp"
    k.save(tmp)
    os.replace(tmp, kml_path)
    return len(points)


# ── CLI helper ────────────────────────────────────────────────
if __name__ == "__main__":
    import argparse
    ap = argparse.ArgumentParser()
    ap.add_argument("--postflight", metavar="CSV", help="generate post-flight KML from CSV")
    ap.add_argument("--out",        default="postflight.kml")
    ap.add_argument("--networklink", action="store_true",
                    help="write live_network.kml for Google Earth")
    args = ap.parse_args()

    if args.networklink:
        write_network_link_kml()

    if args.postflight:
        n = write_postflight_kml(args.postflight, args.out)
        print(f"Written {n} points to {args.out}")
