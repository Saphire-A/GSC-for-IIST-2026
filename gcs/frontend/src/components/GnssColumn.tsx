// GnssColumn.tsx â€” GNSS-I (position/altitude) + GNSS-II (motion/environment)

import type { TelemetryPacket, GcsConfig } from '../types'

interface Props { pkt: TelemetryPacket | null; config: GcsConfig }

function Tile({ label, value, unit, accent = 'amber' }: {
  label:   string
  value:   string
  unit?:   string
  accent?: 'amber' | 'cyan' | 'green' | 'sub'
}) {
  const valueColor =
    accent === 'cyan'  ? '#28A9E8' :
    accent === 'green' ? '#39C86A' :
    accent === 'sub'   ? '#C9A88E' : '#FFEEDB'   // amber default

  return (
    <div className="rounded p-2 flex flex-col gap-0.5 min-w-0"
      style={{ background: '#0A0604', border: '1px solid #3D2A1E' }}>
      <span className="font-sans text-[9px] uppercase tracking-widest truncate" style={{ color: '#96705B' }}>
        {label}
      </span>
      <div className="flex items-baseline gap-1 min-w-0">
        <span className="font-mono text-sm font-bold tabular-nums truncate" style={{ color: valueColor }}>
          {value}
        </span>
        {unit && (
          <span className="font-mono text-[9px] shrink-0" style={{ color: '#C9A88E' }}>{unit}</span>
        )}
      </div>
    </div>
  )
}

function GnssCard({ title, primaryLabel, primaryValue, primaryUnit, primaryAccent = 'amber', tiles }: {
  title:          string
  primaryLabel:   string
  primaryValue:   string
  primaryUnit:    string
  primaryAccent?: 'amber' | 'cyan'
  tiles: { label: string; value: string; unit?: string; accent?: 'amber' | 'cyan' | 'green' | 'sub' }[]
}) {
  const primaryColor = primaryAccent === 'cyan' ? '#28A9E8' : '#FFEEDB'

  return (
    <div className="flex flex-col flex-1 min-h-0 overflow-hidden rounded-lg"
      style={{ background: '#160C07', border: '1px solid #3D2A1E' }}>

      {/* Header strip */}
      <div className="flex items-center gap-2 px-2 py-1.5 header-panel">
        <div className="accent-tag self-stretch rounded-sm" />
        <span className="font-sans text-[11px] font-bold uppercase tracking-widest" style={{ color: '#FFEEDB' }}>
          {title}
        </span>
      </div>

      {/* Primary metric box */}
      <div className="mx-2 mt-2 rounded px-3 py-3 flex flex-col items-center justify-center"
        style={{ background: '#0A0604', border: '1px solid #3D2A1E' }}>
        <span className="font-sans text-[9px] uppercase tracking-widest mb-1" style={{ color: '#96705B' }}>
          {primaryLabel}
        </span>
        <div className="flex items-baseline gap-1">
          <span className="font-mono font-bold text-2xl tabular-nums" style={{ color: primaryColor }}>
            {primaryValue}
          </span>
          <span className="font-mono text-xs" style={{ color: '#C9A88E' }}>{primaryUnit}</span>
        </div>
      </div>

      {/* 2Ã—2 tiles */}
      <div className="grid grid-cols-2 gap-1.5 p-2 mt-auto">
        {tiles.map(t => <Tile key={t.label} {...t} />)}
      </div>
    </div>
  )
}

export function GnssColumn({ pkt, config }: Props) {
  const { gps_sats_good, gps_sats_warn } = config.flight
  const { warn_v, crit_v }               = config.battery

  return (
    <div className="flex flex-col gap-2 rounded-lg p-2 min-h-0 overflow-hidden"
      style={{ background: '#0F0906', border: '1px solid #3D2A1E' }}>

      {/* GNSS-I â€” position / altitude */}
      <GnssCard
        title="GNSS-I"
        primaryLabel="BARO ALTITUDE"
        primaryValue={pkt ? pkt.alt_baro.toFixed(1) : '--.-'}
        primaryUnit="m"
        primaryAccent="amber"
        tiles={[
          { label: 'LAT',     value: pkt ? pkt.lat.toFixed(5) : '--', accent: 'cyan' },
          { label: 'LON',     value: pkt ? pkt.lon.toFixed(5) : '--', accent: 'cyan' },
          { label: 'ALT GPS', value: pkt ? pkt.alt_gps.toFixed(1) : '--', unit: 'm', accent: 'sub' },
          { label: 'SATS',    value: pkt ? String(pkt.sats) : '--',
            accent: pkt
              ? pkt.sats >= gps_sats_good ? 'green'
              : pkt.sats >= gps_sats_warn  ? 'amber' : 'sub'
              : 'sub' },
        ]}
      />

      {/* GNSS-II â€” motion / environment */}
      <GnssCard
        title="GNSS-II"
        primaryLabel="VELOCITY"
        primaryValue={pkt ? Math.abs(pkt.velocity).toFixed(2) : '--.--'}
        primaryUnit="m/s"
        primaryAccent="cyan"
        tiles={[
          { label: 'TEMP',  value: pkt ? pkt.temp.toFixed(1)           : '--', unit: '°C',  accent: 'sub'   },
          { label: 'HUM',   value: pkt ? String(pkt.hum)               : '--', unit: '%',   accent: 'sub'   },
          { label: 'PRESS', value: pkt ? (pkt.pressure/100).toFixed(0) : '--', unit: 'hPa', accent: 'sub'   },
          { label: 'GAS',   value: pkt ? String(pkt.gas)               : '--', unit: 'ADC', accent: 'sub'   },
          { label: 'BATT',  value: pkt ? pkt.batt.toFixed(2)           : '--', unit: 'V',
            accent: pkt
              ? pkt.batt < crit_v ? 'sub'
              : pkt.batt < warn_v  ? 'amber' : 'green'
              : 'sub' },
        ]}
      />
    </div>
  )
}
