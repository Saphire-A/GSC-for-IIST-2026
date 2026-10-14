// App.tsx â€” resizable column layout with drag dividers

import { useCallback, useRef, useState } from 'react'
import { useTelemetry } from './useTelemetry'
import { Header }       from './components/Header'
import { GnssColumn }   from './components/GnssColumn'
import { LeftCharts, RightCharts } from './components/Charts'
import { StateColumn }  from './components/StateColumn'
import { FlightMap }    from './components/FlightMap'
import { FocusPanel, useDraggable } from './components/FocusPanel'

// â”€â”€ Drag divider â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// onDrag(deltaX) called continuously while dragging
function Divider({ onDrag }: { onDrag: (dx: number) => void }) {
  const dragging  = useRef(false)
  const lastX     = useRef(0)

  const onMouseDown = useCallback((e: React.MouseEvent) => {
    e.preventDefault()
    dragging.current = true
    lastX.current    = e.clientX

    const onMove = (ev: MouseEvent) => {
      if (!dragging.current) return
      const dx = ev.clientX - lastX.current
      lastX.current = ev.clientX
      onDrag(dx)
    }
    const onUp = () => {
      dragging.current = false
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup',   onUp)
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup',   onUp)
  }, [onDrag])

  return (
    <div
      onMouseDown={onMouseDown}
      className="shrink-0 flex items-center justify-center select-none"
      style={{
        width:  '6px',
        cursor: 'col-resize',
        background: 'transparent',
        zIndex: 10,
      }}
    >
      {/* Visual handle â€” 2 dots */}
      <div className="flex flex-col gap-[3px]">
        <div className="w-[3px] h-[3px] rounded-full" style={{ background: '#96705B' }} />
        <div className="w-[3px] h-[3px] rounded-full" style={{ background: '#96705B' }} />
        <div className="w-[3px] h-[3px] rounded-full" style={{ background: '#96705B' }} />
      </div>
    </div>
  )
}

// â”€â”€ Map card â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
function MapCard({ history, config, dim, groundStation, mode }: {
  history: any; config: any; dim: boolean; groundStation: any; mode: any
}) {
  const drag = useDraggable('map')
  return (
    <div className="flex-1 min-h-0 overflow-hidden rounded flex flex-col"
      style={{ border: '1px solid #3D2A1E', background: '#160C07' }}>
      <div className="flex items-center justify-between px-3 py-1.5 shrink-0"
        style={{ borderBottom: '1px solid #3D2A1E', background: '#1E1109' }}>
        <span className="font-sans text-[10px] font-semibold uppercase tracking-widest flex-1 text-center"
          style={{ color: '#FFEEDB' }}>
          3D Flight Map
        </span>
        <div {...drag} title="Drag to focus panel"
          className="cursor-grab active:cursor-grabbing text-xs select-none px-1 transition-colors"
          style={{ color: 'rgba(242,163,58,0.4)' }}
          onMouseEnter={e => (e.currentTarget.style.color = '#FFEEDB')}
          onMouseLeave={e => (e.currentTarget.style.color = 'rgba(242,163,58,0.4)')}>
          âŠž
        </div>
      </div>
      <div className="flex-1 min-h-0">
        <FlightMap history={history} config={config} dim={dim} fullHeight groundStation={groundStation} mode={mode} />
      </div>
    </div>
  )
}

// â”€â”€ Column min/max constraints (px) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
const COL_MIN = 120
const COL_MAX = 1200

export default function App() {
  const telemetry = useTelemetry()
  const { latest, history, flightPath, config, groundStation, mode } = telemetry
  const landed = latest?.state_name === 'LANDED'
  const mapDim = !telemetry.link_ok && !landed

  // Fixed outer columns
  const GNSS_W  = 220
  const STATE_W = 190

  // Resizable middle column widths (px)
  const [leftW,   setLeftW]   = useState(380)   // col2 â€” 3 charts
  const [rightW,  setRightW]  = useState(300)   // col3 â€” 2 charts + map
  // col4 (focus panel) takes all remaining space via flex-1 â€” no fixed width needed

  // Clamp helper
  const clamp = (v: number) => Math.max(COL_MIN, Math.min(COL_MAX, v))

  // Divider 0: between GNSS (fixed) and col2 â€” only leftW changes
  const onDivider0 = useCallback((dx: number) => {
    setLeftW(prev => clamp(prev + dx))
  }, [])

  // Divider 1: between col2 (leftW) and col3 (rightW) â€” swap space
  const onDivider1 = useCallback((dx: number) => {
    setLeftW(prev => {
      const next = clamp(prev + dx)
      const actual = next - prev
      setRightW(rw => clamp(rw - actual))
      return next
    })
  }, [])

  // Divider 2: between col3 (rightW) and col4 (focus) â€” focus takes remaining space
  const onDivider2 = useCallback((dx: number) => {
    setRightW(prev => clamp(prev + dx))
  }, [])

  return (
    <div className="h-screen flex flex-col overflow-hidden font-sans"
      style={{ background: '#0A0604', color: '#FFEEDB' }}>

      {/* Top accent line */}
      <div className="h-[2px] w-full shrink-0" style={{ background: '#FFEEDB' }} />

      <Header state={telemetry} />

      {/* Resizable flex row */}
      <div className="flex-1 flex flex-row gap-0 p-2 min-h-0 overflow-hidden">

        {/* Col 1 â€” GNSS (fixed) */}
        <div className="shrink-0 min-h-0" style={{ width: GNSS_W }}>
          <GnssColumn pkt={latest} config={config} />
        </div>

        <Divider onDrag={onDivider0} />

        {/* Col 2 â€” Left charts (resizable) */}
        <div className="flex flex-col gap-2 min-h-0 overflow-hidden" style={{ width: leftW, flexShrink: 0 }}>
          <LeftCharts history={history} />
        </div>

        <Divider onDrag={onDivider1} />

        {/* Col 3 â€” Right charts + map (resizable) */}
        <div className="flex flex-col gap-2 min-h-0 overflow-hidden" style={{ width: rightW, flexShrink: 0 }}>
          <RightCharts history={history} />
          <MapCard history={flightPath} config={config} dim={mapDim} groundStation={groundStation} mode={mode} />
        </div>

        <Divider onDrag={onDivider2} />

        {/* Col 4 â€” Focus panel (resizable) â€” expands/shrinks against col3 */}
        <div className="flex-1 min-h-0 overflow-hidden" style={{ height: '100%' }}>
          <FocusPanel history={history} flightPath={flightPath} latest={latest} config={config} mapDim={mapDim} groundStation={groundStation} mode={mode} />
        </div>

        {/* Col 5 â€” State machine (fixed, always at right edge) */}
        <div className="shrink-0 min-h-0 ml-1.5" style={{ width: STATE_W }}>
          <StateColumn
            stateName={latest?.state_name ?? 'UNKNOWN'}
            mode={telemetry.mode}
            seq={latest?.seq ?? null}
            tMs={latest?.t_ms ?? null}
          />
        </div>

      </div>
    </div>
  )
}
