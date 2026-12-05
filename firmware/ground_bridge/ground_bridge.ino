// ============================================================
//  CanSat Ground Bridge firmware
//
//  Two jobs:
//  1. Receive LoRa packets from CanSat → forward as $HEX,RSSI,SNR\n
//  2. Read own GPS module → send position as #GS:lat,lon,alt,sats\n
//
//  The GCS parses both line types:
//    '$'  → LoRa telemetry  packet (decoded by decoder.py)
//    '#GS' → ground station GPS position (stored by server.py)
//
//  ── PIN MAP ───────────────────────────────────────────────
//  Change ONLY the two blocks below if your board differs.
//  Values must match cansat_packet.h GS_GPS_* defines.
// ============================================================

#include <SPI.h>
#include <LoRa.h>
#include <HardwareSerial.h>
#include <TinyGPS++.h>         // install via Arduino Library Manager

// ============================================================
//  PIN MAP — LoRa (TTGO LoRa32 v2.1 default)
// ============================================================
#define PIN_LORA_SCK    5
#define PIN_LORA_MISO  19
#define PIN_LORA_MOSI  27
#define PIN_LORA_CS    18
#define PIN_LORA_RST   23
#define PIN_LORA_DIO0  26
#define PIN_LED        25

// ============================================================
//  PIN MAP — Ground station GPS module (e.g. NEO-6M / NEO-8M)
//  Connect GPS TX → ESP32 GPIO 16 (RX2)
//  Connect GPS RX → ESP32 GPIO 17 (TX2)  [optional]
//  Connect GPS VCC → 3.3 V, GPS GND → GND
// ============================================================
#define GS_GPS_RX_PIN  16    // must match cansat_packet.h GS_GPS_RX_PIN
#define GS_GPS_TX_PIN  17    // must match cansat_packet.h GS_GPS_TX_PIN
#define GS_GPS_BAUD    9600

// ============================================================
//  LORA CONFIG — must match CanSat firmware and config.py
// ============================================================
#define LORA_FREQ      433.0e6
#define LORA_SF        7
#define LORA_BW        250e3
#define LORA_CR        5
#define LORA_PREAMBLE  8
#define LORA_TXPOW     17

// ============================================================
//  SERIAL
// ============================================================
#define BAUD_RATE          115200
#define GS_REPORT_INTERVAL 2000   // ms between GS position reports

// ── Objects ──────────────────────────────────────────────────
TinyGPSPlus  gps;
HardwareSerial gpsSerial(2);   // UART2 on ESP32
unsigned long lastGsReport = 0;

// ── setup ────────────────────────────────────────────────────
void setup() {
    Serial.begin(BAUD_RATE);
    while (!Serial);

    pinMode(PIN_LED, OUTPUT);
    digitalWrite(PIN_LED, LOW);

    // Initialise GPS serial (UART2)
    gpsSerial.begin(GS_GPS_BAUD, SERIAL_8N1, GS_GPS_RX_PIN, GS_GPS_TX_PIN);

    // Initialise LoRa
    SPI.begin(PIN_LORA_SCK, PIN_LORA_MISO, PIN_LORA_MOSI, PIN_LORA_CS);
    LoRa.setPins(PIN_LORA_CS, PIN_LORA_RST, PIN_LORA_DIO0);

    if (!LoRa.begin(LORA_FREQ)) {
        Serial.println("#ERR:LORA_INIT");
        while (true) {
            digitalWrite(PIN_LED, !digitalRead(PIN_LED));
            delay(100);
        }
    }

    LoRa.setSpreadingFactor(LORA_SF);
    LoRa.setSignalBandwidth(LORA_BW);
    LoRa.setCodingRate4(LORA_CR);
    LoRa.setPreambleLength(LORA_PREAMBLE);
    LoRa.enableCrc();
    LoRa.setTxPower(LORA_TXPOW);

    Serial.println("#BRIDGE_READY");
}

// ── loop ─────────────────────────────────────────────────────
void loop() {

    // ── 1. Feed GPS bytes into TinyGPS++ ─────────────────────
    while (gpsSerial.available()) {
        gps.encode(gpsSerial.read());
    }

    // ── 2. Forward LoRa packets ───────────────────────────────
    int pkt_len = LoRa.parsePacket();
    if (pkt_len > 0) {
        digitalWrite(PIN_LED, HIGH);
        Serial.print('$');
        while (LoRa.available()) {
            Serial.printf("%02X", (uint8_t)LoRa.read());
        }
        Serial.printf(",%d,%.1f\n", LoRa.packetRssi(), LoRa.packetSnr());
        digitalWrite(PIN_LED, LOW);
    }

    // ── 3. Report GS GPS position every GS_REPORT_INTERVAL ms ─
    unsigned long now = millis();
    if (now - lastGsReport >= GS_REPORT_INTERVAL) {
        lastGsReport = now;

        if (gps.location.isValid() && gps.location.isUpdated()) {
            // Full fix — send real coordinates
            Serial.printf("#GS:%.7f,%.7f,%.1f,%d\n",
                gps.location.lat(),
                gps.location.lng(),
                gps.altitude.isValid() ? gps.altitude.meters() : 0.0,
                gps.satellites.isValid() ? (int)gps.satellites.value() : 0
            );
        } else {
            // No fix yet — report status so GCS knows GPS is present but acquiring
            Serial.printf("#GS_NOFIX:%d\n",
                gps.satellites.isValid() ? (int)gps.satellites.value() : 0
            );
        }
    }
}
