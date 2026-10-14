// SensorPanel.tsx â€” compact 2-col data grid, no dimming

import type { TelemetryPacket, GcsConfig, RuntimeMode } from '../types'

interface Props {
  pkt:    TelemetryPacket | null
  config: GcsConfig
  mode:   RuntimeMode
}

// â”€â”€ Single data cell â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
function Cell({ label, value, unit, color }: {
  label:  string
  value:  string
  unit?:  string
  color?: string
}) {
  return (
    <div className="bg-panel2 rounded-lg px-2.5 py-2 flex flex-col gap-0.5 min-w-0">
      <span className="font-sans text-[9px] font-semibold text-muted uppercase tracking-widest truncate">
        {label}
      </span>
      <div className="flex items-baseline gap-1 min-w-0">
        <span className={`font-mono text-sm font-semibold tabular-nums truncate ${color ?? 'text-text'}`}>
          {value}
        </span>
        {unit && (
          <span className="font-mono text-[9px] text-muted shrink-0">{unit}</span>
        )}
      </div>
    </div>
  )
}

// â”€â”€ Section header â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
function SectionHead({ title }: { title: string }) {
  return (
    <div className="col-span-2 flex items-center gap-2 mt-1">
      <span className="font-sans text-[9px] font-bold text-muted uppercase tracking-widest">
        {title}
      </span>
      <div className="flex-1 h-px bg-border" />
    </div>
  )
}

const fmt = (v: number, d = 2) => (v >= 0 ? '+' : '') + v.toFixed(d)

export function SensorPanel({ pkt, config, mode }: Props) {
  // â”€â”€ Mode badge â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  const [modeLabel, modeCls] =
    mode === 'hardware' ? ['â— Live LoRa',    'text-emerald-300 bg-emerald-950 border-emerald-800'] :
    mode === 'replay'   ? ['â–¶ Replay',        'text-amber-300   bg-amber-950   border-amber-800']   :
                          ['âŸ³ Sim',           'text-violet-300  bg-violet-950  border-violet-800']

  if (!pkt) {
    return (
      <div className="bg-panel border border-border rounded-xl p-3 flex flex-col gap-2">
        <div className={`font-sans text-[10px] font-semibold px-2 py-1 rounded border w-fit ${modeCls}`}>
          {modeLabel}
        </div>
        <p className="font-sans text-sm text-muted text-center py-4">Waiting for dataâ€¦</p>
      </div>
    )
  }

  const { accel_lateral_warn_g, accel_az_deviation_g, gps_sats_good, gps_sats_warn } = config.flight
  const { rssi_good_dbm, rssi_warn_dbm } = config.link
  const { warn_v, crit_v } = config.battery

  return (
    <div className="bg-panel border border-border rounded-xl p-3 flex flex-col gap-2">

      {/* Mode badge */}
      <div className={`font-sans text-[10px] font-semibold px-2.5 py-1 rounded-lg border w-fit ${modeCls}`}>
        {modeLabel}
      </div>

      {/* 2-col data grid */}
      <div className="grid grid-cols-2 gap-1.5">

        <SectionHead title="Accel" />
        <Cell label="ax" value={fmt(pkt.ax)} unit="g"
          color={Math.abs(pkt.ax) > accel_lateral_warn_g ? 'text-warning' : 'text-text'} />
        <Cell label="ay" value={fmt(pkt.ay)} unit="g"
          color={Math.abs(pkt.ay) > accel_lateral_warn_g ? 'text-warning' : 'text-text'} />
        <Cell label="az" value={fmt(pkt.az)} unit="g"
          color={Math.abs(Math.abs(pkt.az) - 1) > accel_az_deviation_g ? 'text-warning' : 'text-success'} />
        <Cell label="State" value={pkt.state_name} />

        <SectionHead title="Gyro" />
        <Cell label="gx" value={fmt(pkt.gx, 1)} unit="Â°/s" />
        <Cell label="gy" value={fmt(pkt.gy, 1)} unit="Â°/s" />
        <Cell label="gz" value={fmt(pkt.gz, 1)} unit="Â°/s" />
        <Cell label="Seq" value={String(pkt.seq).padStart(5, '0')} />

        <SectionHead title="Environment" />
        <Cell label="Temp"     value={pkt.temp.toFixed(1)}          unit="Â°C" />
        <Cell label="Humidity" value={String(pkt.hum)}              unit="%" />
        <Cell label="Pressure" value={(pkt.pressure / 100).toFixed(1)} unit="hPa" />
        <Cell label="Gas"      value={String(pkt.gas)}              unit="ADC" />

        <SectionHead title="GPS" />
        <Cell label="Lat"  value={pkt.lat.toFixed(5)}  unit="Â°" />
        <Cell label="Lon"  value={pkt.lon.toFixed(5)}  unit="Â°" />
        <Cell label="Sats" value={String(pkt.sats)}
          color={pkt.sats >= gps_sats_good ? 'text-success' : pkt.sats >= gps_sats_warn ? 'text-warning' : 'text-danger'} />
        <Cell label="Alt GPS" value={pkt.alt_gps.toFixed(1)} unit="m" />

        <SectionHead title="Link" />
        <Cell label="RSSI" value={String(pkt.rssi)} unit="dBm"
          color={pkt.rssi > rssi_good_dbm ? 'text-success' : pkt.rssi > rssi_warn_dbm ? 'text-warning' : 'text-danger'} />
        <Cell label="SNR"  value={pkt.snr.toFixed(1)} unit="dB" />
        <Cell label="Batt" value={pkt.batt.toFixed(2)} unit="V"
          color={pkt.batt < crit_v ? 'text-danger' : pkt.batt < warn_v ? 'text-warning' : 'text-success'} />
        <Cell label="T+"   value={`${(pkt.t_ms / 1000).toFixed(1)}`} unit="s" />

      </div>
    </div>
  )
}
