# MyTransform Pro — Technical & User Documentation

**MyTransform Pro** is a modular, client-side Malaysian geodetic coordinate converter, traverse & line-of-sight workbench, solar azimuth (*Cerapan Matahari*) calculator, and lightweight GIS feature extractor built for surveyors and geomatic engineers.

It runs completely in the browser with **zero backend required**, deploys cleanly as a static site (e.g., Render.com), and keeps core coordinate transformations and the **WMGEOID04** geoid model available offline.

> **Disclaimer:** Preliminary engineering tool (JUPEM PKPUP 3/2009, 3/2021 & WMGEOID04). Verify official values with JUPEM / LJT before title or statutory submission.

---

## 1. Architecture Overview

MyTransform Pro follows a strict separation between **pure, framework-free geodetic/GIS logic (`js/core/`)**, **static reference data (`js/data/`)**, and **DOM/map controllers (`js/ui/`)**.

```mermaid
flowchart LR
  subgraph Data["js/data/ (Static Reference)"]
    SYS["systems.js (22+ CRS)"]
    ST["states.js (16 States/FTs)"]
    ALM["almanak.js (2024-2028)"]
    VAL["validation-data.js"]
  end

  subgraph Core["js/core/ (Pure & Testable)"]
    ELL["ellipsoid.js (GRS80 / BW7)"]
    PRJ["projections.js (TM / Cassini / HOM)"]
    CNV["converter.js (forward/inverse)"]
    GEO["geodesy.js (Vincenty / LOS / Area / SVG)"]
    GEOID["geoid.js (WMGEOID04 SGF)"]
    SOL["solar.js (Predict / Reduce / Spread)"]
    DXF["dxf.js & table-parser.js"]
    FEAT["features.js (OSM Overpass -> GeoJSON/DXF)"]
    FMT["formatters.js"]
  end

  subgraph UI["js/ui/ (Browser & Maps)"]
    SC["single-convert.js"]
    BT["bulk-table.js"]
    TR["traverse-line.js"]
    SP["solar-panel.js"]
    LT["lot-tools.js"]
    M2D["map-view.js (OpenLayers 2D)"]
    M3D["map-3d.js (MapLibre 3D + Buildings)"]
  end

  Data --> Core
  Core --> UI
  M2D <--> M3D
```

---

## 2. Project Structure

```text
mytransform-pro/
├── index.html                  # App shell (Convert, Bulk, Traverse/LOS, Solar, Lot/Tools)
├── build.mjs                   # Runs node --test test/*.test.mjs and builds dist/
├── server.mjs                  # Local no-cache preview server (port 8765, .sgf MIME)
├── render.yaml                 # Render.com static Blueprint configuration
├── package.json                # ESM ("type": "module"), npm test / build / start
├── DOCUMENTATION.md            # This file
├── css/
│   ├── theme.css               # Design tokens & dark/light color variables
│   ├── layout.css              # Split workbench layout (sidebar + map)
│   └── components.css          # Cards, tables, undo toast, LOS chart, badges, footer
├── vendor/                     # Offline-bundled dependencies
│   ├── ol.js / ol.css          # OpenLayers 2D mapping engine
│   ├── proj4.js                # Secondary reference engine (verification tests)
│   ├── geomag.min.js           # WMM magnetic declination model
│   └── wmgeoid04.sgf           # JUPEM MalaysiaGeoid WG04 binary grid (344 × 286 float32)
├── js/
│   ├── main.js                 # App bootstrap, URL hash sync, 2D/3D map proxy
│   ├── core/
│   │   ├── ellipsoid.js        # Ellipsoids (GRS80, WGS84, Everest Mod/SS), Bursa-Wolf 7-param
│   │   ├── projections.js      # Transverse Mercator, Cassini-Soldner, Hotine Oblique Mercator
│   │   ├── converter.js        # forward(), inverse(), convertPoint(), gridInfo(), setProj4() DI
│   │   ├── formatters.js       # DD/DDM/DMS/cardinal parsing & formatting
│   │   ├── geodesy.js          # Vincenty inverse, LOS, traverse closure, polygonAreaM2, SVG, DEM DI
│   │   ├── geoid.js            # WMGEOID04 SGF binary parser & bilinear interpolation
│   │   ├── solar.js            # Cerapan Matahari ephemeris, refraction, reduceSet, evaluateSolarSets
│   │   ├── features.js         # Overpass QL query, GeoJSON parser, DXF/GeoJSON export (DI fetch)
│   │   ├── dxf.js              # DXF POINT import/export
│   │   └── table-parser.js     # CSV / TSV / XYZ / DXF tabular parsing helpers
│   ├── data/
│   │   ├── systems.js          # Registry of Malaysian CRS definitions & Bursa-Wolf parameters
│   │   ├── states.js           # 16 Malaysian states/FTs polygons, auto grid lookup, Table 5/7 origins
│   │   ├── almanak.js          # Lazy-loaded JUPEM Almanak Sudut Istiwa (2024–2028)
│   │   └── validation-data.js  # PROJ & JUPEM PKPUP 3/2009 / 3/2021 reference points
│   └── ui/
│       ├── single-convert.js   # Single point conversion, height lock (#hLock), DEM & geoid readout
│       ├── bulk-table.js       # Editable batch table, CSV/XYZ/DXF import & export, Undo delete
│       ├── traverse-line.js    # Traverse plotting, closure/area, sightline LOS & SVG profile chart
│       ├── solar-panel.js      # Traverse handoff, time slider, Sun ray, windows, SET 1 & SET 2 reduce
│       ├── lot-tools.js        # Distance/Area measure, KML overlay, OSM GIS Feature Extractor
│       ├── map-view.js         # 2D OpenLayers map (Esri Street/Satellite/Topo, states, overlays)
│       ├── map-3d.js           # Lazy MapLibre GL JS 4.7.1 (AWS Terrarium DEM + OpenFreeMap 3D Buildings)
│       ├── swipe-delete.js     # Pointer swipe-to-delete & deleteRowWithUndo() with 5 s Undo toast
│       └── validator.js        # Internal verification helper
└── test/
    ├── converter.test.mjs      # PROJ, PKPUP 3/2009, 3/2021 BW7, 100-pt 3D round-trip (< 1–2 mm)
    ├── geodesy.test.mjs        # Vincenty, LOS, closure, polygonAreaM2, SVG profile, fetch DI, geoid
    ├── solar.test.mjs          # LOT514 parity (< 2″), predict, windows, Sun obstruction, dual-set spread
    ├── features.test.mjs       # Overpass bbox/QL, GeoJSON parse, fetch DI, GeoJSON & RSO DXF export
    ├── map3d.test.mjs          # MapLibre 3D style builder & 3D Buildings toggle
    ├── parsers.test.mjs        # Tabular parser, DMS/cardinal formatters, DXF round-trip
    └── verify.mjs              # Legacy standalone verification script
```

---

## 3. Geodetic Engine & Standards

### Ellipsoids & Datum Transformations (`js/core/ellipsoid.js`)
- **GRS80** (`a = 6378137`, `1/f = 298.257222101`) — GDM2000 & GDM2000 (2009/2020)
- **WGS84** (`a = 6378137`, `1/f = 298.257223563`) — Geographic display (`WGS 84`) & UTM
- **Modified Everest 1830 (Kertau 1948)** — `MRT68` / `evrst69`
- **Modified Everest 1830 (Timbalai 1948)** — `BT68 Sabah` & `BT68 Sarawak` / `evrstSS`
- **Bursa-Wolf 7-Parameter (PKPUP 3/2021 Box 2):** `makeBursaWolf7()` implements bidirectional 3D Helmert transformation for `PMGSN94`, `EMGSN97`, `MRT68`, `BT68 Sabah`, and `BT68 Sarawak` (verified to `< 2 mm` against all 5 worked examples in PKPUP 3/2021 Section 3.5).

### Projections (`js/core/projections.js`)
- **Transverse Mercator** (`UTM 47N` – `50N`)
- **Cassini-Soldner** (all Peninsular Malaysian state grids, defaulting to **GDM2000 Table 5 `g2000`**, plus Table 7 `g2020` support and 4 legacy shift grids: `old_cas_sel`, `old_cas_nsm`, `old_cas_prks`, `old_cas_prku`)
- **Hotine Oblique Mercator** (multi-ellipsoid: `Peninsula RSO EPSG:3375`, `East Malaysia BRSO EPSG:3376`, `MRSO`, `BRSO`)

### Geoid Model (`js/core/geoid.js`)
- Parses the bundled offline `vendor/wmgeoid04.sgf` (`SOUTH GRID FILE`, 256-byte header, `344 × 286` float32, North→South row order, covering `1.0°–6.717°N, 99.617°–104.367°E`).
- Displays geoid undulation **`N`** and approximate orthometric reduced level **`RL = h - N`**.

---

## 4. Key Features

| Tab / Module | Capabilities |
|---|---|
| **Convert** | Bidirectional conversion across 22+ systems, `WGS 84` DD/DDM/DMS display, `N, E` or `E, N` order, **Height lock (`#hLock`)** so manual/GPS heights are never overwritten by DEM fetches, geoid `N` & `RL` readout, point scale factor `k` / CSF / convergence, copy-share URL hash. |
| **Bulk table** | Row-by-row editing, Excel/TSV paste, CSV/XYZ/DXF import & export, swipe or `✕` delete with 5-second **Undo toast**. |
| **Traverse / LOS** | Plot survey traverse stations, compute closed-loop **Perimeter, Area (m²/ha), `ΔE / ΔN`, Linear Misclosure (`1:N`)**, pick two stations or click the map for GRS80 Vincenty distance / 3D slope distance / true & grid bearing, run **Terrain LOS** (Open-Meteo Copernicus DEM + Earth curvature & 4/3 refraction) with an inline **SVG elevation profile chart**. |
| **Solar (*Cerapan Matahari*)** | One-click handoff from Traverse (`STN1 → RO`), live time slider (`07:00–18:30 MYT`) with amber Sun ray on 2D/3D maps, Sun vs. terrain obstruction check, best observation windows (`15°–35°`), 4-pointing schedule, and **Reduce Field Sheet** supporting **SET 1** + optional **SET 2** with **PASS ≤ 20″ / FAIL > 20″** spread badge (verified to `0.06″` on signed sheet `LOT514_2025_06_09`). |
| **Lot / Tools** | Multi-segment **Measure Distance**, **Measure Lot Area** (m², ft², acres, ha, perimeter, bearings, corner coordinates), **KML overlay** loader, **Extract GIS Features (OSM)** via Overpass API with **GeoJSON (WGS 84)** and projected **DXF (`BUILDINGS` / `ROADS` layers in RSO/Cassini/UTM)** export, and link to eBiz JUPEM Pelan Akui. |
| **2D / 3D Maps** | **2D OpenLayers** (offline-capable engine, Esri Street/Satellite/Topo basemaps, Malaysian state outlines, search, expand/hide panel). **3D Terrain MapLibre GL JS 4.7.1** (lazy-loaded, AWS Terrarium DEM exaggerated `1.35×`, **OpenFreeMap 3D Buildings** toggle from `zoom >= 13`, synced pin, traverse, sightline, Sun ray, and extracted GIS features). |

---

## 5. Testing & Testability Conventions

The codebase is structured for fast, deterministic unit testing with Node's built-in test runner (`node --test`):

1. **Zero-DOM pure core:** All math, parsers, SVG generators, Overpass query/export logic, and MapLibre style builders live in pure functions (`js/core/*.js`, `buildMap3DStyle` in `js/ui/map-3d.js`).
2. **Dependency Injection (DI) for external boundaries:**
   - `setProj4(instance)` in `js/core/converter.js` injects Proj4 for cross-engine verification without browser globals.
   - `fetchElevation(lat, lon, { fetchImpl, online })` in `js/core/geodesy.js` supports mocking network calls and offline states.
   - `fetchOsmFeatures(bounds, { fetchImpl, endpoint, buildings, roads })` in `js/core/features.js` supports mocked Overpass responses & HTTP error testing.
   - `reduceSet({ ..., almanakLookup })` in `js/core/solar.js` injects Almanak lookup without requiring lazy dynamic imports.
   - `exportFeaturesDXF(geojson, forwardFn, crsId, ctx)` accepts any projection function.

### Running Tests

```bash
npm test              # Runs node --test test/*.test.mjs (8 suites, 31 tests)
npm run test:legacy   # Runs standalone test/verify.mjs
```

Current test coverage includes:
- `test/converter.test.mjs` — 15 PROJ reference points, 5 PKPUP 3/2009 examples, PKPUP 3/2021 GDM2020 & 5 Bursa-Wolf examples, all 16 states, 100-point 3D round-trip sweep across all 22 projected systems.
- `test/geodesy.test.mjs` — Vincenty inverse & 180° back-azimuth, clear/blocked LOS, traverse closure (`1:N` & shoelace area), `polygonAreaM2`, SVG profile chart, `fetchElevation` DI, and WMGEOID04 sampling.
- `test/solar.test.mjs` — `LOT514_2025_06_09` parity (`< 2″`), 4-pointing predict & windows, Sun ray obstruction, Almanak 2024–2028 range, and `evaluateSolarSets` (`≤ 20″` pass/fail).
- `test/features.test.mjs` — Clamped bbox, Overpass QL, GeoJSON parsing/counts, `fetchOsmFeatures` DI & error handling, GeoJSON & projected RSO DXF export.
- `test/map3d.test.mjs` — MapLibre style JSON, AWS Terrarium DEM, OpenFreeMap `3d-buildings` layer visibility toggle, basemap URL switching.
- `test/parsers.test.mjs` — CSV/TSV/XYZ parsing, DXF detection & POINT round-trip, DMS & cardinal axis-order parsing.

---

## 6. Build, Local Preview & Deployment

### Local Development

```bash
npm start     # Starts server.mjs at http://localhost:8765 (Cache-Control: no-store, .sgf MIME)
npm run build # Runs all tests via node --test, then outputs static site to dist/
```

### Render.com Deployment

Deploy the full repository (or `mytransform-pro-full.zip`, which includes `render.yaml`, `build.mjs`, `js/`, `css/`, `vendor/`, `test/`, and `index.html`):

- **Build command:** `node build.mjs`
- **Publish directory:** `dist`
- Configured in `render.yaml` with `no-cache` headers for `/js/*` and `/css/*` plus SPA fallback to `index.html`.

### Cache-Busting Note
When modifying ES modules loaded by `index.html` or `js/main.js`, bump the `?v=N` query string on the updated module imports so browsers immediately fetch the latest version.

---

## 7. Data Sources & Limitations

- **Geodetic parameters:** JUPEM PKPUP 3/2009, PKPUP 3/2021, and WMGEOID04 (`vendor/wmgeoid04.sgf`).
- **Basemaps:** Esri `World_Street_Map`, `World_Imagery`, `World_Topo_Map`.
- **3D Terrain:** AWS Open Data Terrarium elevation tiles (approximate DEM; not a substitute for surveyed ground levels).
- **3D Buildings & GIS Feature Extraction:** OpenFreeMap / OpenStreetMap via Overpass API (`© OpenStreetMap contributors`, **ODbL 1.0**). Building footprints and heights are approximate and intended for **preliminary GIS context, planning, and quick obstruction checks** — never for cadastral boundary determination or statutory submission.
- **Online DEM LOS:** Open-Meteo Elevation API (Copernicus DEM, ~30 m resolution; checks terrain only, not buildings or trees).
