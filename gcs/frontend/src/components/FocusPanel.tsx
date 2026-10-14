// FocusPanel.tsx â€” drag-and-drop focus slot

import { useState, useCallback } from 'react'
import type { ChartPoint, TelemetryPacket, GcsConfig, GroundStationPosition, RuntimeMode } from '../types'
import { FlightMap } from './FlightMap'
import {
  ResponsiveContainer, AreaChart, Area, LineChart, Line,
  XAxis, YAxis, CartesianGrid, Tooltip,
} from 'recharts'

export type WidgetId = 'map' | 'alt' | 'vel' | 'acc' | 'batt' | 'rssi'

export const WIDGET_LABELS: Record<WidgetId, string> = {
  map:  '3D Flight Map',
  alt:  'Altitude',
  vel:  'Velocity',
  acc:  'Acceleration',
  batt: 'Battery',
  rssi: 'RSSI',
}

// Accent color per widget â€” matches Charts.tsx
const WIDGET_COLOR: Record<WidgetId, string> = {
  map:  '#FFEEDB',
  alt:  '#FFEEDB',
  vel:  '#28A9E8',
  acc:  '#8B6BB8',
  batt: '#39C86A',
  rssi: '#28A9E8',
}

export function useDraggable(id: WidgetId) {
  return {
    draggable: true as const,
    onDragStart: (e: React.DragEvent) => {
      e.dataTransfer.setData('widgetId', id)
      e.dataTransfer.effectAllowed = 'copy'
    },
  }
}

// â”€â”€ Shared chart constants â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
const GRID  = '#1E1109'
const AXIS  = '#96705B'
const fmtT  = (t: number) => `${(t / 1000).toFixed(0)}s`

const xA = {
  dataKey: 't' as const, tickFormatter: fmtT,
  tick: { fill: AXIS, fontSize: 9, fontFamily: 'JetBrains Mono, monospace' },
  axisLine: { stroke: GRID }, tickLine: false as const,
  interval: 'preserveStartEnd' as const,
}
const yA = (unit: string, w = 44) => ({
  tick: { fill: AXIS, fontSize: 9, fontFamily: 'JetBrains Mono, monospace' },
  axisLine: { stroke: GRID }, tickLine: false as const, width: w, unit,
})

function FocusTip({ active, payload, label }: any) {
  if (!active || !payload?.length) return null
  return (
    <div className="font-mono text-xs rounded px-3 py-2"
      style={{ background: '#1E1109', border: '1px solid #3D2A1E' }}>
      <p className="mb-1 text-[10px]" style={{ color: '#96705B' }}>{fmtT(label)}</p>
      {payload.map((p: any) => (
        <div key={p.dataKey} className="flex gap-2 items-center">
          <span className="w-2 h-2 rounded-full shrink-0" style={{ background: p.color }} />
          <span style={{ color: '#C9A88E' }}>{p.name}</span>
          <span className="ml-auto pl-4" style={{ color: '#FFEEDB' }}>{Number(p.value).toFixed(2)}</span>
        </div>
      ))}
    </div>
  )
}

function gradDef(id: string, color: string) {
  return (
    <defs>
      <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%"   stopColor={color} stopOpacity={0.45} />
        <stop offset="100%" stopColor={color} stopOpacity={0.02} />
      </linearGradient>
    </defs>
  )
}

function FocusChart({ id, history }: { id: WidgetId; history: ChartPoint[] }) {
  if (id === 'alt') return (
    <ResponsiveContainer width="100%" height="100%">
      <AreaChart data={history} margin={{ top: 12, right: 8, left: 0, bottom: 0 }}>
        {gradDef('fAlt', '#FFEEDB')}
        <CartesianGrid strokeDasharray="2 4" stroke={GRID} />
        <XAxis {...xA} /><YAxis {...yA(' m')} />
        <Tooltip content={<FocusTip />} />
        <Area type="monotone" dataKey="alt_baro" name="Alt"
          stroke="#FFEEDB" strokeWidth={2} fill="url(#fAlt)" dot={false} isAnimationActive={false} />
      </AreaChart>
    </ResponsiveContainer>
  )

  if (id === 'vel') return (
    <ResponsiveContainer width="100%" height="100%">
      <AreaChart data={history} margin={{ top: 12, right: 8, left: 0, bottom: 0 }}>
        {gradDef('fVel', '#28A9E8')}
        <CartesianGrid strokeDasharray="2 4" stroke={GRID} />
        <XAxis {...xA} /><YAxis {...yA(' m/s')} />
        <Tooltip content={<FocusTip />} />
        <Area type="monotone" dataKey="velocity" name="Vel"
          stroke="#28A9E8" strokeWidth={2} fill="url(#fVel)" dot={false} isAnimationActive={false} />
      </AreaChart>
    </ResponsiveContainer>
  )

  if (id === 'acc') return (
    <ResponsiveContainer width="100%" height="100%">
      <LineChart data={history} margin={{ top: 12, right: 8, left: 0, bottom: 0 }}>
        <CartesianGrid strokeDasharray="2 4" stroke={GRID} />
        <XAxis {...xA} /><YAxis {...yA(' g')} />
        <Tooltip content={<FocusTip />} />
        <Line type="monotone" dataKey="ax" name="ax" stroke="#FFEEDB" strokeWidth={2} dot={false} isAnimationActive={false} />
        <Line type="monotone" dataKey="ay" name="ay" stroke="#C9A88E" strokeWidth={2} dot={false} isAnimationActive={false} />
        <Line type="monotone" dataKey="az" name="az" stroke="#8B6BB8" strokeWidth={2} dot={false} isAnimationActive={false} />
      </LineChart>
    </ResponsiveContainer>
  )

  if (id === 'batt') return (
    <ResponsiveContainer width="100%" height="100%">
      <AreaChart data={history} margin={{ top: 12, right: 8, left: 0, bottom: 0 }}>
        {gradDef('fBatt', '#39C86A')}
        <CartesianGrid strokeDasharray="2 4" stroke={GRID} />
        <XAxis {...xA} /><YAxis {...yA(' V', 48)} />
        <Tooltip content={<FocusTip />} />
        <Area type="monotone" dataKey="batt" name="Batt"
          stroke="#39C86A" strokeWidth={2} fill="url(#fBatt)" dot={false} isAnimationActive={false} />
      </AreaChart>
    </ResponsiveContainer>
  )

  if (id === 'rssi') return (
    <ResponsiveContainer width="100%" height="100%">
      <AreaChart data={history} margin={{ top: 12, right: 8, left: 0, bottom: 0 }}>
        {gradDef('fRSSI', '#28A9E8')}
        <CartesianGrid strokeDasharray="2 4" stroke={GRID} />
        <XAxis {...xA} /><YAxis {...yA(' dBm', 52)} />
        <Tooltip content={<FocusTip />} />
        <Area type="monotone" dataKey="rssi" name="RSSI"
          stroke="#28A9E8" strokeWidth={2} fill="url(#fRSSI)" dot={false} isAnimationActive={false} />
      </AreaChart>
    </ResponsiveContainer>
  )

  return null
}

// â”€â”€ Focus Panel â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
interface Props {
  history: ChartPoint[]
  flightPath: ChartPoint[]
  latest:  TelemetryPacket | null
  config:  GcsConfig
  mapDim:  boolean
  groundStation: GroundStationPosition | null
  mode: RuntimeMode
}

export function FocusPanel({ history, flightPath, latest, config, mapDim, groundStation, mode }: Props) {
  const [focused, setFocused]   = useState<WidgetId | null>(null)
  const [draggingOver, setOver] = useState(false)

  const onDragOver  = useCallback((e: React.DragEvent) => {
    e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; setOver(true)
  }, [])
  const onDragLeave = useCallback(() => setOver(false), [])
  const onDrop      = useCallback((e: React.DragEvent) => {
    e.preventDefault(); setOver(false)
    const id = e.dataTransfer.getData('widgetId') as WidgetId
    if (id) setFocused(id)
  }, [])

  const accentColor = focused ? WIDGET_COLOR[focused] : '#FFEEDB'

  return (
    <div
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      className="flex flex-col overflow-hidden transition-all duration-150 rounded-lg"
      style={{
        height:      '100%',
        width:       '100%',
        background:  draggingOver ? 'rgba(242,163,58,0.04)' : '#0F0906',
        border:      `1.5px ${focused ? 'solid' : 'dashed'} ${draggingOver ? '#FFEEDB' : focused ? accentColor+'80' : '#3D2A1E'}`,
        transform:   draggingOver ? 'scale(1.005)' : 'scale(1)',
      }}
    >
      {/* Title bar */}
      <div className="flex items-center justify-between px-3 py-2 shrink-0"
        style={{ borderBottom: `1px solid #3D2A1E`, background: '#160C07' }}>
        <div className="flex items-center gap-2">
          <div className="w-1 h-4 rounded-sm" style={{ background: accentColor }} />
          <span className="font-sans text-[10px] font-bold uppercase tracking-widest"
            style={{ color: accentColor }}>
            {focused ? WIDGET_LABELS[focused] : 'Focus Panel'}
          </span>
        </div>
        {focused ? (
          <button onClick={() => setFocused(null)}
            className="font-mono text-xs px-1 transition-colors"
            style={{ color: '#96705B' }}
            onMouseEnter={e => (e.currentTarget.style.color = '#D9534F')}
            onMouseLeave={e => (e.currentTarget.style.color = '#96705B')}>
            âœ•
          </button>
        ) : (
          <span className="font-mono text-[9px]" style={{ color: '#96705B' }}>
            drag a widget here
          </span>
        )}
      </div>

      {/* Content */}
      <div className="flex-1 min-h-0 relative">
        {!focused ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 pointer-events-none">
            <div className="w-16 h-16 rounded-full border-2 flex items-center justify-center transition-all"
              style={{
                borderColor: draggingOver ? '#FFEEDB' : '#3D2A1E',
                background:  draggingOver ? 'rgba(242,163,58,0.08)' : 'transparent',
                transform:   draggingOver ? 'scale(1.1)' : 'scale(1)',
              }}>
              <span className="text-2xl" style={{ color: draggingOver ? '#FFEEDB' : '#3D2A1E' }}>âŠž</span>
            </div>
            <span className="font-sans text-xs" style={{ color: draggingOver ? '#FFEEDB' : '#96705B' }}>
              {draggingOver ? 'Release to focus' : 'Drag any widget here to expand it'}
            </span>
          </div>
        ) : focused === 'map' ? (
          <FlightMap history={flightPath} config={config} dim={mapDim} fullHeight groundStation={groundStation} mode={mode} />
        ) : (
          <div className="absolute inset-0 p-3">
            <FocusChart id={focused} history={history} />
          </div>
        )}
      </div>
    </div>
  )
}
