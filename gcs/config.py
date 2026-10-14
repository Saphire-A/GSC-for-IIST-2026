"""
config.py — Single source of truth for the CanSat GCS.

Every threshold, physics constant, hardware parameter, and default
simulation value lives here. Nothing else in the codebase should
contain magic numbers.

To change a value for your specific setup, edit this file only.
"""

# ─────────────────────────────────────────────────────────────
# HARDWARE — LoRa radio
# ─────────────────────────────────────────────────────────────
LORA_FREQUENCY_MHZ  = 433.0        # MHz — must match CanSat firmware
LORA_BANDWIDTH_KHZ  = 250          # kHz
LORA_SF             = 7            # spreading factor
LORA_CODING_RATE    = 5            # 4/5
LORA_TX_POWER_DBM   = 17           # dBm (ground side)
LORA_PREAMBLE_LEN   = 8

# ── CanSat ESP32 SPI pin map ──────────────────────────────────
CANSAT_PIN_SCK      = 18
CANSAT_PIN_MISO     = 19
CANSAT_PIN_MOSI     = 23
CANSAT_PIN_CS       = 5
CANSAT_PIN_DIO0     = 2
CANSAT_PIN_RST      = 14           # change to 26 if your board uses GPIO26

# ── Ground bridge ESP32 SPI pin map ──────────────────────────
GROUND_PIN_SCK      = 5
GROUND_PIN_MISO     = 19
GROUND_PIN_MOSI     = 27
GROUND_PIN_CS       = 18
GROUND_PIN_DIO0     = 26
GROUND_PIN_RST      = 23
GROUND_PIN_LED      = 25

# ─────────────────────────────────────────────────────────────
# HARDWARE — Serial link
# ─────────────────────────────────────────────────────────────
SERIAL_BAUD         = 115_200

# ─────────────────────────────────────────────────────────────
# HARDWARE — Battery (LiPo single cell)
# ─────────────────────────────────────────────────────────────
BATT_MIN_V          = 3.0          # V — fully discharged (cut-off)
BATT_MAX_V          = 4.2          # V — fully charged
BATT_WARN_V         = 3.6          # V — low battery warning
BATT_CRIT_V         = 3.3          # V — critical, land immediately

# ─────────────────────────────────────────────────────────────
# LINK QUALITY thresholds
# ─────────────────────────────────────────────────────────────
RSSI_GOOD_DBM       = -90          # above this → green
RSSI_WARN_DBM       = -100         # above this → yellow; below → red
LINK_TIMEOUT_S      = 2.0          # seconds before NO LINK banner

# ─────────────────────────────────────────────────────────────
# FLIGHT — velocity thresholds for UI colour coding
# ─────────────────────────────────────────────────────────────
VEL_WARN_MS         = 5.0          # m/s — above this → yellow
VEL_CRIT_MS         = 8.0          # m/s — above this → red (too fast under chute)

# ─────────────────────────────────────────────────────────────
# FLIGHT — GPS fix quality
# ─────────────────────────────────────────────────────────────
GPS_SATS_GOOD       = 6            # ≥ this → green
GPS_SATS_WARN       = 4            # ≥ this → yellow; below → red

# ─────────────────────────────────────────────────────────────
# FLIGHT — IMU alert thresholds
# ─────────────────────────────────────────────────────────────
ACCEL_LATERAL_WARN_G   = 0.5       # |ax| or |ay| above this → highlight
ACCEL_AZ_DEVIATION_G   = 0.3       # |az| deviation from 1g above this → highlight

# ─────────────────────────────────────────────────────────────
# SIMULATION defaults  (all overridable via CLI args)
# ─────────────────────────────────────────────────────────────
SIM_LAT0            = 28.6139      # degrees — launch site latitude (default)
SIM_LON0            = 77.2090      # degrees — launch site longitude (default)
SIM_APOGEE_M        = 100.0        # metres — target apogee
SIM_ASCENT_RATE_MS  = 50.0         # m/s — compressed ascent for demo
SIM_DESCENT_RATE_MS = 5.0          # m/s — terminal velocity under chute
SIM_BATT_START_V    = 3.85         # V
SIM_BATT_DRAIN_PER_PKT = 0.0001   # V per packet
SIM_PRESSURE_SL_PA  = 101325       # Pa — sea-level pressure at launch site
SIM_TEMP_SL_C       = 28.0         # °C — surface temperature
SIM_TEMP_LAPSE      = 0.006        # °C/m — adiabatic lapse rate
SIM_HUM_SL          = 60           # % — surface humidity
SIM_HUM_LAPSE       = 0.1          # %/m — humidity drop with altitude
SIM_GAS_ADC_MIN     = 400          # raw ADC — gas sensor range low
SIM_GAS_ADC_MAX     = 600          # raw ADC — gas sensor range high
SIM_WIND_DRIFT_LAT  = 2.0          # m/s — northward drift during descent
SIM_WIND_DRIFT_LON  = 3.0          # m/s — eastward drift during descent

# ─────────────────────────────────────────────────────────────
# GCS server defaults
# ─────────────────────────────────────────────────────────────
GCS_HTTP_PORT       = 8000
GCS_LOG_DIR         = "logs"
GCS_KML_PATH        = "live.kml"
GCS_WS_HEARTBEAT_S  = 0.5          # seconds between heartbeat pushes
GCS_BROADCAST_HZ    = 50           # max WebSocket broadcast rate


# ─────────────────────────────────────────────────────────────
# Serialise to dict for the /api/config endpoint
# ─────────────────────────────────────────────────────────────
def to_dict() -> dict:
    """Return all config values as a JSON-serialisable dict."""
    return {
        "lora": {
            "frequency_mhz":  LORA_FREQUENCY_MHZ,
            "bandwidth_khz":  LORA_BANDWIDTH_KHZ,
            "sf":             LORA_SF,
            "coding_rate":    LORA_CODING_RATE,
            "tx_power_dbm":   LORA_TX_POWER_DBM,
            "preamble_len":   LORA_PREAMBLE_LEN,
        },
        "pins": {
            "cansat": {
                "sck":  CANSAT_PIN_SCK,
                "miso": CANSAT_PIN_MISO,
                "mosi": CANSAT_PIN_MOSI,
                "cs":   CANSAT_PIN_CS,
                "dio0": CANSAT_PIN_DIO0,
                "rst":  CANSAT_PIN_RST,
            },
            "ground": {
                "sck":  GROUND_PIN_SCK,
                "miso": GROUND_PIN_MISO,
                "mosi": GROUND_PIN_MOSI,
                "cs":   GROUND_PIN_CS,
                "dio0": GROUND_PIN_DIO0,
                "rst":  GROUND_PIN_RST,
                "led":  GROUND_PIN_LED,
            },
        },
        "battery": {
            "min_v":  BATT_MIN_V,
            "max_v":  BATT_MAX_V,
            "warn_v": BATT_WARN_V,
            "crit_v": BATT_CRIT_V,
        },
        "link": {
            "rssi_good_dbm":  RSSI_GOOD_DBM,
            "rssi_warn_dbm":  RSSI_WARN_DBM,
            "timeout_s":      LINK_TIMEOUT_S,
        },
        "flight": {
            "vel_warn_ms":           VEL_WARN_MS,
            "vel_crit_ms":           VEL_CRIT_MS,
            "gps_sats_good":         GPS_SATS_GOOD,
            "gps_sats_warn":         GPS_SATS_WARN,
            "accel_lateral_warn_g":  ACCEL_LATERAL_WARN_G,
            "accel_az_deviation_g":  ACCEL_AZ_DEVIATION_G,
        },
    }
