// Charts.tsx — altitude + velocity time-series charts (Recharts)

import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ReferenceLine,
} from 'recharts'
import type { ChartPoint } from '../types'

interface Props {
  history: ChartPoint[]
  dim:     boolean
}

// Format t_ms as "T+12.3s"
function fmtT(t: number) {
  return `T+${(t / 1000).toFixed(1)}s`
}

const GRID   = '#2a2d3a'
const MUTED  = '#6b7280'

// ── Shared tooltip style ──────────────────────────────────────
function ChartTooltip({ active, payload, label }: any) {
  if (!active || !payload?.length) return null
  return (
    <div className="bg-panel border border-border rounded px-3 py-2 text-xs font-mono">
      <p className="text-muted mb-1">{fmtT(label)}</p>
      {payload.map((p: any) => (
        <p key={p.dataKey} style={{ color: p.color }}>
          {p.name}: <span className="text-white">{Number(p.value).toFixed(2)}</span>
        </p>
      ))}
    </div>
  )
}

// ── Altitude chart ────────────────────────────────────────────
export function AltitudeChart({ history, dim }: Props) {
  const opacity = dim ? 0.3 : 1

  return (
    <div className="bg-panel border border-border rounded-lg p-4">
      <p className="font-mono text-xs text-muted uppercase tracking-widest mb-3">
        Altitude — m
      </p>
      <ResponsiveContainer width="100%" height={180}>
        <LineChart data={history} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke={GRID} />
          <XAxis
            dataKey="t"
            tickFormatter={fmtT}
            tick={{ fill: MUTED, fontSize: 10, fontFamily: 'monospace' }}
            axisLine={{ stroke: GRID }}
            tickLine={false}
            interval="preserveStartEnd"
          />
          <YAxis
            tick={{ fill: MUTED, fontSize: 10, fontFamily: 'monospace' }}
            axisLine={{ stroke: GRID }}
            tickLine={false}
            width={42}
            unit=" m"
          />
          <Tooltip content={<ChartTooltip />} />
          <Legend
            wrapperStyle={{ fontSize: 10, fontFamily: 'monospace', color: MUTED }}
          />
          <ReferenceLine y={0} stroke={GRID} strokeDasharray="2 2" />
          <Line
            type="monotone"
            dataKey="alt_baro"
            name="Baro"
            stroke="#3b82f6"
            strokeWidth={2}
            dot={false}
            isAnimationActive={false}
            opacity={opacity}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  )
}

// ── Velocity chart ────────────────────────────────────────────
export function VelocityChart({ history, dim }: Props) {
  const opacity = dim ? 0.3 : 1

  return (
    <div className="bg-panel border border-border rounded-lg p-4">
      <p className="font-mono text-xs text-muted uppercase tracking-widest mb-3">
        Velocity — m/s
      </p>
      <ResponsiveContainer width="100%" height={180}>
        <LineChart data={history} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke={GRID} />
          <XAxis
            dataKey="t"
            tickFormatter={fmtT}
            tick={{ fill: MUTED, fontSize: 10, fontFamily: 'monospace' }}
            axisLine={{ stroke: GRID }}
            tickLine={false}
            interval="preserveStartEnd"
          />
          <YAxis
            tick={{ fill: MUTED, fontSize: 10, fontFamily: 'monospace' }}
            axisLine={{ stroke: GRID }}
            tickLine={false}
            width={42}
            unit=" m/s"
          />
          <Tooltip content={<ChartTooltip />} />
          <Legend
            wrapperStyle={{ fontSize: 10, fontFamily: 'monospace', color: MUTED }}
          />
          <Line
            type="monotone"
            dataKey="velocity"
            name="Vel"
            stroke="#22c55e"
            strokeWidth={2}
            dot={false}
            isAnimationActive={false}
            opacity={opacity}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  )
}

// ── Acceleration chart (3-axis) ───────────────────────────────
export function AccelChart({ history, dim }: Props) {
  const opacity = dim ? 0.3 : 1

  return (
    <div className="bg-panel border border-border rounded-lg p-4">
      <p className="font-mono text-xs text-muted uppercase tracking-widest mb-3">
        Acceleration — g
      </p>
      <ResponsiveContainer width="100%" height={160}>
        <LineChart data={history} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke={GRID} />
          <XAxis
            dataKey="t"
            tickFormatter={fmtT}
            tick={{ fill: MUTED, fontSize: 10, fontFamily: 'monospace' }}
            axisLine={{ stroke: GRID }}
            tickLine={false}
            interval="preserveStartEnd"
          />
          <YAxis
            tick={{ fill: MUTED, fontSize: 10, fontFamily: 'monospace' }}
            axisLine={{ stroke: GRID }}
            tickLine={false}
            width={42}
            unit=" g"
          />
          <Tooltip content={<ChartTooltip />} />
          <Legend wrapperStyle={{ fontSize: 10, fontFamily: 'monospace', color: MUTED }} />
          <ReferenceLine y={0} stroke={GRID} strokeDasharray="2 2" />
          <Line type="monotone" dataKey="ax" name="ax" stroke="#f87171" strokeWidth={1.5} dot={false} isAnimationActive={false} opacity={opacity} />
          <Line type="monotone" dataKey="ay" name="ay" stroke="#4ade80" strokeWidth={1.5} dot={false} isAnimationActive={false} opacity={opacity} />
          <Line type="monotone" dataKey="az" name="az" stroke="#60a5fa" strokeWidth={1.5} dot={false} isAnimationActive={false} opacity={opacity} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  )
}
