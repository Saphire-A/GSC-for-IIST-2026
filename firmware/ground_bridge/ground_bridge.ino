// ============================================================
//  CanSat Ground Bridge firmware
//
//  Board: ESP32 DevKit (or TTGO LoRa32 / Heltec — see pin block)
//
//  Job: receive every LoRa packet and forward it to the PC
//  over USB-Serial as a single ASCII line:
//
//      $<HEX>,<RSSI>,<SNR>\n
//
//  The Python GCS (server.py + decoder.py) does all decoding.
//  This sketch contains zero mission logic — nothing to debug
//  or brick at the competition.
//
//  ── HOW TO USE ────────────────────────────────────────────
//  1. Edit the PIN MAP section below to match your wiring.
//  2. Edit the LORA CONFIG section to match the CanSat.
//  3. Flash, open a serial monitor at BAUD_RATE to verify.
//  4. Start the Python GCS: python server.py --port COMX
// ============================================================

#include <SPI.h>
#include <LoRa.h>

// ============================================================
//  PIN MAP — Ground bridge ESP32
//
//  Default is TTGO LoRa32 v2.1 pinout.
//  Change ONLY this block if your board differs.
//  These must also match config.py GROUND_PIN_* values.
// ============================================================
#define PIN_LORA_SCK    5
#define PIN_LORA_MISO  19
#define PIN_LORA_MOSI  27
#define PIN_LORA_CS    18
#define PIN_LORA_RST   23
#define PIN_LORA_DIO0  26
#define PIN_LED        25   // onboard LED for RX indication

// ============================================================
//  LORA CONFIG — must match cansat_packet.h and config.py
// ============================================================
#define LORA_FREQ      433.0e6   // Hz — 433 MHz
#define LORA_SF        7         // spreading factor
#define LORA_BW        250e3     // Hz — bandwidth
#define LORA_CR        5         // coding rate 4/5
#define LORA_PREAMBLE  8
#define LORA_TXPOW     17        // dBm (irrelevant for RX-only, but set anyway)

// ============================================================
//  SERIAL
// ============================================================
#define BAUD_RATE      115200


// ── setup ────────────────────────────────────────────────────
void setup() {
    Serial.begin(BAUD_RATE);
    while (!Serial);   // wait for PC to open the port

    pinMode(PIN_LED, OUTPUT);
    digitalWrite(PIN_LED, LOW);

    // Initialise SPI with our pin map
    SPI.begin(PIN_LORA_SCK, PIN_LORA_MISO, PIN_LORA_MOSI, PIN_LORA_CS);
    LoRa.setPins(PIN_LORA_CS, PIN_LORA_RST, PIN_LORA_DIO0);

    if (!LoRa.begin(LORA_FREQ)) {
        Serial.println("#ERR:LORA_INIT");
        // Blink fast and halt — operator will see the LED
        while (true) {
            digitalWrite(PIN_LED, !digitalRead(PIN_LED));
            delay(100);
        }
    }

    LoRa.setSpreadingFactor(LORA_SF);
    LoRa.setSignalBandwidth(LORA_BW);
    LoRa.setCodingRate4(LORA_CR);
    LoRa.setPreambleLength(LORA_PREAMBLE);
    LoRa.enableCrc();         // reject hardware-CRC failures before forwarding
    LoRa.setTxPower(LORA_TXPOW);

    Serial.println("#BRIDGE_READY");
}


// ── loop ─────────────────────────────────────────────────────
void loop() {
    int pkt_len = LoRa.parsePacket();
    if (pkt_len == 0) return;

    digitalWrite(PIN_LED, HIGH);

    // Format: $<HEX>,<RSSI>,<SNR>\n
    Serial.print('$');
    while (LoRa.available()) {
        Serial.printf("%02X", (uint8_t)LoRa.read());
    }
    Serial.printf(",%d,%.1f\n", LoRa.packetRssi(), LoRa.packetSnr());

    digitalWrite(PIN_LED, LOW);
}
