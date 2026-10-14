/**
 * FlightMap.tsx — 3D altitude curtain on a satellite map (optimized)
 * All functionality identical to the original.
 */
import { useEffect, useMemo, useState } from 'react'
import Map from 'react-map-gl/maplibre'
import DeckGL from '@deck.gl/react'
import { LineLayer, PathLayer, PolygonLayer, ScatterplotLayer, TextLayer } from '@deck.gl/layers'
import type { PickingInfo, MapViewState } from '@deck.gl/core'
import type { ChartPoint, GcsConfig, GroundStationPosition, RuntimeMode } from '../types'

// ── Map styles ───────────────────────────────────────────────
const STYLES = {
  satellite: {
    version: 8 as const,
    sources: {
      sat: {
        type: 'raster' as const,
        tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'],
        tileSize: 256,
        attribution: 'ESRI World Imagery',
        maxzoom: 19,
      },
    },
    layers: [{ id: 'sat', type: 'raster' as const, source: 'sat' }],
  },
  dark: 'https://tiles.openfreemap.org/styles/positron',
  bright: 'https://tiles.openfreemap.org/styles/bright',
} as const

type MapStyleKey = keyof typeof STYLES
const STYLE_ORDER: MapStyleKey[] = ['satellite', 'dark', 'bright']

// ── Constants & helpers ──────────────────────────────────────
const ALT_SCALE = 4.0 // 100 m real → 400 m rendered

// First *real* lift-off: baro noise is ~1–2 m, a drone climb is tens of metres.
// Only this first rise creates a LAUNCH pin. Later altitude increases are ignored.
const LAUNCH_RISE_M = 5

const atAlt    = (p: ChartPoint) => [p.lon, p.lat, p.alt_baro * ALT_SCALE] as [number, number, number]
const atGround = (p: ChartPoint) => [p.lon, p.lat, 0] as [number, number, number]

// Ascent: light green (ground) → dark green (apogee)
const ascentDropColor = (alt: number, altMax: number): [number, number, number, number] => {
  const t = Math.min(1, Math.max(0, alt / Math.max(altMax, 1)))
  return [Math.round(144 - t * 100), Math.round(238 - t * 120), Math.round(144 - t * 100), 220]
}

// Descent: progressively darker green with each stamp
const descentDropColor = (i: number, n: number): [number, number, number, number] => {
  const t = n > 1 ? i / (n - 1) : 0
  return [Math.round(20 + t * 20), Math.round(80 + t * 40), Math.round(20 + t * 20), 230]
}

// Format t_ms (ms since boot) → "0:00.0"
const fmtTime = (t_ms: number): string => {
  const s   = t_ms / 1000
  const m   = Math.floor(s / 60)
  const sec = (s % 60).toFixed(1).padStart(4, '0')
  return `${m}:${sec}`
}

const haversine = (lat1: number, lon1: number, lat2: number, lon2: number) => {
  const R = 6_371_000, r = Math.PI / 180
  const dLat = (lat2 - lat1) * r, dLon = (lon2 - lon1) * r
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(dLon / 2) ** 2
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
}

const hasFix = (lat: number, lon: number) =>
  Number.isFinite(lat) && Number.isFinite(lon) && !(lat === 0 && lon === 0)

/**
 * Launch = the ground GPS sample *just before* the first sustained altitude rise.
 * We do not mark every climbing sample. Scan from the start of the flight once:
 * keep the lowest alt so far (the pad), and on the first +LAUNCH_RISE_M jump,
 * freeze that pad point forever.
 */
function findLaunch(track: ChartPoint[]): { pt: ChartPoint; idx: number } | null {
  if (!track.length) return null
  let minAlt = track[0].alt_baro
  let minIdx = 0
  for (let i = 0; i < track.length; i++) {
    if (track[i].alt_baro < minAlt) {
      minAlt = track[i].alt_baro
      minIdx = i
    }
    if (track[i].alt_baro - minAlt >= LAUNCH_RISE_M) {
      return { pt: track[minIdx], idx: minIdx }
    }
  }
  return null
}

// ── Types ────────────────────────────────────────────────────
interface DropLine  { src: [number,number,number]; tgt: [number,number,number]; color: [number,number,number,number] }
interface Marker    { pos: [number,number,number]; labelPos: [number,number,number]; color: [number,number,number,number]; text: string }
interface StampPt   { pos: [number,number,number]; label: string }
interface Tooltip   { x: number; y: number; text: string }
interface GS        { lat: number; lon: number; source: GroundStationPosition['source'] }

interface Props {
  history: ChartPoint[]
  config: GcsConfig
  dim: boolean
  fullHeight?: boolean
  groundStation?: GroundStationPosition | null
  mode?: RuntimeMode
}

const DEFAULT_VIEW: MapViewState = { longitude: 77.209, latitude: 28.614, zoom: 15, pitch: 55, bearing: -25 }

// ──────────────────────────────────────────────────────────────
export function FlightMap({
  history, dim, fullHeight = false, groundStation = null, mode = 'simulator',
}: Props) {
  const [viewState,   setViewState]   = useState(DEFAULT_VIEW)
  const [centred,     setCentred]     = useState(false)
  const [gsCentred,   setGsCentred]   = useState(false)
  const [is3D,        setIs3D]        = useState(true)
  const [styleKey,    setStyleKey]    = useState<MapStyleKey>('satellite')
  const [tooltip,     setTooltip]     = useState<Tooltip | null>(null)
  const [manualGs,    setManualGs]    = useState<GS | null>(null)
  const [showGsPanel, setShowGsPanel] = useState(false)
  const [gsLatInput,  setGsLatInput]  = useState('')
  const [gsLonInput,  setGsLonInput]  = useState('')

  // Live LoRa / simulator GS from the backend, unless the operator set a manual pin
  const gs: GS | null = manualGs ?? (
    groundStation ? { lat: groundStation.lat, lon: groundStation.lon, source: groundStation.source } : null
  )

  // Map geometry uses GPS-valid CanSat points only (no 0,0 placeholders)
  const track = useMemo(() => history.filter(p => hasFix(p.lat, p.lon)), [history])

  const altMax = useMemo(() => Math.max(1, ...track.map(p => p.alt_baro), 1), [track])

  const launch = useMemo(() => findLaunch(track), [track])

  const { apexIdx, apexPt } = useMemo(() => {
    if (!track.length) return { apexIdx: 0, apexPt: null as ChartPoint | null }
    let maxIdx = 0
    let lastAscent = 0
    let sawState = false
    track.forEach((p, i) => {
      if (p.alt_baro > track[maxIdx].alt_baro) maxIdx = i
      if (typeof p.state === 'number') {
        sawState = true
        if (p.state <= 2) lastAscent = i   // PAD / ASCENT / APOGEE
      }
    })
    const idx = sawState ? lastAscent : maxIdx
    return { apexIdx: idx, apexPt: track[idx] ?? null }
  }, [track])

  const lastPt = track[track.length - 1]

  const separation = useMemo(() =>
    gs && lastPt ? haversine(gs.lat, gs.lon, lastPt.lat, lastPt.lon) : null,
  [gs, lastPt])

  // Pan the map view once to LoRa GS while waiting for CanSat GPS (not a video camera)
  useEffect(() => {
    if (centred || gsCentred || !gs) return
    setViewState(v => ({ ...v, longitude: gs.lon, latitude: gs.lat }))
    setGsCentred(true)
  }, [gs, centred, gsCentred])

  // Pan the 3D map view once to the first CanSat GPS — then leave the viewpoint alone
  useEffect(() => {
    if (centred) return
    const first = track[0]
    if (!first) return
    setViewState(v => ({ ...v, longitude: first.lon, latitude: first.lat }))
    setCentred(true)
  }, [track, centred])

  // ── Curtain polygons (green ascent / blue descent) ────────
  const curtainLayers = useMemo(() => {
    const mk = (id: string, pts: ChartPoint[], fill: [number,number,number,number], text: string) =>
      pts.length < 2 ? null : new PolygonLayer<{ polygon: [number,number,number][] }>({
        id,
        data: [{ polygon: [...pts.map(atAlt), ...[...pts].reverse().map(atGround)] }],
        getPolygon: d => d.polygon,
        getFillColor: fill,
        getLineColor: [0, 0, 0, 0],
        filled: true, stroked: false, pickable: true,
        onHover: (i: PickingInfo) => setTooltip(i.picked ? { x: i.x, y: i.y, text } : null),
      })
    return [
      mk('ascent-curtain',  track.slice(0, apexIdx + 1), [60, 200, 100, 140], 'Ascent phase'),
      mk('descent-curtain', track.slice(apexIdx),        [60, 130, 230, 140], 'Descent phase'),
    ].filter(Boolean)
  }, [track, apexIdx])

  // ── Vertical drop lines ───────────────────────────────────
  const dropLineLayer = useMemo(() => {
    if (!track.length) return null
    const lines: DropLine[] = [
      ...track.slice(0, apexIdx + 1)
        .map(p => ({ src: atAlt(p), tgt: atGround(p), color: ascentDropColor(p.alt_baro, altMax) })),
      ...track.slice(apexIdx)
        .map((p, i, a) => ({ src: atAlt(p), tgt: atGround(p), color: descentDropColor(i, a.length) })),
    ]
    return new LineLayer<DropLine>({
      id: 'drop-lines', data: lines,
      getSourcePosition: d => d.src, getTargetPosition: d => d.tgt,
      getColor: d => d.color, getWidth: 2, widthUnits: 'pixels', pickable: false,
    })
  }, [track, apexIdx, altMax])

  // ── 3D path line ──────────────────────────────────────────
  const pathLayer = useMemo(() =>
    track.length < 2 ? null : new PathLayer<ChartPoint[]>({
      id: 'path', data: [track],
      getPath: pts => pts.map(atAlt),
      getColor: [255, 255, 255, 200], getWidth: 2, widthUnits: 'pixels', pickable: false,
    }), [track])

  // ── Stamps + timestamp labels ─────────────────────────────
  // Every GPS-valid packet gets a dot. Descent labels fire once per
  // whole second of CanSat t_ms so 4 Hz hardware is readable and timed correctly.
  const { stampLayer, stampLabelLayer } = useMemo(() => {
    if (!track.length) return { stampLayer: null, stampLabelLayer: null }

    const ascentPts  = track.slice(0, apexIdx + 1)
    const descentPts = track.slice(apexIdx + 1)

    const allStamps: StampPt[] = [
      ...ascentPts.map(p  => ({ pos: atAlt(p), label: '' })),
      ...descentPts.map(p => ({ pos: atAlt(p), label: fmtTime(p.t) })),
    ]

    const labelPts: StampPt[] = []
    let lastLabelSec = -1
    descentPts.forEach((p, i) => {
      const sec = Math.floor(p.t / 1000)
      const isLast = i === descentPts.length - 1
      if (sec !== lastLabelSec || isLast) {
        lastLabelSec = sec
        labelPts.push({
          pos:   [p.lon, p.lat, p.alt_baro * ALT_SCALE + 10] as [number,number,number],
          label: fmtTime(p.t),
        })
      }
    })

    const textColor: [number,number,number,number] =
      styleKey === 'bright' ? [20, 20, 20, 230] : [255, 255, 255, 210]

    return {
      stampLayer: new ScatterplotLayer<StampPt>({
        id: 'stamps', data: allStamps,
        getPosition: d => d.pos, getFillColor: [255, 140, 0, 255],
        getRadius: 4, radiusUnits: 'pixels', pickable: false,
      }),
      stampLabelLayer: labelPts.length === 0 ? null : new TextLayer<StampPt>({
        id: 'stamp-labels', data: labelPts,
        getText:        d => d.label,
        getPosition:    d => d.pos,
        getColor:       textColor,
        getSize:        11,
        fontFamily:     'JetBrains Mono, monospace',
        fontWeight:     '400',
        getPixelOffset: [8, 0],   // offset right so label doesn't overlap the dot
        billboard:      true,
        getTextAnchor:  'start' as const,
      }),
    }
  }, [track, apexIdx, styleKey])

  // ── Key markers: GS, launch, apogee (+ labels) ────────────
  const { keyMarkerLayer, labelLayer } = useMemo(() => {
    const markers: Marker[] = []
    if (launch) {
      markers.push({
        pos: atGround(launch.pt), labelPos: [launch.pt.lon, launch.pt.lat, 10],
        color: [80, 220, 80, 255], text: 'LAUNCH',
      })
    }
    if (apexPt) {
      markers.push({
        pos: atAlt(apexPt), labelPos: [apexPt.lon, apexPt.lat, apexPt.alt_baro * ALT_SCALE + 18],
        color: [255, 200, 0, 255], text: `APOGEE  ${apexPt.alt_baro.toFixed(0)} m`,
      })
    }
    if (gs) markers.push({
      pos: [gs.lon, gs.lat, 0], labelPos: [gs.lon, gs.lat, 14],
      color: [255, 60, 60, 255], text: `GS (${gs.source})`,
    })
    const textColor: [number,number,number,number] = styleKey === 'bright' ? [20, 20, 20, 240] : [255, 255, 255, 230]
    return {
      keyMarkerLayer: new ScatterplotLayer<Marker>({
        id: 'key-markers', data: markers,
        getPosition: d => d.pos, getFillColor: d => d.color,
        getRadius: 8, radiusUnits: 'pixels', pickable: false,
      }),
      labelLayer: new TextLayer<Marker>({
        id: 'labels', data: markers,
        getText: d => d.text, getPosition: d => d.labelPos, getColor: textColor,
        getSize: 13, fontFamily: 'JetBrains Mono, monospace', fontWeight: '600',
        getPixelOffset: [0, -14], billboard: true,
      }),
    }
  }, [launch, gs, apexPt, styleKey])

  const layers = [
    ...curtainLayers,
    dropLineLayer, pathLayer, stampLayer, stampLabelLayer, keyMarkerLayer, labelLayer,
  ].filter(Boolean)

  // ── Manual GS ─────────────────────────────────────────────
  function submitManualGs() {
    const lat = parseFloat(gsLatInput), lon = parseFloat(gsLonInput)
    if (isNaN(lat) || isNaN(lon)) return
    setManualGs({ lat, lon, source: 'manual' })
    if (mode !== 'hardware') {
      fetch('/api/ground-station', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lat, lon }),
      }).catch(() => {})
    }
    setShowGsPanel(false)
  }

  const btn = 'font-mono text-xs px-2 py-0.5 rounded border border-border text-muted hover:border-accent hover:text-white transition-colors'

  return (
    <div className={`bg-panel border border-border rounded-xl overflow-hidden flex flex-col transition-opacity ${dim ? 'opacity-40' : 'opacity-100'} ${fullHeight ? 'h-full' : ''}`}>

      {/* Title bar */}
      <div className="flex items-center justify-between px-4 py-2 border-b border-border">
        <div className="flex items-center gap-3">
          <span className="font-mono text-xs text-muted uppercase tracking-widest">3D Flight Path</span>
          {track.length > 0 && (
            <span className="font-mono text-xs">
              <span className="text-muted">{track.length} pts · peak </span>
              <span className="text-white">{altMax.toFixed(0)} m</span>
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          {/* Drop line legend */}
          <div className="hidden sm:flex items-center gap-2 font-mono text-xs text-muted">
            {[
              { sw: <div className="w-3 h-3 rounded-sm" style={{ background: 'linear-gradient(to top, #90ee90, #2c762c)' }} />, label: 'Ascent' },
              { sw: <div className="w-3 h-3 rounded-sm bg-blue-400 opacity-60" />,                            label: 'Descent' },
              { sw: <div className="w-2 h-2 rounded-full bg-[#ff8c00]" />,                                    label: 'Stamp' },
            ].map(({ sw, label }) => (
              <div key={label} className="flex items-center gap-1">
                {sw}<span>{label}</span>
              </div>
            ))}
          </div>

          {/* Pitch controls */}
          {[[10, '↓', 'Tilt down (increase pitch)'], [-10, '↑', 'Tilt up (decrease pitch)']].map(([d, icon, title]) => (
            <button key={d as number}
              onClick={() => setViewState(v => ({ ...v, pitch: Math.min(85, Math.max(0, (v.pitch ?? 0) + (d as number))) }))}
              title={title as string} className={btn}>
              {icon}
            </button>
          ))}

          {/* 3D / 2D */}
          <button
            onClick={() => { setIs3D(d => !d); setViewState(v => ({ ...v, pitch: is3D ? 0 : 55 })) }}
            className={`font-mono text-xs px-2 py-0.5 rounded border transition-colors ${is3D ? 'border-accent text-accent' : 'border-border text-muted'}`}
          >
            {is3D ? '3D' : '2D'}
          </button>

          {/* Tile cycle */}
          <button onClick={() => setStyleKey(k => STYLE_ORDER[(STYLE_ORDER.indexOf(k) + 1) % STYLE_ORDER.length])} className={btn}>
            {styleKey.toUpperCase()}
          </button>

          {/* GS button */}
          <button
            onClick={() => setShowGsPanel(s => !s)}
            className={`font-mono text-xs px-2 py-0.5 rounded border transition-colors ${gs ? 'border-red-500 text-red-400' : 'border-border text-muted'}`}
          >
            GS {gs ? '●' : '○'}
          </button>
        </div>
      </div>

      {/* GS panel */}
      {showGsPanel && (
        <div className="px-4 py-2 border-b border-border bg-surface/50 flex items-center gap-3 flex-wrap">
          <span className="font-mono text-xs text-muted">Manual GS coords:</span>
          {([['Latitude', gsLatInput, setGsLatInput], ['Longitude', gsLonInput, setGsLonInput]] as const).map(([ph, val, set]) => (
            <input key={ph} type="number" step="0.000001" placeholder={ph}
              value={val} onChange={e => set(e.target.value)}
              className="w-28 bg-panel border border-border rounded px-2 py-1 font-mono text-xs text-white focus:border-accent outline-none" />
          ))}
          <button onClick={submitManualGs}
            className="font-mono text-xs px-3 py-1 rounded border border-accent text-accent hover:bg-accent hover:text-white transition-colors">
            Set
          </button>
          {gs && (
            <>
              <button onClick={() => { setManualGs(null); setShowGsPanel(false) }}
                className="font-mono text-xs px-3 py-1 rounded border border-border text-muted hover:text-red-400 hover:border-red-400 transition-colors">
                Clear
              </button>
              <span className="font-mono text-xs text-muted">
                {gs.lat.toFixed(6)}, {gs.lon.toFixed(6)}
                <span className="text-accent ml-1">({gs.source})</span>
              </span>
            </>
          )}
        </div>
      )}

      {/* Info strip */}
      {(track.length > 0 || gs) && (
        <div className="px-4 py-1.5 border-b border-border bg-surface/30 flex items-center gap-6 font-mono text-xs overflow-x-auto">
          {lastPt && (
            <span className="text-muted whitespace-nowrap">
              CanSat <span className="text-white">{lastPt.lat.toFixed(5)}, {lastPt.lon.toFixed(5)}</span>
              <span className="text-accent ml-2">{lastPt.alt_baro.toFixed(1)} m</span>
            </span>
          )}
          {gs && (
            <span className="text-muted whitespace-nowrap">
              GS <span className="text-red-400">{gs.lat.toFixed(5)}, {gs.lon.toFixed(5)}</span>
            </span>
          )}
          {separation !== null && (
            <span className="text-muted whitespace-nowrap">
              Separation <span className="text-accent font-semibold">
                {separation < 1000 ? `${separation.toFixed(0)} m` : `${(separation / 1000).toFixed(2)} km`}
              </span>
            </span>
          )}
        </div>
      )}

      {/* Map */}
      <div className="relative" style={{ height: fullHeight ? '100%' : 500 }}>
        {track.length === 0 && !gs ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-muted font-mono text-xs">
            <span>{mode === 'hardware' ? 'Waiting for CanSat GPS over LoRa…' : 'Waiting for GPS data…'}</span>
            <span className="text-xs opacity-50">
              {mode === 'hardware'
                ? 'Path and GS marker come from the radio, not the laptop'
                : 'Allow location access for simulator ground station'}
            </span>
          </div>
        ) : (
          <DeckGL
            viewState={viewState}
            onViewStateChange={({ viewState: vs }) => setViewState(vs as MapViewState)}
            controller={{ dragRotate: true, touchRotate: true, keyboard: false, scrollZoom: true, dragPan: true, doubleClickZoom: true }}
            layers={layers}
            style={{ position: 'absolute', inset: '0' }}
          >
            <Map
              mapStyle={STYLES[styleKey] as string}
              style={{ width: '100%', height: '100%' }}
              attributionControl={false}
            />
          </DeckGL>
        )}

        {/* Tooltip */}
        {tooltip && (
          <div className="absolute pointer-events-none bg-panel/90 border border-border rounded px-2 py-1 font-mono text-xs text-white"
            style={{ left: tooltip.x + 14, top: tooltip.y - 28 }}>
            {tooltip.text}
          </div>
        )}

        {/* Re-centre */}
        {track.length > 0 && lastPt && (
          <button
            onClick={() => setViewState(v => ({ ...v, longitude: lastPt.lon, latitude: lastPt.lat }))}
            className="absolute bottom-2 left-2 font-mono text-xs px-2 py-0.5 rounded border border-border bg-panel/90 text-muted hover:text-white hover:border-accent transition-colors"
          >
            re-centre
          </button>
        )}

        <div className="absolute bottom-2 right-2 flex items-center gap-2">
          <div className="bg-panel/80 border border-border rounded px-2 py-0.5 font-mono text-xs text-muted pointer-events-none">
            {track.length} pts
          </div>
          <div className="group relative">
            <div className="bg-panel/80 border border-border rounded px-2 py-0.5 font-mono text-xs text-muted cursor-default select-none">?</div>
            <div className="absolute bottom-full right-0 mb-1 hidden group-hover:flex flex-col gap-1 bg-panel border border-border rounded px-3 py-2 font-mono text-xs text-muted whitespace-nowrap z-10 pointer-events-none">
              <span className="text-white text-[11px] mb-0.5">Map controls</span>
              <span><span className="text-accent">Left-drag</span> — pan</span>
              <span><span className="text-accent">Right-drag</span> — rotate (bearing)</span>
              <span><span className="text-accent">Ctrl+drag</span> — tilt (pitch)</span>
              <span><span className="text-accent">Scroll</span> — zoom</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}