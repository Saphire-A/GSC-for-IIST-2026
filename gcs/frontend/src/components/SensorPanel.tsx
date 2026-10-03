// SensorPanel.tsx — IMU, environment, GPS coords, link quality
// All alert thresholds come from GcsConfig — nothing hardcoded.

import type { TelemetryPacket, GcsConfig } from '../types'

interface Props {
  pkt:    TelemetryPacket | null
  dim:    boolean
  config: GcsConfig
}

function Row({ label, value, unit, color }: {
  label:  string
  value:  string
  unit?:  string
  color?: string
}) {
  return (
    <div className="flex justify-between items-baseline py-0.5">
      <span className="text-muted font-mono text-xs">{label}</span>
      <span className={`font-mono text-xs tabular-nums ${color ?? 'text-white'}`}>
        {value}
        {unit ? <span className="text-muted ml-0.5">{unit}</span> : null}
      </span>
    </div>
  )
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="mb-3">
      <p className="font-mono text-xs text-muted uppercase tracking-widest mb-1 border-b border-border pb-0.5">
        {title}
      </p>
      {children}
    </div>
  )
}

const fmt = (v: number, d = 3) => (v >= 0 ? '+' : '') + v.toFixed(d)

export function SensorPanel({ pkt, dim, config }: Props) {
  if (!pkt) {
    return (
      <div className="bg-panel border border-border rounded-lg p-4 font-mono text-xs text-muted">
        Waiting for data…
      </div>
    )
  }

  const { accel_lateral_warn_g, accel_az_deviation_g, gps_sats_good, gps_sats_warn } = config.flight
  const { rssi_good_dbm, rssi_warn_dbm } = config.link
  const { warn_v, crit_v } = config.battery

  return (
    <div className={`bg-panel border border-border rounded-lg p-4 ${dim ? 'opacity-30' : ''}`}>

      {/* Accelerometer */}
      <Section title="Accelerometer">
        <Row label="ax" value={fmt(pkt.ax)} unit="g"
          color={Math.abs(pkt.ax) > accel_lateral_warn_g ? 'text-amber-400' : 'text-white'} />
        <Row label="ay" value={fmt(pkt.ay)} unit="g"
          color={Math.abs(pkt.ay) > accel_lateral_warn_g ? 'text-amber-400' : 'text-white'} />
        <Row label="az" value={fmt(pkt.az)} unit="g"
          color={Math.abs(Math.abs(pkt.az) - 1.0) > accel_az_deviation_g ? 'text-amber-400' : 'text-green-400'} />
      </Section>

      {/* Gyroscope */}
      <Section title="Gyroscope">
        <Row label="gx" value={fmt(pkt.gx, 1)} unit="°/s" />
        <Row label="gy" value={fmt(pkt.gy, 1)} unit="°/s" />
        <Row label="gz" value={fmt(pkt.gz, 1)} unit="°/s" />
      </Section>

      {/* Environment */}
      <Section title="Environment">
        <Row label="Temp"     value={pkt.temp.toFixed(1)}          unit="°C" />
        <Row label="Humidity" value={String(pkt.hum)}              unit="%" />
        <Row label="Pressure" value={pkt.pressure.toLocaleString()} unit="Pa" />
        <Row label="Gas ADC"  value={String(pkt.gas)} />
      </Section>

      {/* GPS */}
      <Section title="GPS">
        <Row label="Lat"  value={pkt.lat.toFixed(6)} unit="°" />
        <Row label="Lon"  value={pkt.lon.toFixed(6)} unit="°" />
        <Row label="Sats" value={String(pkt.sats)}
          color={
            pkt.sats >= gps_sats_good ? 'text-green-400' :
            pkt.sats >= gps_sats_warn ? 'text-amber-400' : 'text-red-400'
          } />
      </Section>

      {/* Battery */}
      <Section title="Battery">
        <Row label="Voltage" value={pkt.batt.toFixed(3)} unit="V"
          color={
            pkt.batt < crit_v ? 'text-red-400' :
            pkt.batt < warn_v ? 'text-amber-400' : 'text-green-400'
          } />
      </Section>

      {/* Link */}
      <Section title="Link">
        <Row label="RSSI" value={String(pkt.rssi)} unit="dBm"
          color={
            pkt.rssi > rssi_good_dbm ? 'text-green-400' :
            pkt.rssi > rssi_warn_dbm ? 'text-amber-400' : 'text-red-400'
          } />
        <Row label="SNR"  value={pkt.snr.toFixed(1)} unit="dB" />
        <Row label="Seq"  value={String(pkt.seq).padStart(5, '0')} />
      </Section>

    </div>
  )
}
