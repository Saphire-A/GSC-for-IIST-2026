/**
 * FlightMap.tsx
 *
 * 3-D flight path curtain rendered on a real map with deck.gl + MapLibre GL.
 * - Base map: OpenFreeMap "Bright" style (no API key, works offline after first load)
 * - PathLayer: the actual 3-D flight path in geographic space
 * - PolygonLayer: the extruded curtain wall from the path down to the ground
 * - ScatterplotLayer: launch, apogee, current position markers
 * - Color: each segment colored by velocity (green=0 m/s → yellow → red=max)
 *
 * All data comes from the ChartPoint history array — no hardcoded coordinates.
 */

import { useEffect, useMemo, useRef, useState } from 'react'
import Map, { type MapRef } from 'react-map-gl/maplibre'
import DeckGL from '@deck.gl/react'
import { PathLayer, PolygonLayer, ScatterplotLayer, TextLayer } from '@deck.gl/layers'
import type { PickingInfo } from '@deck.gl/core'
import type { ChartPoint, GcsConfig } from '../types'

// ── Free map style — no API key required ──────────────────────
const MAP_STYLE = 'https://tiles.openfreemap.org/styles/bright'

// ── Altitude exaggeration (makes the curtain visible from map zoom) ──
const ALT_SCALE = 1.5   // multiply real metres for visual clarity

interface Props {
  history:  ChartPoint[]
  config:   GcsConfig
  dim:      boolean
}

// ── Velocity → RGBA colour (green=slow, yellow=mid, red=fast) ──
function velColor(vel: number, vMax: number): [number, number, number, number] {
  const t = Math.max(0, Math.min(1, vel / Math.max(vMax, 0.1)))
  // green  (0,200,80) → yellow (255,200,0) → red (220,30,30)
  if (t < 0.5) {
    const s = t * 2
    return [Math.round(s * 255), 200, Math.round((1 - s) * 80), 220]
  } else {
    const s = (t - 0.5) * 2
    return [220 + Math.round((1 - s) * 35), Math.round((1 - s) * 200), 30, 220]
  }
}

// ── Build deck.gl coordinate: [lon, lat, alt_metres] ──────────
function toCoord(p: ChartPoint): [number, number, number] {
  return [p.lon ?? 0, p.lat ?? 0, (p.alt_baro ?? 0) * ALT_SCALE]
}
function toGround(p: ChartPoint): [number, number, number] {
  return [p.lon ?? 0, p.lat ?? 0, 0]
}

// ── Tooltip state ─────────────────────────────────────────────
interface TooltipInfo {
  x: number
  y: number
  text: string
}

export function FlightMap({ history, config, dim }: Props) {
  const mapRef  = useRef<MapRef>(null)
  const [tooltip, setTooltip] = useState<TooltipInfo | null>(null)
  const [pitched, setPitched] = useState(false)

  const vMax = config.flight.vel_crit_ms

  // ── Auto-pan to latest position ────────────────────────────
  useEffect(() => {
    if (!history.length || !mapRef.current) return
    const last = history[history.length - 1]
    if (!last.lat || !last.lon) return
    mapRef.current.easeTo({
      center: [last.lon, last.lat],
      duration: 800,
    })
  }, [history.length])   // only when a new point arrives

  // ── Initial view: centre on first valid point ───────────────
  const initialView = useMemo(() => {
    const first = history.find(p => p.lat && p.lon)
    return {
      longitude: first?.lon ?? 77.209,
      latitude:  first?.lat ?? 28.614,
      zoom:      14,
      pitch:     pitched ? 60 : 0,
      bearing:   -20,
    }
  }, [])   // only on mount

  // ── Path layer — the 3-D line ───────────────────────────────
  const pathLayer = useMemo(() => {
    if (history.length < 2) return null
    return new PathLayer({
      id:            'flight-path',
      data:          [history],
      getPath:       (pts: ChartPoint[]) => pts.map(toCoord),
      getColor:      () => [80, 180, 255, 200],
      getWidth:      3,
      widthUnits:    'pixels',
      pickable:      false,
    })
  }, [history])

  // ── Curtain segments — one polygon per pair of consecutive points ──
  const curtainLayer = useMemo(() => {
    if (history.length < 2) return null

    // Build one quad (4 corners) per segment
    const segments = history.slice(1).map((b, i) => {
      const a = history[i]
      return {
        polygon: [
          toCoord(a),
          toCoord(b),
          toGround(b),
          toGround(a),
        ],
        velocity: b.velocity ?? 0,
      }
    })

    return new PolygonLayer({
      id:               'curtain',
      data:             segments,
      getPolygon:       (d: { polygon: [number,number,number][]; velocity: number }) => d.polygon,
      getFillColor:     (d: { velocity: number }) => velColor(d.velocity, vMax),
      getLineColor:     [0, 0, 0, 0],
      extruded:         false,
      filled:           true,
      stroked:          false,
      pickable:         true,
      onHover:          (info: PickingInfo) => {
        if (info.picked && info.object) {
          const d = info.object as { velocity: number }
          setTooltip({
            x: info.x,
            y: info.y,
            text: `${d.velocity.toFixed(2)} m/s`,
          })
        } else {
          setTooltip(null)
        }
      },
    })
  }, [history, vMax])

  // ── Marker layer — launch, apogee, current position ─────────
  const markerLayer = useMemo(() => {
    if (!history.length) return null

    const markers: { coord: [number,number,number]; label: string; color: [number,number,number,number] }[] = []

    // Launch
    const launch = history[0]
    if (launch.lat && launch.lon) {
      markers.push({ coord: toCoord(launch), label: 'Launch', color: [80, 200, 80, 255] })
    }

    // Apogee — highest point
    const apex = history.reduce((a, b) => (b.alt_baro > a.alt_baro ? b : a), history[0])
    if (apex !== launch && apex.lat && apex.lon) {
      markers.push({ coord: toCoord(apex), label: `Apogee ${apex.alt_baro.toFixed(0)}m`, color: [255, 210, 0, 255] })
    }

    // Current
    const curr = history[history.length - 1]
    if (curr !== launch && curr.lat && curr.lon) {
      markers.push({ coord: toCoord(curr), label: `Now ${curr.alt_baro.toFixed(0)}m`, color: [80, 160, 255, 255] })
    }

    return new ScatterplotLayer({
      id:           'markers',
      data:         markers,
      getPosition:  (d: typeof markers[0]) => d.coord,
      getFillColor: (d: typeof markers[0]) => d.color,
      getRadius:    6,
      radiusUnits:  'pixels',
      pickable:     false,
    })
  }, [history])

  const labelLayer = useMemo(() => {
    if (!history.length) return null

    const labels: { coord: [number,number,number]; label: string }[] = []

    const launch = history[0]
    if (launch.lat) labels.push({ coord: toCoord(launch), label: 'Launch' })

    const apex = history.reduce((a, b) => (b.alt_baro > a.alt_baro ? b : a), history[0])
    if (apex !== launch && apex.lat) {
      labels.push({ coord: [apex.lon, apex.lat, apex.alt_baro * ALT_SCALE + 5], label: `Apogee ${apex.alt_baro.toFixed(0)}m` })
    }

    const curr = history[history.length - 1]
    if (curr !== launch && curr.lat) {
      labels.push({ coord: [curr.lon, curr.lat, curr.alt_baro * ALT_SCALE + 5], label: `${curr.alt_baro.toFixed(0)}m` })
    }

    return new TextLayer({
      id:            'labels',
      data:          labels,
      getText:       (d: typeof labels[0]) => d.label,
      getPosition:   (d: typeof labels[0]) => d.coord,
      getColor:      [255, 255, 255, 220],
      getSize:       13,
      fontFamily:    'JetBrains Mono, monospace',
      getPixelOffset: [0, -12],
    })
  }, [history])

  const layers = [curtainLayer, pathLayer, markerLayer, labelLayer].filter(Boolean)

  const opacity = dim ? 'opacity-40' : 'opacity-100'

  return (
    <div className={`bg-panel border border-border rounded-lg overflow-hidden flex flex-col ${opacity} transition-opacity`}>

      {/* Title bar */}
      <div className="flex items-center justify-between px-4 py-2 border-b border-border">
        <span className="font-mono text-xs text-muted uppercase tracking-widest">
          Flight Map — 3D Path
        </span>
        <div className="flex items-center gap-3">
          {/* Velocity legend */}
          <div className="flex items-center gap-1 text-xs font-mono text-muted">
            <span>0 m/s</span>
            <div className="w-20 h-2 rounded" style={{
              background: 'linear-gradient(to right, #00c850, #ffc800, #dc1e1e)'
            }} />
            <span>{vMax} m/s</span>
          </div>
          {/* Pitch toggle */}
          <button
            onClick={() => {
              const next = !pitched
              setPitched(next)
              mapRef.current?.easeTo({ pitch: next ? 60 : 0, duration: 600 })
            }}
            className="font-mono text-xs px-2 py-0.5 rounded border border-border text-muted hover:text-white hover:border-accent transition-colors"
          >
            {pitched ? '2D' : '3D'}
          </button>
        </div>
      </div>

      {/* Map */}
      <div className="relative" style={{ height: 420 }}>
        {history.length === 0 ? (
          <div className="absolute inset-0 flex items-center justify-center text-muted font-mono text-xs">
            Waiting for GPS data…
          </div>
        ) : (
          <DeckGL
            layers={layers}
            initialViewState={initialView}
            controller={{ dragRotate: true, touchRotate: true }}
            style={{ position: 'absolute', inset: '0' }}
          >
            <Map
              ref={mapRef}
              mapStyle={MAP_STYLE}
              style={{ width: '100%', height: '100%' }}
              attributionControl={false}
            />
          </DeckGL>
        )}

        {/* Hover tooltip */}
        {tooltip && (
          <div
            className="absolute pointer-events-none bg-panel border border-border rounded px-2 py-1 font-mono text-xs text-white"
            style={{ left: tooltip.x + 12, top: tooltip.y - 24 }}
          >
            {tooltip.text}
          </div>
        )}

        {/* Point count badge */}
        {history.length > 0 && (
          <div className="absolute bottom-2 right-2 bg-panel/80 border border-border rounded px-2 py-0.5 font-mono text-xs text-muted">
            {history.length} pts
          </div>
        )}
      </div>
    </div>
  )
}
