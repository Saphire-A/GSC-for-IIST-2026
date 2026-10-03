// useTelemetry.ts — WebSocket connection + config fetch + state management

import { useEffect, useRef, useState, useCallback } from 'react'
import type {
  TelemetryState,
  TelemetryPacket,
  Heartbeat,
  ServerMessage,
  ChartPoint,
  GcsConfig,
} from './types'
import { DEFAULT_CONFIG } from './types'

const HISTORY_LEN  = 120            // ~30 s at 4 Hz
const WS_URL       = `ws://${window.location.host}/ws`
const CONFIG_URL   = `/api/config`
const RECONNECT_MS = 2000

const INITIAL_STATE: TelemetryState = {
  latest:       null,
  history:      [],
  link_ok:      false,
  age_s:        9999,
  packets_rx:   0,
  packets_bad:  0,
  packets_lost: 0,
  loss_pct:     0,
  connected:    false,
  config:       DEFAULT_CONFIG,
}

function isHeartbeat(msg: ServerMessage): msg is Heartbeat {
  return (msg as Heartbeat).type === 'heartbeat'
}

export function useTelemetry(): TelemetryState {
  const [state, setState] = useState<TelemetryState>(INITIAL_STATE)
  const wsRef    = useRef<WebSocket | null>(null)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  // ── Fetch config once on mount ──────────────────────────────
  useEffect(() => {
    fetch(CONFIG_URL)
      .then(r => r.json())
      .then((cfg: GcsConfig) => {
        setState(prev => ({ ...prev, config: cfg }))
      })
      .catch(() => {
        // Server not ready yet — keep DEFAULT_CONFIG, retry in 2 s
        setTimeout(() => {
          fetch(CONFIG_URL)
            .then(r => r.json())
            .then((cfg: GcsConfig) =>
              setState(prev => ({ ...prev, config: cfg }))
            )
            .catch(() => { /* will use DEFAULT_CONFIG */ })
        }, 2000)
      })
  }, [])

  // ── WebSocket connection ─────────────────────────────────────
  const connect = useCallback(() => {
    if (wsRef.current) {
      wsRef.current.onclose = null
      wsRef.current.close()
    }

    const ws = new WebSocket(WS_URL)
    wsRef.current = ws

    ws.onopen = () => {
      setState(prev => ({ ...prev, connected: true }))
    }

    ws.onmessage = (ev: MessageEvent) => {
      try {
        const msg: ServerMessage = JSON.parse(ev.data as string)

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

        const pkt = msg as TelemetryPacket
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
        }

        setState(prev => ({
          ...prev,
          latest:       pkt,
          history:      [...prev.history, point].slice(-HISTORY_LEN),
          link_ok:      pkt.link_ok,
          age_s:        0,
          packets_rx:   pkt.packets_rx,
          packets_bad:  pkt.packets_bad,
          packets_lost: pkt.packets_lost,
          loss_pct:     pkt.loss_pct,
          connected:    true,
        }))
      } catch {
        // Malformed JSON — ignore
      }
    }

    ws.onerror = () => {
      setState(prev => ({ ...prev, connected: false, link_ok: false }))
    }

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

  return state
}
