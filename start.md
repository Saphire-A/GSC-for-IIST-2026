# CanSat GCS — Quick Start

## First-time setup

### 1. Python dependencies
```
cd gcs
pip install -r requirements.txt
```

### 2. Node.js
Download and install from https://nodejs.org (LTS, v22+).

### 3. Frontend dependencies + build
```
cd gcs/frontend
npm install
npm run build
```

---

## Running the GCS

### Option A — Simulator (no hardware needed)
Open **one** terminal:
```
cd gcs
python server.py
```
Then open http://localhost:8000 in your browser.

### Option B — Simulator with fault injection
```
cd gcs
python server.py --sim-drop 0.15 --sim-corrupt 0.05 --sim-pause 5
```

### Option C — Real hardware
```
cd gcs
python server.py --port COM3
```
Replace COM3 with your actual port (check Device Manager).

### Option D — Replay a saved log
```
cd gcs
python server.py --replay logs/raw_20260103T120000Z.log
```

---

## Development mode (live reload)

Run backend and frontend separately:

Terminal 1:
```
cd gcs
python server.py
```

Terminal 2:
```
cd gcs/frontend
npm run dev
```
Open http://localhost:5173 — Vite proxies /ws to the Python backend.

---

## File map

```
gcs/
├── server.py          ← FastAPI backend, WebSocket broadcaster
├── decoder.py         ← packet decoder + CRC + unit tests
├── reader.py          ← serial reader thread, raw logger
├── simulate.py        ← flight simulator + fault injection
├── dashboard.py       ← Rich terminal dashboard (optional)
├── kml_writer.py      ← live + post-flight KML for Google Earth
├── gcs.py             ← terminal-only entry point
├── requirements.txt
└── frontend/
    ├── src/
    │   ├── types.ts         ← TypeScript types matching server JSON
    │   ├── useTelemetry.ts  ← WebSocket hook + state management
    │   ├── App.tsx          ← main layout
    │   └── components/
    │       ├── Header.tsx
    │       ├── StatCard.tsx
    │       ├── Charts.tsx
    │       ├── SensorPanel.tsx
    │       └── NoLinkBanner.tsx
    ├── package.json
    ├── vite.config.ts
    ├── tailwind.config.js
    └── tsconfig.json
```
