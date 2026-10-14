// Header.tsx

import type { TelemetryState, RuntimeMode } from '../types'

// Aerospace color coding per state
const STATE_COLOR: Record<string, string> = {
  PAD:     '#C9A88E',   // sub â€” waiting
  ASCENT:  '#FFEEDB',   // amber â€” active mission
  APOGEE:  '#FFEEDB',   // amber â€” peak event
  DESCENT: '#28A9E8',   // cyan â€” descent/navigation
  LANDED:  '#39C86A',   // green â€” success
  UNKNOWN: '#96705B',   // dim
}

const MODE_STYLE: Record<RuntimeMode, { label: string; color: string; border: string; bg: string }> = {
  simulator: { label: 'SIM',  color: '#C9A88E', border: '#96705B', bg: '#1E1109' },
  hardware:  { label: 'HW',   color: '#39C86A', border: '#1A4A28', bg: '#0A1A0D' },
  replay:    { label: 'REC',  color: '#28A9E8', border: '#153A50', bg: '#050F18' },
}

interface Props { state: TelemetryState }

function Divider() {
  return <div className="w-px h-6 shrink-0" style={{ background: '#3D2A1E' }} />
}

function Metric({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <div className="flex flex-col items-center gap-0.5 px-3">
      <span className="font-mono text-xs font-bold tabular-nums" style={{ color: color ?? '#FFEEDB' }}>
        {value}
      </span>
      <span className="font-sans text-[9px] uppercase tracking-widest whitespace-nowrap" style={{ color: '#96705B' }}>
        {label}
      </span>
    </div>
  )
}

export function Header({ state }: Props) {
  const { latest, link_ok, connected, packets_rx, packets_lost, packets_bad, loss_pct, age_s, mode, paused, togglePause, config } = state
  const stateName  = latest?.state_name ?? 'UNKNOWN'
  const stateColor = STATE_COLOR[stateName] ?? '#96705B'
  const m          = MODE_STYLE[mode]

  return (
    <header className="flex items-stretch shrink-0"
      style={{ height: 50, background: '#0F0906', borderBottom: '1px solid #3D2A1E' }}>

      {/* LEFT â€” logo + state */}
      <div className="flex items-center gap-3 px-4 shrink-0" style={{ minWidth: 220, borderRight: '1px solid #3D2A1E' }}>
        {/* Logo circle */}
        <div className="w-8 h-8 rounded-full flex items-center justify-center shrink-0"
          style={{ background: '#000000', border: '1.5px solid #FFEEDB', boxShadow: '0 0 8px rgba(242,163,58,0.2)' }}>
          <span className="font-mono font-bold text-[11px]" style={{ color: '#FFEEDB' }}>CS</span>
        </div>
        <div className="flex flex-col gap-0.5">
          <span className="font-sans font-bold text-sm uppercase tracking-widest leading-none" style={{ color: '#FFEEDB' }}>
            CanSat GCS
          </span>
          <div className="flex items-center gap-1.5 font-mono text-[10px]">
            <span style={{ color: stateColor }} className="font-semibold">{stateName}</span>
            <span style={{ color: '#3D2A1E' }}>â”‚</span>
            <span className="font-semibold px-1.5 py-px rounded text-[9px]"
              style={{ color: m.color, border: `1px solid ${m.border}`, background: m.bg }}>
              {m.label}
            </span>
            {latest && (
              <>
                <span style={{ color: '#3D2A1E' }}>â”‚</span>
                <span style={{ color: '#C9A88E' }}>
                  T+<span className="ml-0.5" style={{ color: '#FFEEDB' }}>{(latest.t_ms / 1000).toFixed(1)}s</span>
                </span>
              </>
            )}
          </div>
        </div>
      </div>

      {/* CENTER â€” live telemetry metrics */}
      <div className="flex flex-1 items-center justify-center gap-0">
        <Metric label="RX"   value={String(packets_rx)} />
        <Divider />
        <Metric label="LOST" value={String(packets_lost)} color={packets_lost > 0 ? '#D9534F' : '#FFEEDB'} />
        <Divider />
        <Metric label="BAD"  value={String(packets_bad)}  color={packets_bad  > 0 ? '#D9534F' : '#FFEEDB'} />
        <Divider />
        <Metric label="LOSS" value={`${loss_pct.toFixed(1)}%`}
          color={loss_pct > 10 ? '#D9534F' : loss_pct > 3 ? '#FFEEDB' : '#FFEEDB'} />

        {latest && (
          <>
            <Divider />
            <Metric label="RSSI" value={`${latest.rssi}dBm`}
              color={latest.rssi > config.link.rssi_good_dbm ? '#39C86A' : latest.rssi > config.link.rssi_warn_dbm ? '#FFEEDB' : '#D9534F'} />
            <Divider />
            <Metric label="SNR"  value={`${latest.snr.toFixed(1)}dB`} />
            <Divider />
            <Metric label="SEQ"  value={String(latest.seq).padStart(5, '0')} />
            <Divider />
            <Metric label="BATT" value={`${latest.batt.toFixed(2)}V`}
              color={latest.batt < config.battery.crit_v ? '#D9534F' : latest.batt < config.battery.warn_v ? '#FFEEDB' : '#39C86A'} />
            <Divider />
            <Metric label="SATS" value={String(latest.sats)}
              color={latest.sats >= config.flight.gps_sats_good ? '#39C86A' : latest.sats >= config.flight.gps_sats_warn ? '#FFEEDB' : '#D9534F'} />
          </>
        )}
      </div>

      {/* RIGHT â€” pause/resume + link status */}
      <div className="flex items-center gap-3 px-4 shrink-0" style={{ borderLeft: '1px solid #3D2A1E' }}>

        {/* Pause / Resume button */}
        <button
          onClick={togglePause}
          title={paused ? 'Resume data display' : 'Pause data display'}
          className="flex items-center gap-2 px-3 py-1.5 rounded font-mono text-xs font-bold transition-all"
          style={paused ? {
            color:       '#FFEEDB',
            border:      '1px solid #FFEEDB',
            background:  'rgba(242,163,58,0.10)',
            boxShadow:   '0 0 8px rgba(242,163,58,0.15)',
          } : {
            color:       '#C9A88E',
            border:      '1px solid #3D2A1E',
            background:  '#160C07',
          }}
        >
          <span style={{ fontSize: 13 }}>{paused ? 'â–¶' : 'â¸'}</span>
          <span>{paused ? 'RESUME' : 'PAUSE'}</span>
          {paused && (
            <span className="animate-pulse text-[9px] ml-1" style={{ color: '#FFEEDB' }}>
              â— FROZEN
            </span>
          )}
        </button>

        {/* Link status */}
        {!connected ? (
          <span className="font-mono text-xs font-bold px-2.5 py-1 rounded animate-pulse"
            style={{ color: '#C9A88E', border: '1px solid #3D2A1E', background: '#160C07' }}>
            OFFLINE
          </span>
        ) : !link_ok ? (
          <span className="font-mono text-xs font-bold px-2.5 py-1 rounded animate-pulse"
            style={{ color: '#D9534F', border: '1px solid #5A1A1A', background: '#160707' }}>
            NO LINK {age_s < 9999 ? `${age_s.toFixed(0)}s` : ''}
          </span>
        ) : (
          <span className="font-mono text-xs font-bold px-2.5 py-1 rounded"
            style={{ color: '#39C86A', border: '1px solid #1A4A28', background: '#0A1A0D' }}>
            â— LINK OK
          </span>
        )}
      </div>
    </header>
  )
}
