#pragma once
#include <stdint.h>

// ============================================================
//  CanSat shared packet definition + pin map
//
//  Include this in BOTH the flying ESP32 and any test sketch.
//  The ground bridge has its own separate pin block.
//
//  To change a pin, change it HERE only — not scattered
//  across multiple .ino files.
// ============================================================

// ── Protocol version ────────────────────────────────────────
#define CANSAT_PACKET_VERSION  1
#define CANSAT_PACKET_LEN      47   // bytes total, including 2-byte CRC

// ============================================================
//  PIN MAP — CanSat (flying) ESP32 DevKit
//
//  Confirmed wiring:
//    LoRa SCK  → GPIO 18
//    LoRa MISO → GPIO 19
//    LoRa MOSI → GPIO 23
//    LoRa CS   → GPIO 5
//    LoRa DIO0 → GPIO 2
//    LoRa RST  → GPIO 14  (change to 26 if your module uses that)
//
//  Change ONLY this block if your wiring differs.
// ============================================================
#define CANSAT_LORA_SCK     18
#define CANSAT_LORA_MISO    19
#define CANSAT_LORA_MOSI    23
#define CANSAT_LORA_CS       5
#define CANSAT_LORA_DIO0     2
#define CANSAT_LORA_RST     14   // ← set to 26 if needed

// ── LoRa RF parameters — must match ground bridge and config.py ──
#define CANSAT_LORA_FREQ    433.0e6   // Hz  — 433 MHz
#define CANSAT_LORA_SF      7         // spreading factor
#define CANSAT_LORA_BW      250e3     // Hz  — 250 kHz bandwidth
#define CANSAT_LORA_CR      5         // coding rate 4/5
#define CANSAT_LORA_PREAMBLE 8
#define CANSAT_LORA_TXPOW   17        // dBm

// ── Telemetry rate ───────────────────────────────────────────
#define CANSAT_TX_HZ        4         // packets per second over LoRa
#define CANSAT_SD_HZ        10        // samples per second to SD card

// ============================================================
//  PACKET STRUCT
// ============================================================
#pragma pack(push, 1)
typedef struct {
    uint16_t seq;       // rolling counter — detect lost packets
    uint32_t t_ms;      // ms since boot

    // GPS  (degrees × 1e7, stored as int32)
    int32_t  lat;       // e.g. 286139000 → 28.6139000 °
    int32_t  lon;

    // Altitude  (decimetres → divide by 10 for metres)
    int16_t  alt_baro;  // from BMP280/388
    int16_t  alt_gps;   // from GPS module

    // Motion
    int16_t  velocity;  // cm/s  (positive = descending)
    int16_t  ax;        // mg    (1000 = 1 g)
    int16_t  ay;        // mg
    int16_t  az;        // mg
    int16_t  gx;        // 0.1 °/s
    int16_t  gy;        // 0.1 °/s
    int16_t  gz;        // 0.1 °/s

    // Power / environment
    uint16_t batt;      // mV
    int16_t  temp;      // 0.1 °C
    uint8_t  hum;       // %
    uint16_t gas;       // raw ADC
    uint32_t pressure;  // Pa

    // Status
    uint8_t  sats;      // GPS satellite count
    uint8_t  state;     // mission state (see STATE_* below)

    uint16_t crc16;     // CRC-16/CCITT over the first 45 bytes
} CansatPacket;
#pragma pack(pop)

// Compile-time guard — fails to compile if struct size drifts from 47
static_assert(sizeof(CansatPacket) == CANSAT_PACKET_LEN,
              "CansatPacket size mismatch — check field types/padding");

// ── Mission states ───────────────────────────────────────────
#define STATE_PAD       0   // on pad, waiting for launch
#define STATE_ASCENT    1   // ascending
#define STATE_APOGEE    2   // apogee detected
#define STATE_DESCENT   3   // descending under parachute
#define STATE_LANDED    4   // on the ground

// ============================================================
//  CRC-16 / CCITT-FALSE  (init=0xFFFF, poly=0x1021)
//  Matches the Python crc16() in decoder.py exactly.
// ============================================================
inline uint16_t cansat_crc16(const uint8_t *data, uint16_t len) {
    uint16_t crc = 0xFFFF;
    for (uint16_t i = 0; i < len; i++) {
        crc ^= (uint16_t)data[i] << 8;
        for (uint8_t b = 0; b < 8; b++) {
            crc = (crc & 0x8000) ? ((crc << 1) ^ 0x1021) : (crc << 1);
        }
    }
    return crc;
}

// ── Fill CRC field before transmitting ──────────────────────
inline void cansat_seal(CansatPacket *pkt) {
    pkt->crc16 = cansat_crc16((uint8_t *)pkt, CANSAT_PACKET_LEN - 2);
}

// ── Verify CRC after receiving ───────────────────────────────
inline bool cansat_verify(const CansatPacket *pkt) {
    return cansat_crc16((const uint8_t *)pkt, CANSAT_PACKET_LEN - 2) == pkt->crc16;
}

// ============================================================
//  GROUND STATION GPS — sideband message
//
//  The ground bridge ESP32 periodically sends its own GPS
//  position over USB-Serial in a plain text line so the GCS
//  can display the operator's position on the map.
//
//  Format (NOT hex-encoded, plain ASCII):
//      #GS:<lat>,<lon>,<alt>,<sats>\n
//  Example:
//      #GS:28.614200,77.209100,210.5,8\n
//
//  The '#' prefix means server.py treats it as a metadata line
//  (not a LoRa packet) so the decoder never sees it.
//  server.py parses it and stores the GS position separately.
//
//  PIN MAP — ground bridge GPS module (e.g. NEO-6M / NEO-8M)
//  Connect to a second hardware UART on the ground ESP32.
// ============================================================
#define GS_GPS_RX_PIN   16   // ESP32 RX2 ← GPS TX
#define GS_GPS_TX_PIN   17   // ESP32 TX2 → GPS RX (optional)
#define GS_GPS_BAUD     9600
#define GS_GPS_INTERVAL_MS  2000   // send GS position every 2 s
