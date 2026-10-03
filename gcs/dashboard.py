"""
dashboard.py — Live terminal dashboard using Rich.

Layout
------
  ┌─ LINK ──────────────────────────────────────────────────┐
  │  RSSI -82 dBm  SNR 8.5 dB  rx:143  bad:2  lost:1  0.7% │
  └─────────────────────────────────────────────────────────┘
  ┌─ FLIGHT ─────────────────────────────────────────────────┐
  │  State  DESCENT   Seq 0143   T+  12.4 s                  │
  │  Alt (baro)  089.2 m    Alt (GPS)  090.1 m               │
  │  Velocity    005.3 m/s  Sats  9                          │
  │  Lat 28.6139  Lon 77.2090                                │
  └─────────────────────────────────────────────────────────┘
  ┌─ SENSORS ────────────────────────────────────────────────┐
  │  Accel  ax  0.02g  ay -0.01g  az -0.98g                  │
  │  Gyro   gx  1.2°/s  gy  0.3°/s  gz -0.5°/s              │
  │  Batt   3.85 V    Temp  26.4°C   Hum  58%                │
  │  Press  100800 Pa                                        │
  └─────────────────────────────────────────────────────────┘
  ┌─ ALTITUDE HISTORY ────────────────────────────────────────┐
  │  sparkline (last 60 values)                              │
  └─────────────────────────────────────────────────────────┘

The dashboard runs in a background thread. It reads from LinkState
only — never from the serial port — so a frozen render loop cannot
lose data.

Requires:  pip install rich
"""

import threading
import time
import collections
from typing import Optional

from rich.console      import Console
from rich.layout       import Layout
from rich.live         import Live
from rich.panel        import Panel
from rich.table        import Table
from rich.text         import Text
from rich              import box

from reader import LinkState

# ── Watchdog threshold ───────────────────────────────────────
NO_LINK_TIMEOUT = 2.0   # seconds

# ── Sparkline characters (block elements, 8 levels) ─────────
_SPARK = " ▁▂▃▄▅▆▇█"

HISTORY_LEN = 60   # how many alt samples to show


def _sparkline(values) -> str:
    if not values:
        return ""
    mn, mx = min(values), max(values)
    span = mx - mn or 1.0
    return "".join(_SPARK[int((v - mn) / span * 8)] for v in values)


# ── Dashboard class ──────────────────────────────────────────
class Dashboard:
    """
    Renders a live terminal dashboard.

    Usage:
        db = Dashboard(link_state)
        db.start()
        ...
        db.stop()
    """

    REFRESH_HZ = 4   # render rate

    def __init__(self, link_state: LinkState):
        self._state   = link_state
        self._console = Console()
        self._alt_history: collections.deque = collections.deque(maxlen=HISTORY_LEN)
        self._stop    = threading.Event()
        self._thread  = threading.Thread(target=self._run, daemon=True,
                                          name="Dashboard")

    def start(self):
        self._thread.start()

    def stop(self):
        self._stop.set()
        self._thread.join(timeout=2.0)

    # ── Internal ─────────────────────────────────────────────
    def _run(self):
        with Live(
            self._render(),
            console=self._console,
            refresh_per_second=self.REFRESH_HZ,
            screen=False,
        ) as live:
            while not self._stop.is_set():
                live.update(self._render())
                time.sleep(1.0 / self.REFRESH_HZ)

    def _render(self) -> Layout:
        snap = self._state.snapshot()
        pkt  = snap["last_packet"]
        age  = time.monotonic() - snap["last_rx_time"] if snap["last_rx_time"] else 9999

        no_link = age > NO_LINK_TIMEOUT

        # Collect altitude history
        if pkt is not None:
            self._alt_history.append(pkt.alt_baro)

        layout = Layout()
        layout.split_column(
            Layout(name="link",     size=3),
            Layout(name="flight",   size=7),
            Layout(name="sensors",  size=6),
            Layout(name="spark",    size=4),
        )

        layout["link"].update(self._link_panel(snap, no_link))
        layout["flight"].update(self._flight_panel(pkt, no_link))
        layout["sensors"].update(self._sensors_panel(pkt, no_link))
        layout["spark"].update(self._spark_panel(self._alt_history))

        return layout

    # ── Panels ───────────────────────────────────────────────
    def _link_panel(self, snap: dict, no_link: bool) -> Panel:
        if no_link:
            content = Text("  ⚠  NO LINK  ⚠  last values grayed out",
                           style="bold white on red")
        else:
            pkt = snap["last_packet"]
            rssi = pkt.rssi if pkt else 0
            snr  = pkt.snr  if pkt else 0.0
            rssi_color = "green" if rssi > -90 else ("yellow" if rssi > -100 else "red")
            content = Text()
            content.append(f"  RSSI ", style="dim")
            content.append(f"{rssi:+d} dBm", style=rssi_color)
            content.append(f"  SNR {snr:+.1f} dB", style="dim")
            content.append(
                f"  rx:{snap['packets_rx']}  "
                f"bad:{snap['packets_bad']}  "
                f"lost:{snap['packets_lost']}  "
                f"{snap['loss_pct']:.1f}%",
                style="cyan",
            )

        border = "red" if no_link else "green"
        return Panel(content, title="LINK", border_style=border, box=box.ROUNDED)

    def _flight_panel(self, pkt, no_link: bool) -> Panel:
        style = "bright_black" if no_link or pkt is None else "white"
        if pkt is None:
            body = Text("  Waiting for data …", style="dim")
        else:
            state_colors = {
                "PAD": "cyan", "ASCENT": "yellow", "APOGEE": "magenta",
                "DESCENT": "green", "LANDED": "blue",
            }
            sc = state_colors.get(pkt.state_name, "white")

            body = Text()
            body.append(f"  State  ")
            body.append(f"{pkt.state_name:<10}", style=f"bold {sc}")
            body.append(f"  Seq {pkt.seq:05d}   T+  {pkt.t_ms/1000:6.1f} s\n", style=style)

            body.append(f"  Alt baro  ", style="dim")
            body.append(f"{pkt.alt_baro:7.1f} m", style=style)
            body.append(f"    Alt GPS  ", style="dim")
            body.append(f"{pkt.alt_gps:7.1f} m\n", style=style)

            body.append(f"  Velocity  ", style="dim")
            body.append(f"{pkt.velocity:6.2f} m/s", style=style)
            body.append(f"    Sats  ", style="dim")
            body.append(f"{pkt.sats}\n", style=style)

            body.append(f"  Lat {pkt.lat:.6f}   Lon {pkt.lon:.6f}", style=style)

        return Panel(body, title="FLIGHT", border_style="blue", box=box.ROUNDED)

    def _sensors_panel(self, pkt, no_link: bool) -> Panel:
        style = "bright_black" if no_link or pkt is None else "white"
        if pkt is None:
            body = Text("  No data", style="dim")
        else:
            body = Text()
            body.append(f"  Accel  ")
            body.append(
                f"ax {pkt.ax:+.3f}g  ay {pkt.ay:+.3f}g  az {pkt.az:+.3f}g\n",
                style=style,
            )
            body.append(f"  Gyro   ")
            body.append(
                f"gx {pkt.gx:+5.1f}°/s  gy {pkt.gy:+5.1f}°/s  gz {pkt.gz:+5.1f}°/s\n",
                style=style,
            )

            batt_color = "green" if pkt.batt > 3.6 else ("yellow" if pkt.batt > 3.3 else "red")
            body.append(f"  Batt  ")
            body.append(f"{pkt.batt:.3f} V", style=batt_color)
            body.append(f"    Temp  ", style="dim")
            body.append(f"{pkt.temp:.1f}°C", style=style)
            body.append(f"    Hum  ", style="dim")
            body.append(f"{pkt.hum}%\n", style=style)

            body.append(f"  Press  ", style="dim")
            body.append(f"{pkt.pressure} Pa", style=style)

        return Panel(body, title="SENSORS", border_style="magenta", box=box.ROUNDED)

    def _spark_panel(self, history) -> Panel:
        vals  = list(history)
        spark = _sparkline(vals)
        if vals:
            label = (
                f"  Altitude (last {len(vals)} samples)  "
                f"min {min(vals):.0f} m  max {max(vals):.0f} m\n"
                f"  {spark}"
            )
        else:
            label = "  Waiting for altitude data …"
        return Panel(
            Text(label, style="yellow"),
            title="ALTITUDE HISTORY",
            border_style="yellow",
            box=box.ROUNDED,
        )


# ── Standalone demo ───────────────────────────────────────────
if __name__ == "__main__":
    import math, random, time
    from reader import LinkState
    from decoder import Packet

    print("Dashboard demo — press Ctrl+C to quit\n")

    state = LinkState()
    db    = Dashboard(state)
    db.start()

    seq   = 0
    t_ms  = 0
    try:
        while True:
            # Simulate a parachute descent from 100 m
            t_s  = seq * 0.25
            alt  = max(0.0, 100.0 - 5.0 * max(0.0, t_s - 4.0))
            vel  = 5.0 + random.uniform(-0.2, 0.2) if alt > 0 else 0.0
            fstate = 3 if alt > 0 else 4   # DESCENT or LANDED

            pkt = Packet(
                seq      = seq & 0xFFFF,
                t_ms     = t_ms,
                lat      = 28.6139 + t_s * 1e-5,
                lon      = 77.2090 + t_s * 5e-6,
                alt_baro = alt,
                alt_gps  = alt + random.uniform(-0.5, 0.5),
                velocity = vel,
                ax       = random.gauss(0, 0.03),
                ay       = random.gauss(0, 0.03),
                az       = -0.95 + random.gauss(0, 0.02),
                gx       = random.gauss(0, 0.5),
                gy       = random.gauss(0, 0.5),
                gz       = random.gauss(0, 0.5),
                batt     = 3.85 - seq * 0.0001,
                temp     = 28.0 - alt * 0.006,
                hum      = max(0, min(100, int(60 - alt * 0.1))),
                gas      = random.randint(400, 600),
                pressure = int(101325 * math.exp(-alt / 8500)),
                sats     = 9,
                state    = fstate,
                rssi     = random.randint(-95, -70),
                snr      = round(random.uniform(5.0, 12.0), 1),
            )
            state.update(pkt)

            seq   += 1
            t_ms  += 250
            time.sleep(0.25)

    except KeyboardInterrupt:
        db.stop()
        print("\nDemo stopped.")
