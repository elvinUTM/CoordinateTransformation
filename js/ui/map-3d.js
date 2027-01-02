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

export function buildMap3DStyle(baseKey, { buildings = true } = {}) {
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
      },
      openmaptiles: {
        type: "vector",
        url: "https://tiles.openfreemap.org/planet",
        attribution: "© OpenStreetMap contributors · OpenFreeMap"
      }
    },
    layers: [
      { id: "basemap-layer", type: "raster", source: "basemap" },
      {
        id: "3d-buildings",
        source: "openmaptiles",
        "source-layer": "building",
        type: "fill-extrusion",
        minzoom: 13,
        filter: ["!=", ["get", "hide_3d"], true],
        layout: {
          visibility: buildings ? "visible" : "none"
        },
        paint: {
          "fill-extrusion-color": [
            "interpolate",
            ["linear"],
            ["coalesce", ["get", "render_height"], 10],
            0, "#cbd5e1",
            30, "#94a3b8",
            100, "#64748b",
            250, "#475569"
          ],
          "fill-extrusion-height": [
            "interpolate",
            ["linear"],
            ["zoom"],
            13, 0,
            14, ["coalesce", ["get", "render_height"], ["get", "height"], ["*", ["coalesce", ["get", "levels"], 2], 3.5]]
          ],
          "fill-extrusion-base": [
            "interpolate",
            ["linear"],
            ["zoom"],
            13, 0,
            14, ["coalesce", ["get", "render_min_height"], 0]
          ],
          "fill-extrusion-opacity": 0.78
        }
      }
    ],
    terrain: { source: "terrainDem", exaggeration: 1.35 }
  };
}

export function createMap3D({ containerId = "map3d", onPickGeo, onSightlinePick, onMeasurePick }) {
  let map = null;
  let pinMarker = null;
  let drawMode = false;
  let measureMode = false;
  let lastState = {
    lat: 3.139,
    lon: 101.6869,
    zoom: 13,
    base: "sat",
    buildings: true,
    stations: [],
    sightline: null,
    sunRay: null,
    features: null,
    digitized: null
  };

  function buildStyle(baseKey) {
    return buildMap3DStyle(baseKey, { buildings: lastState.buildings });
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

    const sunFeatures = lastState.sunRay
      ? [{
          type: "Feature",
          geometry: {
            type: "LineString",
            coordinates: [
              [lastState.sunRay[0].lon, lastState.sunRay[0].lat],
              [lastState.sunRay[1].lon, lastState.sunRay[1].lat]
            ]
          }
        }]
      : [];
    const sunSrc = map.getSource("sunray");
    if (sunSrc) {
      sunSrc.setData({ type: "FeatureCollection", features: sunFeatures });
    }

    const featSrc = map.getSource("extracted-features");
    if (featSrc) {
      featSrc.setData(lastState.features || { type: "FeatureCollection", features: [] });
    }

    const digSrc = map.getSource("digitized-features");
    if (digSrc) {
      digSrc.setData(lastState.digitized || { type: "FeatureCollection", features: [] });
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

    if (!map.getSource("sunray")) {
      map.addSource("sunray", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      map.addLayer({
        id: "sunray-layer",
        type: "line",
        source: "sunray",
        paint: {
          "line-color": "#f59e0b",
          "line-width": 3.5,
          "line-dasharray": [4, 2]
        }
      });
    }

    if (!map.getSource("extracted-features")) {
      map.addSource("extracted-features", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      map.addLayer({
        id: "extracted-polygons",
        type: "fill",
        source: "extracted-features",
        filter: ["==", ["geometry-type"], "Polygon"],
        paint: { "fill-color": "#0ea5e9", "fill-opacity": 0.28, "fill-outline-color": "#0284c7" }
      });
      map.addLayer({
        id: "extracted-lines",
        type: "line",
        source: "extracted-features",
        filter: ["all", ["==", ["geometry-type"], "LineString"], ["!=", ["get", "kind"], "contour"]],
        paint: { "line-color": "#475569", "line-width": 2.5 }
      });
      map.addLayer({
        id: "extracted-contours",
        type: "line",
        source: "extracted-features",
        filter: ["==", ["get", "kind"], "contour"],
        paint: {
          "line-color": ["case", ["==", ["get", "major"], true], "#b45309", "#d97706"],
          "line-width": ["case", ["==", ["get", "major"], true], 2.2, 1.1]
        }
      });
    }

    if (!map.getSource("digitized-features")) {
      map.addSource("digitized-features", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      map.addLayer({
        id: "digitized-polygons",
        type: "fill",
        source: "digitized-features",
        filter: ["==", ["geometry-type"], "Polygon"],
        paint: { "fill-color": ["coalesce", ["get", "color"], "#2563eb"], "fill-opacity": 0.3 }
      });
      map.addLayer({
        id: "digitized-lines",
        type: "line",
        source: "digitized-features",
        filter: ["any", ["==", ["geometry-type"], "LineString"], ["==", ["geometry-type"], "Polygon"]],
        paint: { "line-color": ["coalesce", ["get", "color"], "#2563eb"], "line-width": 2.8 }
      });
      map.addLayer({
        id: "digitized-points",
        type: "circle",
        source: "digitized-features",
        filter: ["==", ["geometry-type"], "Point"],
        paint: {
          "circle-radius": 6,
          "circle-color": ["coalesce", ["get", "color"], "#16a34a"],
          "circle-stroke-color": "#ffffff",
          "circle-stroke-width": 2
        }
      });
    }
    syncOverlays();
  }

  async function show({ lat, lon, zoom, base, buildings }) {
    lastState.lat = lat ?? lastState.lat;
    lastState.lon = lon ?? lastState.lon;
    lastState.zoom = Math.max(zoom ?? 12, 10);
    lastState.base = base || lastState.base;
    if (typeof buildings === "boolean") lastState.buildings = buildings;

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
        if (measureMode && onMeasurePick) {
          onMeasurePick(cLat, cLon);
        } else if (drawMode && onSightlinePick) {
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
    setSunRay(origin, target) {
      lastState.sunRay = origin && target ? [origin, target] : null;
      syncOverlays();
    },
    clearSunRay() {
      lastState.sunRay = null;
      syncOverlays();
    },
    setDrawMode(enabled) {
      drawMode = Boolean(enabled);
      if (map) map.getCanvas().style.cursor = drawMode || measureMode ? "crosshair" : "";
    },
    setMeasureMode(enabled) {
      measureMode = Boolean(enabled);
      if (pinMarker) pinMarker.setDraggable(!measureMode);
      if (map) map.getCanvas().style.cursor = drawMode || measureMode ? "crosshair" : "";
    },
    setFeatures(geojson) {
      lastState.features = geojson || null;
      syncOverlays();
    },
    clearFeatures() {
      lastState.features = null;
      syncOverlays();
    },
    setDigitized(features = [], draft = null) {
      const gjFeatures = [];
      const pushItem = (it) => {
        const pts = it?.coords || [];
        if (!pts.length) return;
        const props = { color: it.color || "#2563eb", name: it.name || "" };
        if (it.type === "Point") {
          gjFeatures.push({ type: "Feature", properties: props, geometry: { type: "Point", coordinates: [pts[0].lon, pts[0].lat] } });
        } else if (it.type === "Polygon" && pts.length >= 3) {
          const ring = pts.map((p) => [p.lon, p.lat]);
          ring.push(ring[0]);
          gjFeatures.push({ type: "Feature", properties: props, geometry: { type: "Polygon", coordinates: [ring] } });
        } else if (pts.length >= 2) {
          gjFeatures.push({ type: "Feature", properties: props, geometry: { type: "LineString", coordinates: pts.map((p) => [p.lon, p.lat]) } });
        }
      };
      features.forEach(pushItem);
      if (draft) pushItem(draft);
      lastState.digitized = { type: "FeatureCollection", features: gjFeatures };
      syncOverlays();
    },
    clearDigitized() {
      lastState.digitized = null;
      syncOverlays();
    },
    setBuildings(enabled) {
      lastState.buildings = Boolean(enabled);
      if (map && map.getLayer("3d-buildings")) {
        map.setLayoutProperty("3d-buildings", "visibility", lastState.buildings ? "visible" : "none");
      }
    }
  };
}
