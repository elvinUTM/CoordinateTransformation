// Pure GIS feature extraction & export helpers (zero DOM, dependency-injectable fetch).
// Fetches OpenStreetMap building/road footprints via Overpass API and exports to GeoJSON or
// projected AutoCAD DXF (GDM2000 RSO / State Cassini / UTM) using converter.forward().

const DEFAULT_OVERPASS_URL = "https://overpass-api.de/api/interpreter";

/**
 * Compute a safe lat/lon bounding box around [lat, lon] with half-width radiusM (clamped 50–800 m).
 */
export function boundsAroundPoint(lat, lon, radiusM = 200) {
  const r = Math.min(Math.max(Number(radiusM) || 200, 50), 800);
  const dLat = r / 111320;
  const cosLat = Math.max(Math.cos((lat * Math.PI) / 180), 0.1);
  const dLon = r / (111320 * cosLat);
  return {
    south: Number((lat - dLat).toFixed(7)),
    west: Number((lon - dLon).toFixed(7)),
    north: Number((lat + dLat).toFixed(7)),
    east: Number((lon + dLon).toFixed(7))
  };
}

/**
 * Build an Overpass QL query for buildings and/or roads within bounds.
 */
export function buildOverpassQuery(bounds, { buildings = true, roads = false } = {}) {
  const bbox = `${bounds.south},${bounds.west},${bounds.north},${bounds.east}`;
  const clauses = [];
  if (buildings) clauses.push(`way["building"](${bbox});`);
  if (roads) clauses.push(`way["highway"](${bbox});`);
  if (!clauses.length) throw new Error("Select at least one feature type (Buildings or Roads).");
  return `[out:json][timeout:25];(${clauses.join("")});out geom;`;
}

/**
 * Convert Overpass JSON response into an RFC 7946 GeoJSON FeatureCollection.
 */
export function parseOverpassToGeoJSON(data) {
  const elements = Array.isArray(data?.elements) ? data.elements : [];
  const features = [];

  for (const el of elements) {
    if (el.type !== "way" || !Array.isArray(el.geometry) || el.geometry.length < 2) continue;
    const tags = el.tags || {};
    const coords = el.geometry.map((p) => [p.lon, p.lat]);
    const isBuilding = Boolean(tags.building);
    const isClosed =
      coords.length >= 4 &&
      coords[0][0] === coords[coords.length - 1][0] &&
      coords[0][1] === coords[coords.length - 1][1];

    if (isBuilding && isClosed) {
      features.push({
        type: "Feature",
        properties: {
          osm_id: el.id,
          kind: "building",
          building: tags.building,
          name: tags.name || "",
          levels: tags["building:levels"] || "",
          height: tags.height || ""
        },
        geometry: { type: "Polygon", coordinates: [coords] }
      });
    } else if (tags.highway) {
      features.push({
        type: "Feature",
        properties: {
          osm_id: el.id,
          kind: "road",
          highway: tags.highway,
          name: tags.name || ""
        },
        geometry: { type: "LineString", coordinates: coords }
      });
    }
  }

  return { type: "FeatureCollection", features };
}

/**
 * Fetch OSM building/road footprints from Overpass API with optional DI fetchImpl.
 */
export async function fetchOsmFeatures(bounds, opts = {}) {
  const {
    buildings = true,
    roads = false,
    endpoint = DEFAULT_OVERPASS_URL,
    fetchImpl = globalThis.fetch
  } = opts;
  if (typeof fetchImpl !== "function") {
    throw new Error("Fetch API is unavailable in this environment.");
  }
  const query = buildOverpassQuery(bounds, { buildings, roads });
  const resp = await fetchImpl(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" },
    body: `data=${encodeURIComponent(query)}`
  });
  if (!resp.ok) {
    throw new Error(`Overpass API returned HTTP ${resp.status}. Try again in a moment.`);
  }
  const json = await resp.json();
  return parseOverpassToGeoJSON(json);
}

/**
 * Count buildings and roads in a GeoJSON FeatureCollection.
 */
export function summarizeFeatures(geojson) {
  let buildings = 0;
  let roads = 0;
  for (const f of geojson?.features || []) {
    if (f?.properties?.kind === "building") buildings++;
    else if (f?.properties?.kind === "road") roads++;
  }
  return { buildings, roads, total: buildings + roads };
}

/**
 * Export GeoJSON (WGS 84) with optional CRS metadata note.
 */
export function exportFeaturesGeoJSON(geojson, meta = {}) {
  const out = {
    type: "FeatureCollection",
    properties: {
      source: "OpenStreetMap (Overpass API) — ODbL 1.0",
      note: "Preliminary GIS context only; verify critical boundaries in the field.",
      ...meta
    },
    features: geojson?.features || []
  };
  return JSON.stringify(out, null, 2);
}

/**
 * Reproject GeoJSON buildings/roads via forwardFn(crsId, lat, lon, h, ctx) -> { v: [E, N] }
 * and serialize as AutoCAD DXF R12-compatible LWPOLYLINE entities on BUILDINGS / ROADS layers.
 */
export function exportFeaturesDXF(geojson, forwardFn, crsId, ctx = {}) {
  const lines = [
    "0", "SECTION", "2", "HEADER",
    "9", "$INSUNITS", "70", "6",
    "0", "ENDSEC",
    "0", "SECTION", "2", "TABLES",
    "0", "TABLE", "2", "LAYER", "70", "2",
    "0", "LAYER", "2", "BUILDINGS", "70", "0", "62", "5", "6", "CONTINUOUS",
    "0", "LAYER", "2", "ROADS", "70", "0", "62", "8", "6", "CONTINUOUS",
    "0", "ENDTAB",
    "0", "ENDSEC",
    "0", "SECTION", "2", "ENTITIES"
  ];

  for (const f of geojson?.features || []) {
    const geom = f?.geometry;
    if (!geom) continue;
    const isPoly = geom.type === "Polygon";
    const ring = isPoly ? geom.coordinates?.[0] : geom.type === "LineString" ? geom.coordinates : null;
    if (!Array.isArray(ring) || ring.length < 2) continue;

    // For closed polygon rings in DXF LWPOLYLINE, drop duplicate closing vertex and set flag 1
    const verts = isPoly && ring.length > 2 &&
      ring[0][0] === ring[ring.length - 1][0] &&
      ring[0][1] === ring[ring.length - 1][1]
      ? ring.slice(0, -1)
      : ring;

    const proj = [];
    for (const [lon, lat] of verts) {
      const res = forwardFn(crsId, lat, lon, 0, ctx);
      if (res?.v && Number.isFinite(res.v[0]) && Number.isFinite(res.v[1])) {
        proj.push(res.v);
      }
    }
    if (proj.length < 2) continue;

    const layer = f?.properties?.kind === "building" ? "BUILDINGS" : "ROADS";
    lines.push("0", "LWPOLYLINE", "8", layer, "90", String(proj.length), "70", isPoly ? "1" : "0");
    for (const [e, n] of proj) {
      lines.push("10", e.toFixed(3), "20", n.toFixed(3));
    }
  }

  lines.push("0", "ENDSEC", "0", "EOF");
  return lines.join("\n") + "\n";
}
