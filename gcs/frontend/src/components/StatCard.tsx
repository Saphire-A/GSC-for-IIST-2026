// StatCard.tsx â€” compact metric cards with colored left-border accent

import type { GcsConfig } from '../types'

type Color = 'default' | 'success' | 'warning' | 'danger' | 'cyan'

const BORDER_COLOR: Record<Color, string> = {
  default: 'border-l-border',
  success: 'border-l-success',
  warning: 'border-l-warning',
  danger:  'border-l-danger',
  cyan:    'border-l-cyan',
}

const VALUE_COLOR: Record<Color, string> = {
  default: 'text-text',
  success: 'text-success',
  warning: 'text-warning',
  danger:  'text-danger',
  cyan:    'text-cyan',
}

const GLOW: Record<Color, string> = {
  default: '',
  success: 'shadow-[0_0_12px_rgba(16,185,129,0.1)]',
  warning: 'shadow-[0_0_12px_rgba(245,158,11,0.1)]',
  danger:  'shadow-[0_0_12px_rgba(244,63,94,0.1)]',
  cyan:    'shadow-[0_0_12px_rgba(6,182,212,0.12)]',
}

interface Props {
  label:   string
  value:   string
  unit?:   string
  sub?:    string
  color?:  Color
  bar?:    number   // 0â€“100 fill bar (used for battery %)
}

export function StatCard({ label, value, unit, sub, color = 'default', bar }: Props) {
  return (
    <div className={`
      bg-panel border border-border border-l-4 ${BORDER_COLOR[color]} ${GLOW[color]}
      rounded-lg px-3 py-2.5 flex flex-col gap-1 min-w-0
    `}>
      {/* Label row */}
      <span className="font-sans text-[10px] font-semibold text-muted uppercase tracking-widest leading-none">
        {label}
      </span>

      {/* Value row */}
      <div className="flex items-baseline gap-1.5">
        <span className={`font-mono font-bold text-xl tabular-nums leading-tight ${VALUE_COLOR[color]}`}>
          {value}
        </span>
        {unit && (
          <span className="font-mono text-xs text-muted leading-tight">{unit}</span>
        )}
      </div>

      {/* Optional fill bar (battery) */}
      {bar !== undefined && (
        <div className="h-1 rounded-full bg-border overflow-hidden mt-0.5">
          <div
            className={`h-full rounded-full transition-all duration-500 ${
              color === 'danger'  ? 'bg-danger'  :
              color === 'warning' ? 'bg-warning' : 'bg-success'
            }`}
            style={{ width: `${Math.max(0, Math.min(100, bar))}%` }}
          />
        </div>
      )}

      {/* Sub-label */}
      {sub && (
        <span className="font-mono text-[10px] text-muted leading-none">{sub}</span>
      )}
    </div>
  )
}

// â”€â”€ Typed wrappers â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export function AltitudeCard({ alt_baro, alt_gps }: { alt_baro: number; alt_gps: number }) {
  return (
    <StatCard
      label="Altitude"
      value={alt_baro.toFixed(1)}
      unit="m"
      sub={`GPS  ${alt_gps.toFixed(1)} m`}
      color="cyan"
    />
  )
}

export function VelocityCard({ velocity, config }: { velocity: number; config: GcsConfig }) {
  const color: Color =
    velocity > config.flight.vel_crit_ms ? 'danger' :
    velocity > config.flight.vel_warn_ms ? 'warning' : 'success'
  return <StatCard label="Velocity" value={velocity.toFixed(2)} unit="m/s" color={color} />
}

export function BatteryCard({ batt, config }: { batt: number; config: GcsConfig }) {
  const { min_v, max_v, warn_v, crit_v } = config.battery
  const color: Color = batt < crit_v ? 'danger' : batt < warn_v ? 'warning' : 'success'
  const pct = max_v > min_v
    ? Math.max(0, Math.min(100, ((batt - min_v) / (max_v - min_v)) * 100))
    : 0
  return (
    <StatCard
      label="Battery"
      value={batt.toFixed(2)}
      unit="V"
      sub={`${pct.toFixed(0)}%`}
      color={color}
      bar={pct}
    />
  )
}

export function RSSICard({ rssi, snr, config }: { rssi: number; snr: number; config: GcsConfig }) {
  const { rssi_good_dbm, rssi_warn_dbm } = config.link
  const color: Color =
    rssi > rssi_good_dbm ? 'success' :
    rssi > rssi_warn_dbm ? 'warning' : 'danger'
  return (
    <StatCard label="RSSI" value={String(rssi)} unit="dBm" sub={`SNR  ${snr.toFixed(1)} dB`} color={color} />
  )
}

export function SatsCard({ sats, state_name, config }: { sats: number; state_name: string; config: GcsConfig }) {
  const { gps_sats_good, gps_sats_warn } = config.flight
  const color: Color =
    sats >= gps_sats_good ? 'success' :
    sats >= gps_sats_warn ? 'warning' : 'danger'
  return <StatCard label="GPS Sats" value={String(sats)} sub={state_name} color={color} />
}
