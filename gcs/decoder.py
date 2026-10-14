"""
decoder.py — CanSat packet decoder, validator and unit tests.

Packet layout (47 bytes, little-endian):
  seq      uint16
  t_ms     uint32
  lat      int32   (degrees × 1e7)
  lon      int32   (degrees × 1e7)
  alt_baro int16   (decimeters)
  alt_gps  int16   (decimeters)
  velocity int16   (cm/s)
  ax ay az int16×3 (mg)
  gx gy gz int16×3 (0.1 °/s)
  batt     uint16  (mV)
  temp     int16   (0.1 °C)
  hum      uint8   (%)
  gas      uint16  (raw ADC)
  pressure uint32  (Pa)
  sats     uint8
  state    uint8
  crc16    uint16  (CCITT over first 45 bytes)
"""

import struct
from dataclasses import dataclass, field
from typing import Optional

# ── Wire format ──────────────────────────────────────────────
FMT = "<HIiihhhhhhhhhHhBHIBBH"
PACKET_LEN = struct.calcsize(FMT)   # must be 47
assert PACKET_LEN == 47, f"FMT size is {PACKET_LEN}, expected 47"

RAW_FIELDS = (
    "seq t_ms lat lon alt_baro alt_gps velocity "
    "ax ay az gx gy gz "
    "batt temp hum gas pressure sats state crc16"
).split()

# ── Sanity-check ranges (reject obviously bad packets) ───────
SANITY = {
    "lat":      (-90.0,  90.0),
    "lon":     (-180.0, 180.0),
    "alt_baro": (-500.0, 40000.0),   # metres — allow some slack
    "alt_gps":  (-500.0, 40000.0),
    "velocity":(-100.0,  500.0),     # m/s
    "batt":     (  2.5,    5.5),     # V
    "temp":     ( -40.0,   85.0),    # °C
    "hum":      (   0.0,  100.0),    # %
    "pressure": (10000.0, 120000.0), # Pa
    "sats":     (   0,     50),
    "state":    (   0,      4),
}

# Mission-state names for display
STATE_NAMES = {0: "PAD", 1: "ASCENT", 2: "APOGEE", 3: "DESCENT", 4: "LANDED"}


@dataclass
class Packet:
    # --- raw / scaled fields ---
    seq:      int   = 0
    t_ms:     int   = 0
    lat:      float = 0.0       # degrees
    lon:      float = 0.0       # degrees
    alt_baro: float = 0.0       # metres
    alt_gps:  float = 0.0       # metres
    velocity: float = 0.0       # m/s
    ax:       float = 0.0       # g  (wire units are mg; decoder divides by 1000)
    ay:       float = 0.0
    az:       float = 0.0
    gx:       float = 0.0       # °/s
    gy:       float = 0.0
    gz:       float = 0.0
    batt:     float = 0.0       # V
    temp:     float = 0.0       # °C
    hum:      int   = 0         # %
    gas:      int   = 0         # raw ADC
    pressure: int   = 0         # Pa
    sats:     int   = 0
    state:    int   = 0
    # --- link metadata (added by reader, not in the wire packet) ---
    rssi:     int   = 0         # dBm
    snr:      float = 0.0       # dB

    @property
    def state_name(self) -> str:
        return STATE_NAMES.get(self.state, "UNKNOWN")


# ── CRC-16/CCITT-FALSE ───────────────────────────────────────
def crc16(data: bytes, init: int = 0xFFFF) -> int:
    crc = init
    for b in data:
        crc ^= b << 8
        for _ in range(8):
            crc = ((crc << 1) ^ 0x1021) & 0xFFFF if crc & 0x8000 else (crc << 1) & 0xFFFF
    return crc


# ── Main decoder ─────────────────────────────────────────────
class DecodeError(Exception):
    pass


def decode_line(line: str) -> Packet:
    """
    Decode one line from the ground bridge.
    Format:  $<HEX>,<RSSI>,<SNR>
    Raises DecodeError on any problem so the caller can count and continue.
    """
    line = line.strip()
    if not line.startswith("$"):
        raise DecodeError(f"missing $ prefix: {line!r}")

    try:
        hex_part, rssi_s, snr_s = line[1:].split(",")
        rssi = int(rssi_s)
        snr  = float(snr_s)
    except ValueError as exc:
        raise DecodeError(f"bad header fields: {exc}") from exc

    # Hex → bytes
    try:
        raw = bytes.fromhex(hex_part)
    except ValueError as exc:
        raise DecodeError(f"bad hex: {exc}") from exc

    # Length check
    if len(raw) != PACKET_LEN:
        raise DecodeError(f"length {len(raw)}, expected {PACKET_LEN}")

    # CRC check
    computed = crc16(raw[:-2])
    received = struct.unpack_from("<H", raw, PACKET_LEN - 2)[0]
    if computed != received:
        raise DecodeError(f"CRC fail: computed 0x{computed:04X}, got 0x{received:04X}")

    # Unpack
    values = struct.unpack(FMT, raw)
    raw_d  = dict(zip(RAW_FIELDS, values))

    # Scale
    p = Packet(
        seq      = raw_d["seq"],
        t_ms     = raw_d["t_ms"],
        lat      = raw_d["lat"]      / 1e7,
        lon      = raw_d["lon"]      / 1e7,
        alt_baro = raw_d["alt_baro"] / 10.0,
        alt_gps  = raw_d["alt_gps"]  / 10.0,
        velocity = raw_d["velocity"] / 100.0,
        ax       = raw_d["ax"]       / 1000.0,   # mg → g (display as g)
        ay       = raw_d["ay"]       / 1000.0,
        az       = raw_d["az"]       / 1000.0,
        gx       = raw_d["gx"]       / 10.0,
        gy       = raw_d["gy"]       / 10.0,
        gz       = raw_d["gz"]       / 10.0,
        batt     = raw_d["batt"]     / 1000.0,
        temp     = raw_d["temp"]     / 10.0,
        hum      = raw_d["hum"],
        gas      = raw_d["gas"],
        pressure = raw_d["pressure"],
        sats     = raw_d["sats"],
        state    = raw_d["state"],
        rssi     = rssi,
        snr      = snr,
    )

    # Sanity checks (after scaling)
    _sanity_check(p)

    return p


def _sanity_check(p: Packet) -> None:
    checks = {
        "lat":      p.lat,
        "lon":      p.lon,
        "alt_baro": p.alt_baro,
        "alt_gps":  p.alt_gps,
        "velocity": p.velocity,
        "batt":     p.batt,
        "temp":     p.temp,
        "hum":      float(p.hum),
        "pressure": float(p.pressure),
        "sats":     p.sats,
        "state":    p.state,
    }
    for name, val in checks.items():
        lo, hi = SANITY[name]
        if not (lo <= val <= hi):
            raise DecodeError(f"sanity fail {name}={val} not in [{lo}, {hi}]")


# ── Build a valid raw line (used by simulator and tests) ─────
def encode_packet(
    seq: int, t_ms: int,
    lat: float, lon: float,
    alt_baro: float, alt_gps: float,
    velocity: float,
    ax: float = 0.0, ay: float = 0.0, az: float = -1.0,
    gx: float = 0.0, gy: float = 0.0, gz: float = 0.0,
    batt: float = 3.8,
    temp: float = 25.0,
    hum: int = 60,
    gas: int = 512,
    pressure: int = 101325,
    sats: int = 8,
    state: int = 3,
    rssi: int = -80,
    snr: float = 9.5,
) -> str:
    """Return a bridge line string for the given (scaled) values."""

    def clamp_i16(v): return max(-32768, min(32767, int(round(v))))
    def clamp_u16(v): return max(0, min(65535, int(round(v))))
    def clamp_u8(v):  return max(0, min(255, int(round(v))))

    raw_no_crc = struct.pack(
        FMT[:-1] + "H",   # placeholder crc
        seq,
        t_ms,
        int(round(lat * 1e7)),
        int(round(lon * 1e7)),
        clamp_i16(alt_baro * 10),
        clamp_i16(alt_gps  * 10),
        clamp_i16(velocity * 100),
        clamp_i16(ax * 1000),
        clamp_i16(ay * 1000),
        clamp_i16(az * 1000),
        clamp_i16(gx * 10),
        clamp_i16(gy * 10),
        clamp_i16(gz * 10),
        clamp_u16(batt * 1000),
        clamp_i16(temp * 10),
        clamp_u8(hum),
        clamp_u16(gas),
        max(0, min(0xFFFFFFFF, int(pressure))),
        clamp_u8(sats),
        clamp_u8(state),
        0,   # placeholder
    )[:-2]   # drop the 2-byte placeholder

    checksum = crc16(raw_no_crc)
    raw = raw_no_crc + struct.pack("<H", checksum)
    assert len(raw) == PACKET_LEN
    return f"${raw.hex().upper()},{rssi},{snr:.1f}"


# ── Unit tests ───────────────────────────────────────────────
def _run_tests():
    import math

    print("Running decoder unit tests …")

    # 1. Round-trip: encode then decode
    line = encode_packet(
        seq=42, t_ms=5000,
        lat=28.6139, lon=77.2090,
        alt_baro=100.5, alt_gps=101.0,
        velocity=5.2,
        ax=0.02, ay=-0.01, az=-1.0,
        batt=3.85, temp=28.3, hum=55,
        gas=480, pressure=100800,
        sats=9, state=3,
        rssi=-82, snr=7.5,
    )
    p = decode_line(line)
    assert p.seq == 42,            f"seq {p.seq}"
    assert abs(p.lat - 28.6139) < 1e-5, f"lat {p.lat}"
    assert abs(p.alt_baro - 100.5) < 0.05, f"alt {p.alt_baro}"
    assert abs(p.velocity - 5.2)   < 0.01, f"vel {p.velocity}"
    assert abs(p.batt - 3.85)      < 0.001, f"batt {p.batt}"
    assert p.rssi == -82
    print("  ✓ round-trip")

    # 2. CRC corruption is rejected
    parts = line.split(",")
    bad_hex = parts[0][:-2] + "FF"   # flip last byte before crc field
    try:
        decode_line(",".join([bad_hex] + parts[1:]))
        assert False, "should have raised"
    except DecodeError as e:
        assert "CRC" in str(e) or "hex" in str(e) or "length" in str(e)
    print("  ✓ CRC rejection")

    # 3. Wrong length is rejected
    short = "$AABB,-80,5.0"
    try:
        decode_line(short)
        assert False, "should have raised"
    except DecodeError as e:
        assert "length" in str(e) or "hex" in str(e)
    print("  ✓ length check")

    # 4. Sanity check: impossible mission state (99 fits in uint8 but is out of range 0–4)
    line2 = encode_packet(
        seq=1, t_ms=0,
        lat=28.6, lon=77.2,
        alt_baro=50.0,
        alt_gps=50.0,
        velocity=0.0,
        state=99,   # valid uint8, but sanity range is 0–4
    )
    try:
        decode_line(line2)
        assert False, "should have raised"
    except DecodeError as e:
        assert "sanity" in str(e), f"expected sanity error, got: {e}"
    print("  ✓ sanity check")

    print("All tests passed.")


if __name__ == "__main__":
    _run_tests()
