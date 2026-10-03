// StatCard.tsx — single metric card used in the top row
// All thresholds come from GcsConfig — nothing hardcoded here.

import type { GcsConfig } from '../types'

interface Props {
  label:  string
  value:  string
  unit?:  string
  sub?:   string
  color?: 'default' | 'success' | 'warning' | 'danger' | 'accent'
  dim?:   boolean
}

const COLOR_MAP = {
  default: 'text-white',
  success: 'text-green-400',
  warning: 'text-amber-400',
  danger:  'text-red-400',
  accent:  'text-blue-400',
}

export function StatCard({ label, value, unit, sub, color = 'default', dim = false }: Props) {
  const valueColor = dim ? 'text-gray-600' : COLOR_MAP[color]
  return (
    <div className="bg-panel border border-border rounded-lg p-4 flex flex-col gap-1 min-w-0">
      <span className="text-muted font-mono text-xs uppercase tracking-widest">{label}</span>
      <div className="flex items-baseline gap-1">
        <span className={`font-mono font-semibold text-2xl tabular-nums ${valueColor}`}>
          {value}
        </span>
        {unit && (
          <span className={`font-mono text-sm ${dim ? 'text-gray-700' : 'text-muted'}`}>
            {unit}
          </span>
        )}
      </div>
      {sub && (
        <span className={`font-mono text-xs ${dim ? 'text-gray-700' : 'text-muted'}`}>
          {sub}
        </span>
      )}
    </div>
  )
}

// ── Typed wrappers — all thresholds from config ───────────────

export function AltitudeCard({
  alt_baro, alt_gps, dim,
}: { alt_baro: number; alt_gps: number; dim: boolean }) {
  return (
    <StatCard
      label="Altitude"
      value={alt_baro.toFixed(1)}
      unit="m"
      sub={`GPS ${alt_gps.toFixed(1)} m`}
      color="accent"
      dim={dim}
    />
  )
}

export function VelocityCard({
  velocity, dim, config,
}: { velocity: number; dim: boolean; config: GcsConfig }) {
  const color =
    velocity > config.flight.vel_crit_ms ? 'danger' :
    velocity > config.flight.vel_warn_ms ? 'warning' : 'success'
  return (
    <StatCard
      label="Velocity"
      value={velocity.toFixed(2)}
      unit="m/s"
      color={color}
      dim={dim}
    />
  )
}

export function BatteryCard({
  batt, dim, config,
}: { batt: number; dim: boolean; config: GcsConfig }) {
  const { min_v, max_v, warn_v, crit_v } = config.battery
  const color =
    batt < crit_v ? 'danger' :
    batt < warn_v ? 'warning' : 'success'
  const range = max_v - min_v
  const pct   = range > 0
    ? Math.max(0, Math.min(100, ((batt - min_v) / range) * 100))
    : 0
  return (
    <StatCard
      label="Battery"
      value={batt.toFixed(3)}
      unit="V"
      sub={`${pct.toFixed(0)}% (${min_v}–${max_v} V)`}
      color={color}
      dim={dim}
    />
  )
}

export function RSSICard({
  rssi, snr, dim, config,
}: { rssi: number; snr: number; dim: boolean; config: GcsConfig }) {
  const { rssi_good_dbm, rssi_warn_dbm } = config.link
  const color =
    rssi > rssi_good_dbm ? 'success' :
    rssi > rssi_warn_dbm ? 'warning' : 'danger'
  return (
    <StatCard
      label="RSSI"
      value={String(rssi)}
      unit="dBm"
      sub={`SNR ${snr.toFixed(1)} dB`}
      color={color}
      dim={dim}
    />
  )
}

export function SatsCard({
  sats, state_name, dim, config,
}: { sats: number; state_name: string; dim: boolean; config: GcsConfig }) {
  const { gps_sats_good, gps_sats_warn } = config.flight
  const color =
    sats >= gps_sats_good ? 'success' :
    sats >= gps_sats_warn ? 'warning' : 'danger'
  return (
    <StatCard
      label="GPS Sats"
      value={String(sats)}
      sub={state_name}
      color={color}
      dim={dim}
    />
  )
}
