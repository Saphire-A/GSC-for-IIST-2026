// types.ts — mirrors the JSON shape pushed by server.py

export type StateName = 'PAD' | 'ASCENT' | 'APOGEE' | 'DESCENT' | 'LANDED' | 'UNKNOWN'

/** Full telemetry packet — every field decoded and scaled */
export interface TelemetryPacket {
  // identity / timing
  seq:       number   // rolling counter
  t_ms:      number   // ms since CanSat boot

  // position
  lat:       number   // degrees
  lon:       number   // degrees
  alt_baro:  number   // metres
  alt_gps:   number   // metres

  // motion
  velocity:  number   // m/s  (positive = descending)
  ax:        number   // g
  ay:        number   // g
  az:        number   // g
  gx:        number   // °/s
  gy:        number   // °/s
  gz:        number   // °/s

  // power / environment
  batt:      number   // V
  temp:      number   // °C
  hum:       number   // %
  gas:       number   // raw ADC
  pressure:  number   // Pa

  // status
  sats:      number
  state:     number
  state_name: StateName

  // link
  rssi:      number   // dBm
  snr:       number   // dB

  // statistics (from LinkState)
  packets_rx:   number
  packets_bad:  number
  packets_lost: number
  loss_pct:     number
  link_ok:      boolean
}

/** Heartbeat pushed by server every 0.5 s — keeps NO LINK banner alive */
export interface Heartbeat {
  type:         'heartbeat'
  link_ok:      boolean
  age_s:        number
  packets_rx:   number
  packets_bad:  number
  packets_lost: number
  loss_pct:     number
}

/** Ground-station GPS from LoRa #GS: lines or browser (simulator only) */
export interface GsUpdate {
  type:   'gs_update'
  lat:    number
  lon:    number
  alt:    number | null
  sats:   number | null
  source: 'lora' | 'browser' | 'none'
  fix:    boolean
}

export type ServerMessage = TelemetryPacket | Heartbeat | GsUpdate

/** One point in the rolling time-series charts / flight track */
export interface ChartPoint {
  t:        number   // t_ms
  lat:      number   // degrees
  lon:      number   // degrees
  alt_baro: number
  velocity: number
  ax:       number
  ay:       number
  az:       number
  rssi:     number
  batt:     number
  state:    number   // mission state 0–4
}

// ── GCS configuration (from /api/config) ─────────────────────

export interface GcsConfig {
  battery: {
    min_v:  number
    max_v:  number
    warn_v: number
    crit_v: number
  }
  link: {
    rssi_good_dbm: number
    rssi_warn_dbm: number
    timeout_s:     number
  }
  flight: {
    vel_warn_ms:          number
    vel_crit_ms:          number
    gps_sats_good:        number
    gps_sats_warn:        number
    accel_lateral_warn_g: number
    accel_az_deviation_g: number
  }
  lora: {
    frequency_mhz: number
    bandwidth_khz: number
    sf:            number
  }
  pins: {
    cansat: { sck: number; miso: number; mosi: number; cs: number; dio0: number; rst: number }
    ground: { sck: number; miso: number; mosi: number; cs: number; dio0: number; rst: number; led: number }
  }
}

/** Safe fallback — matches config.py defaults so the UI works before fetch completes */
export const DEFAULT_CONFIG: GcsConfig = {
  battery: { min_v: 3.0, max_v: 4.2, warn_v: 3.6, crit_v: 3.3 },
  link:    { rssi_good_dbm: -90, rssi_warn_dbm: -100, timeout_s: 2.0 },
  flight:  {
    vel_warn_ms: 5.0, vel_crit_ms: 8.0,
    gps_sats_good: 6, gps_sats_warn: 4,
    accel_lateral_warn_g: 0.5, accel_az_deviation_g: 0.3,
  },
  lora:    { frequency_mhz: 433, bandwidth_khz: 250, sf: 7 },
  pins:    {
    cansat: { sck: 18, miso: 19, mosi: 23, cs: 5, dio0: 2,  rst: 14 },
    ground: { sck: 5,  miso: 19, mosi: 27, cs: 18, dio0: 26, rst: 23, led: 25 },
  },
}

/** Ground station position */
export interface GroundStationPosition {
  lat: number
  lon: number
  alt?: number | null
  sats?: number | null
  source: 'lora' | 'browser' | 'manual'
}

export type RuntimeMode = 'simulator' | 'hardware' | 'replay'

/** Everything the UI needs, assembled by useTelemetry */
export interface TelemetryState {
  latest:      TelemetryPacket | null
  history:     ChartPoint[]          // last HISTORY_LEN points (charts)
  flightPath:  ChartPoint[]          // full flight, GPS-valid only (map)
  link_ok:     boolean
  age_s:       number                // seconds since last packet
  packets_rx:  number
  packets_bad: number
  packets_lost:number
  loss_pct:    number
  connected:   boolean               // WebSocket open
  config:      GcsConfig             // thresholds from /api/config
  groundStation: GroundStationPosition | null
  mode:        RuntimeMode           // simulator | hardware | replay
  paused:      boolean               // display frozen — data still received
  togglePause: () => void            // flip paused state
}
