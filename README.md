# Puchong Horizon

A 3D open-world driving game built with **Three.js**, **TypeScript**, and **Vite**, recreating **Bandar Puchong Jaya, Selangor, Malaysia** using real OpenStreetMap road networks and elevation data.

![Puchong Horizon — E11 LDP Highway & IOI Mall at Sunset](./docs/screenshots/hero-ldp-sunset.png)

## Screenshots

| Showroom Garage (360° Turntable) | Plaza Tol LDP (E11) |
| :---: | :---: |
| ![Showroom Garage — Perodua Myvi GT on Turntable Pad](./docs/screenshots/garage-showroom.png) | ![Plaza Tol LDP (E11) — Multi-Lane Clear-Span Toll Plaza](./docs/screenshots/plaza-tol-ldp.png) |
| **LRT IOI Puchong Jaya (Sri Petaling Line)** | **Interactive World Map & Fast Travel** |
| ![LRT IOI Puchong Jaya — RapidKL Elevated Station](./docs/screenshots/lrt-ioi-station.png) | ![Interactive World Map — Bandar Puchong Jaya OSM Network](./docs/screenshots/world-map.png) |

## Highlights

- **Real Puchong Jaya World**: Driven by OpenStreetMap roads, flyovers, elevation grid, and spatially chunked world rendering (`650m` chunks).
- **11 Malaysian Landmarks**:
  - IOI Mall Puchong & Skybridge
  - LRT IOI Puchong Jaya & LRT Pusat Bandar Puchong (aligned to the OSM Sri Petaling viaduct with animated 6-car RapidKL train & station dwell pauses)
  - IOI Boulevard, Jalan Kenari neon shophouses (double-sided non-mirrored signs), Jalan Merak Hills, SetiaWalk Puchong
  - Lotus's Puchong, SkyPod & Binary University, Casa Square & Rio
  - **Plaza Tol LDP (E11)** clear-span multi-lane toll plaza (`RFID`, `SmartTAG`, `Touch 'n Go`)
- **Sculpted PBR Fleet & Live 360° Showroom**: 6 cars (*Perodua Myvi GT*, *Satria Neo R3*, *Horizon GT-R*, *Saga BLM Turbo*, *Touge Type-R FL5*, *Hyper Apex V10*) with clearcoat reflections, custom rims/paint/underglow, Stage 1/2 upgrades, and a dedicated **Horizon Showroom Turntable Pad**.
- **Interactive Gameplay**:
  - 10 starred events (Speed Traps, Drift Zones, and Street Races with 3 live AI rivals)
  - **Petronas & Shell Pit-Stops** (drive through for instant `100% NOS` refill, `+250 CR`, `+100 XP`)
  - Destructible roadside cones & plastic barriers (`WRECKAGE` skill combos)
  - Smarter Malaysian AI traffic (RapidKL buses, box lorries, MPVs, sedans, hatchbacks) with forward-cone player braking
- **Juice & Audio**:
  - Dynamic asphalt tire skid mark ribbons & wall-scrape friction sparks
  - Per-car Web Audio synth (4-cyl hatch / sedan / V6 coupe / V10 supercar), upshift exhaust pops, turbo blow-off flutter, impact crunch, wreckage, and pit-stop refill SFX
- **Photo Mode (`P`)**: Freeze time, orbit freely, `WASD`/`QE` camera offsets, `32°`/`50°`/`75°` FOV presets, color filters, time/weather cycling, and instant PNG export with shutter flash.

## Controls

| Key | Action |
| --- | --- |
| `WASD` / Arrows | Drive |
| `Space` | Handbrake / Drift |
| `Shift` | Nitro Boost (`NOS`) |
| `Mouse Drag` / `Wheel` | Orbit / Zoom camera (double-click to reset) |
| `V` | Toggle Mouse Free-Look (Pointer Lock) |
| `C` | Cycle camera mode |
| `P` | Photo Mode (PNG screenshot) |
| `G` | Garage Showroom & Tuning |
| `M` | Interactive World Map & Fast Travel |
| `T` / `Y` | Cycle Time of Day / Weather |
| `L` | Toggle Headlights |
| `N` | Mute / Unmute SFX |
| `R` | Reset to nearest road |
| `E` | Start nearby race |

Touch controls (steering, gas, brake, drift, NOS) are built in for mobile & tablet.

## Development

```bash
npm install
npm run dev
npm run build
```

Built for automatic deployment on **Vercel** from the `main` branch.
