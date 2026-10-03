// App.tsx — main layout
// Config flows from useTelemetry → every component. No magic numbers here.

import { useTelemetry } from './useTelemetry'
import { Header }       from './components/Header'
import { NoLinkBanner } from './components/NoLinkBanner'
import {
  AltitudeCard, VelocityCard, BatteryCard, RSSICard, SatsCard,
} from './components/StatCard'
import { AltitudeChart, VelocityChart, AccelChart } from './components/Charts'
import { SensorPanel }  from './components/SensorPanel'
import { FlightMap }    from './components/FlightMap'

export default function App() {
  const telemetry = useTelemetry()
  const { latest, history, link_ok, age_s, config } = telemetry

  const dim = !link_ok

  const alt_baro  = latest?.alt_baro   ?? 0
  const alt_gps   = latest?.alt_gps    ?? 0
  const velocity  = latest?.velocity   ?? 0
  const batt      = latest?.batt       ?? 0
  const rssi      = latest?.rssi       ?? 0
  const snr       = latest?.snr        ?? 0
  const sats      = latest?.sats       ?? 0
  const stateName = latest?.state_name ?? 'UNKNOWN'

  return (
    <div className="min-h-screen bg-surface text-white flex flex-col font-mono">

      <Header state={telemetry} />

      <main className="flex-1 p-4 flex flex-col gap-4 overflow-auto">

        <NoLinkBanner show={!link_ok} age_s={age_s} />

        {/* Stat cards */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          <AltitudeCard alt_baro={alt_baro} alt_gps={alt_gps} dim={dim} />
          <VelocityCard velocity={velocity} dim={dim} config={config} />
          <BatteryCard  batt={batt}         dim={dim} config={config} />
          <RSSICard     rssi={rssi} snr={snr} dim={dim} config={config} />
          <SatsCard     sats={sats} state_name={stateName} dim={dim} config={config} />
        </div>

        {/* Charts + sensor panel */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="lg:col-span-2 flex flex-col gap-4">
            <AltitudeChart history={history} dim={dim} />
            <VelocityChart history={history} dim={dim} />
            <AccelChart    history={history} dim={dim} />
          </div>
          <div className="lg:col-span-1">
            <SensorPanel pkt={latest} dim={dim} config={config} />
          </div>
        </div>

        {/* 3D Flight map — full width */}
        <FlightMap history={history} config={config} dim={dim} />

        <footer className="text-center text-muted text-xs py-2 border-t border-border">
          CanSat GCS · {config.lora.frequency_mhz} MHz LoRa ·{' '}
          SF{config.lora.sf} · BW {config.lora.bandwidth_khz} kHz ·{' '}
          {telemetry.connected ? 'WebSocket connected' : 'WebSocket offline'}
        </footer>

      </main>
    </div>
  )
}
