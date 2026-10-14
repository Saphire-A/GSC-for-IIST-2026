// useTelemetry.ts — WebSocket connection + config fetch + state management

import { useEffect, useRef, useState, useCallback } from 'react'
import type {
  TelemetryState,
  TelemetryPacket,
  Heartbeat,
  GsUpdate,
  ChartPoint,
  GcsConfig,
  GroundStationPosition,
  RuntimeMode,
} from './types'
import { DEFAULT_CONFIG } from './types'

const HISTORY_LEN  = 120
const FLIGHT_MAX   = 20_000          // ~83 min at 4 Hz — full path for the map
const WS_URL       = `ws://${window.location.host}/ws`
const CONFIG_URL   = `/api/config`
const RECONNECT_MS = 2000

function hasGpsFix(lat: number, lon: number): boolean {
  return Number.isFinite(lat) && Number.isFinite(lon) && !(lat === 0 && lon === 0)
}

const INITIAL_STATE: TelemetryState = {
  latest:        null,
  history:       [],
  flightPath:    [],
  link_ok:       false,
  age_s:         9999,
  packets_rx:    0,
  packets_bad:   0,
  packets_lost:  0,
  loss_pct:      0,
  connected:     false,
  config:        DEFAULT_CONFIG,
  groundStation: null,
  mode:          'simulator',
  paused:        false,
  togglePause:   () => {},   // replaced after mount
}

function isHeartbeat(msg: any): msg is Heartbeat {
  return msg?.type === 'heartbeat'
}

function isGsUpdate(msg: any): msg is GsUpdate {
  return msg?.type === 'gs_update'
}

export function useTelemetry(): TelemetryState {
  const [state, setState] = useState<TelemetryState>(INITIAL_STATE)
  const wsRef    = useRef<WebSocket | null>(null)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const gsSentRef = useRef(false)
  // Paused ref — used inside ws.onmessage closure without needing reconnect
  const pausedRef = useRef(false)

  const togglePause = useCallback(() => {
    pausedRef.current = !pausedRef.current
    setState(prev => ({ ...prev, paused: pausedRef.current }))
  }, [])

  // ── Fetch config + mode once on mount ─────────────────────
  useEffect(() => {
    fetch(CONFIG_URL)
      .then(r => r.json())
      .then((cfg: GcsConfig) => setState(prev => ({ ...prev, config: cfg })))
      .catch(() => {
        setTimeout(() => {
          fetch(CONFIG_URL)
            .then(r => r.json())
            .then((cfg: GcsConfig) => setState(prev => ({ ...prev, config: cfg })))
            .catch(() => {})
        }, 2000)
      })

    fetch('/api/mode')
      .then(r => r.json())
      .then(({ mode }: { mode: RuntimeMode }) => {
        setState(prev => ({ ...prev, mode }))

        // Browser GPS is only for the simulator launch site.
        // Hardware GS comes from LoRa #GS: sideband lines.
        if (mode !== 'simulator' || !navigator.geolocation || gsSentRef.current) return

        navigator.geolocation.getCurrentPosition(
          pos => {
            if (gsSentRef.current) return
            gsSentRef.current = true
            const lat = pos.coords.latitude
            const lon = pos.coords.longitude
            const gs: GroundStationPosition = { lat, lon, source: 'browser' }
            setState(prev => ({ ...prev, groundStation: gs }))
            fetch('/api/ground-station', {
              method:  'POST',
              headers: { 'Content-Type': 'application/json' },
              body:    JSON.stringify({ lat, lon }),
            }).catch(() => {})
          },
          () => { /* denied — user can enter GS manually on the map */ },
          { enableHighAccuracy: true, timeout: 8000, maximumAge: 30000 }
        )
      })
      .catch(() => {})
  }, [])

  // ── WebSocket connection ─────────────────────────────────────
  const connect = useCallback(() => {
    if (wsRef.current) {
      wsRef.current.onclose = null
      wsRef.current.close()
    }

    const ws = new WebSocket(WS_URL)
    wsRef.current = ws

    ws.onopen = () => setState(prev => ({ ...prev, connected: true }))

    ws.onmessage = (ev: MessageEvent) => {
      try {
        const msg = JSON.parse(ev.data as string)

        // ── Heartbeat ─────────────────────────────────────────
        if (isHeartbeat(msg)) {
          setState(prev => ({
            ...prev,
            link_ok:      msg.link_ok,
            age_s:        msg.age_s,
            packets_rx:   msg.packets_rx,
            packets_bad:  msg.packets_bad,
            packets_lost: msg.packets_lost,
            loss_pct:     msg.loss_pct,
          }))
          return
        }

        // ── GS update from LoRa ground bridge ─────────────────
        if (isGsUpdate(msg)) {
          if (msg.fix) {
            const gs: GroundStationPosition = {
              lat:    msg.lat,
              lon:    msg.lon,
              alt:    msg.alt,
              sats:   msg.sats,
              source: msg.source === 'lora' ? 'lora' : 'browser',
            }
            setState(prev => ({ ...prev, groundStation: gs }))
          }
          return
        }

        // ── Full telemetry packet ─────────────────────────────
        const pkt = msg as TelemetryPacket

        // When paused, silently discard display updates.
        // Heartbeats still pass through above so link status stays live.
        if (pausedRef.current) return
        const point: ChartPoint = {
          t:        pkt.t_ms,
          lat:      pkt.lat,
          lon:      pkt.lon,
          alt_baro: pkt.alt_baro,
          velocity: pkt.velocity,
          ax:       pkt.ax,
          ay:       pkt.ay,
          az:       pkt.az,
          rssi:     pkt.rssi,
          batt:     pkt.batt,
          state:    pkt.state,
        }

        // seq=0 means a new flight started — clear old history so
        // previous flight path doesn't bleed into the new one on the map
        const isNewFlight = pkt.seq === 0
        const gpsOk = hasGpsFix(pkt.lat, pkt.lon)

        setState(prev => {
          const nextHistory = isNewFlight
            ? [point]
            : [...prev.history, point].slice(-HISTORY_LEN)
          const prevTrack = isNewFlight ? [] : prev.flightPath
          const nextTrack = gpsOk
            ? [...prevTrack, point].slice(-FLIGHT_MAX)
            : prevTrack
          return {
            ...prev,
            latest:       pkt,
            history:      nextHistory,
            flightPath:   nextTrack,
            link_ok:      pkt.link_ok,
            age_s:        0,
            packets_rx:   pkt.packets_rx,
            packets_bad:  pkt.packets_bad,
            packets_lost: pkt.packets_lost,
            loss_pct:     pkt.loss_pct,
            connected:    true,
          }
        })
      } catch {
        // Malformed JSON — ignore
      }
    }

    ws.onerror = () => setState(prev => ({ ...prev, connected: false, link_ok: false }))

    ws.onclose = () => {
      setState(prev => ({ ...prev, connected: false, link_ok: false }))
      timerRef.current = setTimeout(connect, RECONNECT_MS)
    }
  }, [])

  useEffect(() => {
    connect()
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current)
      if (wsRef.current) {
        wsRef.current.onclose = null
        wsRef.current.close()
      }
    }
  }, [connect])

  return { ...state, togglePause }
}
