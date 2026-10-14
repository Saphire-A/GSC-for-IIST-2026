// Charts.tsx â€” aerospace mission-control graph cards

import {
  ResponsiveContainer, AreaChart, Area, LineChart, Line,
  XAxis, YAxis, CartesianGrid, Tooltip,
} from 'recharts'
import type { ChartPoint, TelemetryPacket } from '../types'
import { useDraggable, type WidgetId } from './FocusPanel'

interface Props { history: ChartPoint[]; latest: TelemetryPacket | null }

const fmtT = (t: number) => `${(t / 1000).toFixed(0)}s`

// Very dark graph backgrounds, brown grid lines
const GRID_COLOR = '#1E1109'
const AXIS_COLOR = '#96705B'

const xProps = {
  dataKey: 't' as const, tickFormatter: fmtT,
  tick: { fill: AXIS_COLOR, fontSize: 9, fontFamily: 'JetBrains Mono, monospace' },
  axisLine: { stroke: GRID_COLOR }, tickLine: false as const,
  interval: 'preserveStartEnd' as const,
}
const yProps = (unit: string, w = 38) => ({
  tick: { fill: AXIS_COLOR, fontSize: 9, fontFamily: 'JetBrains Mono, monospace' },
  axisLine: { stroke: GRID_COLOR }, tickLine: false as const, width: w, unit,
})

function Tip({ active, payload, label }: any) {
  if (!active || !payload?.length) return null
  return (
    <div className="font-mono text-xs rounded px-2.5 py-1.5"
      style={{ background: '#1E1109', border: '1px solid #3D2A1E' }}>
      <p className="mb-1 text-[10px]" style={{ color: '#96705B' }}>{fmtT(label)}</p>
      {payload.map((p: any) => (
        <div key={p.dataKey} className="flex gap-2 items-center">
          <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: p.color }} />
          <span style={{ color: '#C9A88E' }}>{p.name}</span>
          <span className="ml-auto pl-3" style={{ color: '#FFEEDB' }}>{Number(p.value).toFixed(2)}</span>
        </div>
      ))}
    </div>
  )
}

// â”€â”€ Graph card wrapper â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
function GraphCard({ title, widgetId, accentColor = '#FFEEDB', children }: {
  title:        string
  widgetId:     WidgetId
  accentColor?: string
  children:     React.ReactNode
}) {
  const drag = useDraggable(widgetId)
  return (
    <div className="flex flex-col flex-1 min-h-0 overflow-hidden rounded"
      style={{ border: '1px solid #3D2A1E', background: '#160C07' }}>
      <div className="flex items-center justify-between px-2 py-1.5 shrink-0"
        style={{ borderBottom: `1px solid #3D2A1E`, background: '#1E1109' }}>
        {/* Colored accent dot */}
        <div className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: accentColor }} />
        <span className="font-sans text-[10px] font-semibold uppercase tracking-widest flex-1 text-center"
          style={{ color: accentColor }}>
          {title}
        </span>
        <div {...drag} title="Drag to focus panel"
          className="cursor-grab active:cursor-grabbing text-xs select-none px-1"
          style={{ color: 'rgba(232,226,217,0.2)' }}
          onMouseEnter={e => (e.currentTarget.style.color = '#FFEEDB')}
          onMouseLeave={e => (e.currentTarget.style.color = 'rgba(232,226,217,0.2)')}>
          âŠž
        </div>
      </div>
      <div className="flex-1 min-h-0 px-1 py-1">
        {children}
      </div>
    </div>
  )
}

function Empty() {
  return (
    <div className="h-full flex items-center justify-center">
      <span className="font-mono text-[11px]" style={{ color: '#96705B' }}>waiting for dataâ€¦</span>
    </div>
  )
}

// grad helper
function grad(id: string, color: string) {
  return (
    <defs>
      <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%"   stopColor={color} stopOpacity={0.40} />
        <stop offset="100%" stopColor={color} stopOpacity={0.02} />
      </linearGradient>
    </defs>
  )
}

// â”€â”€ Altitude â€” amber â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
function AltChart({ data }: { data: ChartPoint[] }) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <AreaChart data={data} margin={{ top: 4, right: 4, left: 0, bottom: 0 }}>
        {grad('gAlt', '#FFEEDB')}
        <CartesianGrid strokeDasharray="2 4" stroke={GRID_COLOR} />
        <XAxis {...xProps} /><YAxis {...yProps(' m')} />
        <Tooltip content={<Tip />} />
        <Area type="monotone" dataKey="alt_baro" name="Alt"
          stroke="#FFEEDB" strokeWidth={1.5} fill="url(#gAlt)" dot={false} isAnimationActive={false} />
      </AreaChart>
    </ResponsiveContainer>
  )
}

// â”€â”€ Velocity â€” cyan â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
function VelChart({ data }: { data: ChartPoint[] }) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <AreaChart data={data} margin={{ top: 4, right: 4, left: 0, bottom: 0 }}>
        {grad('gVel', '#28A9E8')}
        <CartesianGrid strokeDasharray="2 4" stroke={GRID_COLOR} />
        <XAxis {...xProps} /><YAxis {...yProps(' m/s')} />
        <Tooltip content={<Tip />} />
        <Area type="monotone" dataKey="velocity" name="Vel"
          stroke="#28A9E8" strokeWidth={1.5} fill="url(#gVel)" dot={false} isAnimationActive={false} />
      </AreaChart>
    </ResponsiveContainer>
  )
}

// â”€â”€ Acceleration â€” ax amber, ay sub, az purple â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
function AccChart({ data }: { data: ChartPoint[] }) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <LineChart data={data} margin={{ top: 4, right: 4, left: 0, bottom: 0 }}>
        <CartesianGrid strokeDasharray="2 4" stroke={GRID_COLOR} />
        <XAxis {...xProps} /><YAxis {...yProps(' g')} />
        <Tooltip content={<Tip />} />
        <Line type="monotone" dataKey="ax" name="ax" stroke="#FFEEDB" strokeWidth={1.2} dot={false} isAnimationActive={false} />
        <Line type="monotone" dataKey="ay" name="ay" stroke="#C9A88E" strokeWidth={1.2} dot={false} isAnimationActive={false} />
        <Line type="monotone" dataKey="az" name="az" stroke="#8B6BB8" strokeWidth={1.2} dot={false} isAnimationActive={false} />
      </LineChart>
    </ResponsiveContainer>
  )
}

// â”€â”€ Battery â€” green â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
function BattChart({ data }: { data: ChartPoint[] }) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <AreaChart data={data} margin={{ top: 4, right: 4, left: 0, bottom: 0 }}>
        {grad('gBatt', '#39C86A')}
        <CartesianGrid strokeDasharray="2 4" stroke={GRID_COLOR} />
        <XAxis {...xProps} /><YAxis {...yProps(' V', 42)} />
        <Tooltip content={<Tip />} />
        <Area type="monotone" dataKey="batt" name="Batt"
          stroke="#39C86A" strokeWidth={1.5} fill="url(#gBatt)" dot={false} isAnimationActive={false} />
      </AreaChart>
    </ResponsiveContainer>
  )
}

// â”€â”€ RSSI â€” cyan â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
function RSSIChart({ data }: { data: ChartPoint[] }) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <AreaChart data={data} margin={{ top: 4, right: 4, left: 0, bottom: 0 }}>
        {grad('gRSSI', '#28A9E8')}
        <CartesianGrid strokeDasharray="2 4" stroke={GRID_COLOR} />
        <XAxis {...xProps} /><YAxis {...yProps(' dBm', 50)} />
        <Tooltip content={<Tip />} />
        <Area type="monotone" dataKey="rssi" name="RSSI"
          stroke="#28A9E8" strokeWidth={1.5} fill="url(#gRSSI)" dot={false} isAnimationActive={false} />
      </AreaChart>
    </ResponsiveContainer>
  )
}

// â”€â”€ Exports â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export function LeftCharts({ history }: { history: ChartPoint[] }) {
  const ok = history.length > 0
  return (
    <>
      <GraphCard title="Altitude (m)"    widgetId="alt" accentColor="#FFEEDB">
        {ok ? <AltChart data={history} /> : <Empty />}
      </GraphCard>
      <GraphCard title="Velocity (m/s)"  widgetId="vel" accentColor="#28A9E8">
        {ok ? <VelChart data={history} /> : <Empty />}
      </GraphCard>
      <GraphCard title="Acceleration (g)" widgetId="acc" accentColor="#8B6BB8">
        {ok ? <AccChart data={history} /> : <Empty />}
      </GraphCard>
    </>
  )
}

export function RightCharts({ history }: { history: ChartPoint[] }) {
  const ok = history.length > 0
  return (
    <>
      <GraphCard title="Battery (V)"  widgetId="batt" accentColor="#39C86A">
        {ok ? <BattChart data={history} /> : <Empty />}
      </GraphCard>
      <GraphCard title="RSSI (dBm)" widgetId="rssi" accentColor="#28A9E8">
        {ok ? <RSSIChart data={history} /> : <Empty />}
      </GraphCard>
    </>
  )
}

export function GraphColumns({ history }: { history: ChartPoint[]; latest: TelemetryPacket | null }) {
  return (
    <>
      <div className="flex flex-col gap-2 min-h-0"><LeftCharts history={history} /></div>
      <div className="flex flex-col gap-2 min-h-0"><RightCharts history={history} /></div>
    </>
  )
}
export const ChartPanel    = ({ history }: { history: ChartPoint[] }) => <LeftCharts history={history} />
export const AltitudeChart = ({ history }: { history: ChartPoint[] }) => <LeftCharts history={history} />
export const VelocityChart = ({ history }: { history: ChartPoint[] }) => <LeftCharts history={history} />
export const AccelChart    = ({ history }: { history: ChartPoint[] }) => <LeftCharts history={history} />
