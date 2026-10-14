// StateColumn.tsx

import type { RuntimeMode } from '../types'

interface Props {
  stateName: string
  mode:      RuntimeMode
  seq:       number | null
  tMs:       number | null
}

// Aerospace color coding per stage
const STAGE_STYLE: Record<string, { color: string; glow: string }> = {
  PAD:     { color: '#C9A88E', glow: 'rgba(154,143,130,0.12)' },
  ASCENT:  { color: '#FFEEDB', glow: 'rgba(242,163,58,0.15)'  },
  APOGEE:  { color: '#FFEEDB', glow: 'rgba(242,163,58,0.15)'  },
  DESCENT: { color: '#28A9E8', glow: 'rgba(40,169,232,0.15)'  },
  LANDED:  { color: '#39C86A', glow: 'rgba(57,200,106,0.15)'  },
  UNKNOWN: { color: '#96705B', glow: 'none'                   },
}

const STAGES: { key: string; label: string; sub: string }[] = [
  { key: 'PAD',     label: 'PAD',     sub: 'Pre-launch hold' },
  { key: 'ASCENT',  label: 'ASCENT',  sub: 'Powered climb'   },
  { key: 'APOGEE',  label: 'APOGEE',  sub: 'Peak altitude'   },
  { key: 'DESCENT', label: 'DESCENT', sub: 'Chute descent'   },
  { key: 'LANDED',  label: 'LANDED',  sub: 'Recovery phase'  },
  { key: 'UNKNOWN', label: 'UNKNOWN', sub: 'No data'         },
]

const MODE_STYLE: Record<RuntimeMode, { label: string; color: string; border: string; bg: string }> = {
  simulator: { label: 'SIMULATOR', color: '#C9A88E', border: '#3D2A1E', bg: '#1E1109' },
  hardware:  { label: 'HARDWARE',  color: '#39C86A', border: '#1A4A28', bg: '#0A1A0D' },
  replay:    { label: 'REPLAY',    color: '#28A9E8', border: '#153A50', bg: '#050F18' },
}

export function StateColumn({ stateName, mode, seq, tMs }: Props) {
  const m = MODE_STYLE[mode]

  return (
    <div className="flex flex-col rounded-lg p-2 gap-2 min-h-0 overflow-hidden"
      style={{ background: '#0F0906', border: '1px solid #3D2A1E' }}>

      {/* Header */}
      <div className="flex items-center gap-2 px-2 py-1.5 header-panel rounded">
        <div className="accent-tag self-stretch rounded-sm" />
        <span className="font-sans text-[11px] font-bold uppercase tracking-widest" style={{ color: '#FFEEDB' }}>
          SW State
        </span>
      </div>

      {/* Mode badge */}
      <div className="font-mono text-[10px] font-semibold px-2 py-1 rounded border text-center"
        style={{ color: m.color, borderColor: m.border, background: m.bg }}>
        {m.label}
      </div>

      {/* Stage stack */}
      <div className="flex flex-col gap-1.5 flex-1 min-h-0 overflow-y-auto">
        {STAGES.map(s => {
          const isActive = s.key === stateName
          const style    = STAGE_STYLE[s.key] ?? STAGE_STYLE.UNKNOWN
          return (
            <div key={s.key}
              className="flex items-center gap-3 px-3 py-2.5 rounded border transition-all duration-150"
              style={{
                background:  isActive ? `rgba(${hexToRgb(style.color)},0.06)` : '#160C07',
                borderColor: isActive ? style.color : '#3D2A1E',
                boxShadow:   isActive ? `0 0 8px ${style.glow}` : 'none',
              }}
            >
              <div className="w-2 h-2 rounded-full shrink-0"
                style={{ background: isActive ? style.color : '#3D2A1E' }} />
              <div className="flex flex-col min-w-0">
                <span className="font-mono text-xs font-bold tracking-wider"
                  style={{ color: isActive ? style.color : '#C9A88E' }}>
                  {s.label}
                </span>
                <span className="font-sans text-[9px] truncate" style={{ color: '#96705B' }}>
                  {s.sub}
                </span>
              </div>
              {isActive && (
                <span className="ml-auto text-xs shrink-0" style={{ color: style.color }}>â–¶</span>
              )}
            </div>
          )
        })}
      </div>

      {/* Footer */}
      <div className="pt-2 flex flex-col gap-1" style={{ borderTop: '1px solid #3D2A1E' }}>
        <div className="flex justify-between font-mono text-[10px]">
          <span style={{ color: '#96705B' }}>SEQ</span>
          <span style={{ color: '#FFEEDB' }}>{seq !== null ? String(seq).padStart(5, '0') : 'â€”'}</span>
        </div>
        <div className="flex justify-between font-mono text-[10px]">
          <span style={{ color: '#96705B' }}>UPTIME</span>
          <span style={{ color: '#FFEEDB' }}>{tMs !== null ? `${(tMs/1000).toFixed(1)}s` : 'â€”'}</span>
        </div>
      </div>
    </div>
  )
}

// Helper â€” hex color â†’ "r,g,b" for rgba() usage
function hexToRgb(hex: string): string {
  const r = parseInt(hex.slice(1,3), 16)
  const g = parseInt(hex.slice(3,5), 16)
  const b = parseInt(hex.slice(5,7), 16)
  return `${r},${g},${b}`
}
