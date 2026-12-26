// Lazy-loaded 3D Terrain viewer powered by MapLibre GL JS + AWS Terrarium DEM tiles (no API key).
// Syncs center, zoom, basemap, pin, traverse stations, and sightline with the 2D OpenLayers map.

const ML_VER = "4.7.1";
const ML_CSS = `https://unpkg.com/maplibre-gl@${ML_VER}/dist/maplibre-gl.css`;
const ML_JS = `https://unpkg.com/maplibre-gl@${ML_VER}/dist/maplibre-gl.js`;

const TILE_URLS = {
  osm: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}",
  sat: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
  ter: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}"
};

let loadPromise = null;

function ensureMapLibre() {
  if (globalThis.maplibregl) return Promise.resolve(globalThis.maplibregl);
  if (loadPromise) return loadPromise;

  loadPromise = new Promise((resolve, reject) => {
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = ML_CSS;
    document.head.appendChild(link);

    const script = document.createElement("script");
    script.src = ML_JS;
    script.onload = () => resolve(globalThis.maplibregl);
    script.onerror = () => reject(new Error("Failed to load 3D engine (check internet connection)."));
    document.head.appendChild(script);
  });
  return loadPromise;
}

export function createMap3D({ containerId = "map3d", onPickGeo, onSightlinePick }) {
  let map = null;
  let pinMarker = null;
  let drawMode = false;
  let lastState = {
    lat: 3.139,
    lon: 101.6869,
    zoom: 13,
    base: "sat",
    stations: [],
    sightline: null
  };

  function buildStyle(baseKey) {
    const url = TILE_URLS[baseKey] || TILE_URLS.sat;
    return {
      version: 8,
      sources: {
        basemap: {
          type: "raster",
          tiles: [url],
          tileSize: 256,
          maxzoom: 19
        },
        terrainDem: {
          type: "raster-dem",
          tiles: ["https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"],
          tileSize: 256,
          encoding: "terrarium",
          maxzoom: 15
        }
      },
      layers: [
        { id: "basemap-layer", type: "raster", source: "basemap" }
      ],
      terrain: { source: "terrainDem", exaggeration: 1.35 }
    };
  }

  function syncOverlays() {
    if (!map || !map.isStyleLoaded()) return;

    if (pinMarker) {
      pinMarker.setLngLat([lastState.lon, lastState.lat]);
    }

    // Traverse line & points
    const travLine = lastState.stations.length >= 2
      ? [{
          type: "Feature",
          geometry: {
            type: "LineString",
            coordinates: lastState.stations.map((s) => [s.lon, s.lat])
          }
        }]
      : [];
    const travPts = lastState.stations.map((s, i) => ({
      type: "Feature",
      properties: { label: s.id || `STN${i + 1}` },
      geometry: { type: "Point", coordinates: [s.lon, s.lat] }
    }));

    const travSrc = map.getSource("traverse");
    if (travSrc) {
      travSrc.setData({ type: "FeatureCollection", features: [...travLine, ...travPts] });
    }

    // Sightline
    const losFeatures = lastState.sightline
      ? [{
          type: "Feature",
          geometry: {
            type: "LineString",
            coordinates: [
              [lastState.sightline[0].lon, lastState.sightline[0].lat],
              [lastState.sightline[1].lon, lastState.sightline[1].lat]
            ]
          }
        }]
      : [];
    const losSrc = map.getSource("sightline");
    if (losSrc) {
      losSrc.setData({ type: "FeatureCollection", features: losFeatures });
    }
  }

  function addOverlayLayers() {
    if (!map.getSource("traverse")) {
      map.addSource("traverse", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      map.addLayer({
        id: "traverse-line",
        type: "line",
        source: "traverse",
        filter: ["==", ["geometry-type"], "LineString"],
        paint: { "line-color": "#0b5c4a", "line-width": 3 }
      });
      map.addLayer({
        id: "traverse-pts",
        type: "circle",
        source: "traverse",
        filter: ["==", ["geometry-type"], "Point"],
        paint: {
          "circle-radius": 6,
          "circle-color": "#0b5c4a",
          "circle-stroke-color": "#ffffff",
          "circle-stroke-width": 2
        }
      });
    }

    if (!map.getSource("sightline")) {
      map.addSource("sightline", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      map.addLayer({
        id: "sightline-layer",
        type: "line",
        source: "sightline",
        paint: {
          "line-color": "#dc2626",
          "line-width": 3.5,
          "line-dasharray": [3, 2]
        }
      });
    }
    syncOverlays();
  }

  async function show({ lat, lon, zoom, base }) {
    lastState.lat = lat ?? lastState.lat;
    lastState.lon = lon ?? lastState.lon;
    lastState.zoom = Math.max(zoom ?? 12, 10);
    lastState.base = base || lastState.base;

    const ml = await ensureMapLibre();
    const container = document.getElementById(containerId);
    if (!container) return;

    if (!map) {
      map = new ml.Map({
        container,
        style: buildStyle(lastState.base),
        center: [lastState.lon, lastState.lat],
        zoom: lastState.zoom,
        pitch: 60,
        bearing: -15,
        maxPitch: 85,
        antialias: true
      });
      map.addControl(new ml.NavigationControl({ visualizePitch: true }), "top-left");

      pinMarker = new ml.Marker({ color: "#c2410c", draggable: true })
        .setLngLat([lastState.lon, lastState.lat])
        .addTo(map);

      pinMarker.on("dragend", () => {
        const ll = pinMarker.getLngLat();
        lastState.lat = ll.lat;
        lastState.lon = ll.lng;
        onPickGeo?.(ll.lat, ll.lng, false);
      });

      map.on("click", (e) => {
        const { lat: cLat, lng: cLon } = e.lngLat;
        if (drawMode && onSightlinePick) {
          onSightlinePick(cLat, cLon);
        } else {
          lastState.lat = cLat;
          lastState.lon = cLon;
          pinMarker.setLngLat([cLon, cLat]);
          onPickGeo?.(cLat, cLon, false);
        }
      });

      map.on("style.load", addOverlayLayers);
    } else {
      map.resize();
      map.jumpTo({ center: [lastState.lon, lastState.lat], zoom: lastState.zoom, pitch: 60 });
      syncOverlays();
    }
  }

  return {
    show,
    resize() {
      map?.resize();
    },
    setBase(b) {
      lastState.base = b;
      if (map) {
        map.setStyle(buildStyle(b));
      }
    },
    pin(g) {
      lastState.lat = g[0];
      lastState.lon = g[1];
      if (pinMarker) pinMarker.setLngLat([g[1], g[0]]);
    },
    fit(g) {
      lastState.lat = g[0];
      lastState.lon = g[1];
      if (map) map.flyTo({ center: [g[1], g[0]], zoom: Math.max(map.getZoom(), 14), duration: 400 });
    },
    setTraverse(stations) {
      lastState.stations = stations || [];
      syncOverlays();
    },
    clearTraverse() {
      lastState.stations = [];
      syncOverlays();
    },
    setSightline(p1, p2) {
      lastState.sightline = p1 && p2 ? [p1, p2] : null;
      syncOverlays();
    },
    clearSightline() {
      lastState.sightline = null;
      syncOverlays();
    },
    setDrawMode(enabled) {
      drawMode = Boolean(enabled);
      if (map) map.getCanvas().style.cursor = drawMode ? "crosshair" : "";
    }
  };
}
