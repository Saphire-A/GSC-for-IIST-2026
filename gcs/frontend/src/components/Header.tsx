// Header.tsx — top bar: mission state, seq, link status, packet stats

import type { TelemetryState } from '../types'

const STATE_COLORS: Record<string, string> = {
  PAD:     'text-cyan-400',
  ASCENT:  'text-yellow-400',
  APOGEE:  'text-purple-400',
  DESCENT: 'text-green-400',
  LANDED:  'text-blue-400',
  UNKNOWN: 'text-gray-400',
}

interface Props {
  state: TelemetryState
}

export function Header({ state }: Props) {
  const { latest, link_ok, connected, packets_rx, packets_lost, packets_bad, loss_pct, age_s } = state
  const stateName = latest?.state_name ?? 'UNKNOWN'
  const stateColor = STATE_COLORS[stateName] ?? 'text-gray-400'

  return (
    <header className="flex items-center justify-between px-4 py-2 bg-panel border-b border-border">
      {/* Left — branding */}
      <div className="flex items-center gap-3">
        <span className="text-accent font-mono font-semibold text-sm tracking-widest uppercase">
          CanSat GCS
        </span>
        <span className="text-border">│</span>
        <span className={`font-mono font-semibold text-sm tracking-widest ${stateColor}`}>
          {stateName}
        </span>
        {latest && (
          <>
            <span className="text-border">│</span>
            <span className="font-mono text-xs text-muted">
              SEQ <span className="text-white">{String(latest.seq).padStart(5, '0')}</span>
            </span>
            <span className="font-mono text-xs text-muted">
              T+ <span className="text-white">{(latest.t_ms / 1000).toFixed(1)}s</span>
            </span>
          </>
        )}
      </div>

      {/* Right — link quality */}
      <div className="flex items-center gap-4 font-mono text-xs">
        {/* Packet stats */}
        <div className="flex items-center gap-3 text-muted">
          <span>RX <span className="text-white">{packets_rx}</span></span>
          <span>LOST <span className={packets_lost > 0 ? 'text-warning' : 'text-white'}>{packets_lost}</span></span>
          <span>BAD <span className={packets_bad > 0 ? 'text-warning' : 'text-white'}>{packets_bad}</span></span>
          <span>
            LOSS{' '}
            <span className={loss_pct > 10 ? 'text-danger' : loss_pct > 3 ? 'text-warning' : 'text-white'}>
              {loss_pct.toFixed(1)}%
            </span>
          </span>
        </div>

        {/* RSSI / SNR */}
        {latest && (
          <div className="flex items-center gap-2 text-muted">
            <span>
              RSSI{' '}
              <span className={latest.rssi > -90 ? 'text-success' : latest.rssi > -100 ? 'text-warning' : 'text-danger'}>
                {latest.rssi} dBm
              </span>
            </span>
            <span>SNR <span className="text-white">{latest.snr.toFixed(1)} dB</span></span>
          </div>
        )}

        {/* Link pill */}
        <LinkBadge ok={link_ok} connected={connected} age={age_s} />
      </div>
    </header>
  )
}

function LinkBadge({ ok, connected, age }: { ok: boolean; connected: boolean; age: number }) {
  if (!connected) {
    return (
      <span className="px-2 py-0.5 rounded text-xs font-semibold bg-gray-800 text-muted animate-pulse">
        WS OFFLINE
      </span>
    )
  }
  if (!ok) {
    return (
      <span className="px-2 py-0.5 rounded text-xs font-semibold bg-danger text-white animate-pulse">
        NO LINK  {age < 9999 ? `${age.toFixed(0)}s` : ''}
      </span>
    )
  }
  return (
    <span className="px-2 py-0.5 rounded text-xs font-semibold bg-success/20 text-success">
      LINK OK
    </span>
  )
}
