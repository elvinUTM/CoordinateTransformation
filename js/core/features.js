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
 * Build an Overpass QL query for buildings, roads, waterways, railways, and power lines within bounds.
 */
export function buildOverpassQuery(bounds, { buildings = true, roads = false, waterways = false, railways = false, power = false } = {}) {
  const bbox = `${bounds.south},${bounds.west},${bounds.north},${bounds.east}`;
  const clauses = [];
  if (buildings) clauses.push(`way["building"](${bbox});`);
  if (roads) clauses.push(`way["highway"](${bbox});`);
  if (waterways) {
    clauses.push(`way["waterway"](${bbox});`);
    clauses.push(`way["natural"="water"](${bbox});`);
  }
  if (railways) clauses.push(`way["railway"](${bbox});`);
  if (power) clauses.push(`way["power"~"line|minor_line"](${bbox});`);
  if (!clauses.length) throw new Error("Select at least one feature type.");
  return `[out:json][timeout:30];(${clauses.join("")});out geom;`;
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
    const isClosed =
      coords.length >= 4 &&
      coords[0][0] === coords[coords.length - 1][0] &&
      coords[0][1] === coords[coords.length - 1][1];

    if (tags.building && isClosed) {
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
    } else if (tags.natural === "water" && isClosed) {
      features.push({
        type: "Feature",
        properties: { osm_id: el.id, kind: "water", name: tags.name || "" },
        geometry: { type: "Polygon", coordinates: [coords] }
      });
    } else if (tags.waterway) {
      features.push({
        type: "Feature",
        properties: { osm_id: el.id, kind: "waterway", waterway: tags.waterway, name: tags.name || "" },
        geometry: { type: "LineString", coordinates: coords }
      });
    } else if (tags.railway) {
      features.push({
        type: "Feature",
        properties: { osm_id: el.id, kind: "railway", railway: tags.railway, name: tags.name || "" },
        geometry: { type: "LineString", coordinates: coords }
      });
    } else if (tags.power) {
      features.push({
        type: "Feature",
        properties: { osm_id: el.id, kind: "power", power: tags.power, voltage: tags.voltage || "" },
        geometry: { type: "LineString", coordinates: coords }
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
 * Fetch OSM footprints from Overpass API with timeout, error categorization, and optional DI fetchImpl.
 */
export async function fetchOsmFeatures(bounds, opts = {}) {
  const {
    buildings = true,
    roads = false,
    waterways = false,
    railways = false,
    power = false,
    timeoutMs = 25000,
    endpoint = DEFAULT_OVERPASS_URL,
    fetchImpl = globalThis.fetch
  } = opts;
  if (typeof fetchImpl !== "function") {
    throw new Error("Fetch API is unavailable in this environment.");
  }
  const query = buildOverpassQuery(bounds, { buildings, roads, waterways, railways, power });
  const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
  let timer = null;
  if (controller && timeoutMs > 0) {
    timer = setTimeout(() => controller.abort(), timeoutMs);
  }
  try {
    const resp = await fetchImpl(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
        Accept: "application/json"
      },
      body: `data=${encodeURIComponent(query)}`,
      ...(controller ? { signal: controller.signal } : {})
    });
    if (!resp.ok) {
      const err = new Error(`Overpass API returned HTTP ${resp.status}. Please retry in a moment.`);
      err.category = "http";
      throw err;
    }
    const json = await resp.json();
    return parseOverpassToGeoJSON(json);
  } catch (err) {
    if (err?.name === "AbortError") {
      const e = new Error(`Request timed out after ${Math.round(timeoutMs / 1000)}s (Overpass server busy). Click Retry.`);
      e.category = "timeout";
      throw e;
    }
    if (err?.category) throw err;
    const e = new Error(`Network error (${err?.message || "offline"}). Check connection and click Retry.`);
    e.category = "network";
    throw e;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Count buildings, roads, waterways, railways, powerlines, and contours in a GeoJSON FeatureCollection.
 */
export function summarizeFeatures(geojson) {
  let buildings = 0;
  let roads = 0;
  let contours = 0;
  let waterways = 0;
  let railways = 0;
  let power = 0;
  for (const f of geojson?.features || []) {
    const k = f?.properties?.kind;
    if (k === "building") buildings++;
    else if (k === "road") roads++;
    else if (k === "contour") contours++;
    else if (k === "waterway" || k === "water") waterways++;
    else if (k === "railway") railways++;
    else if (k === "power") power++;
  }
  return {
    buildings,
    roads,
    contours,
    waterways,
    railways,
    power,
    total: buildings + roads + contours + waterways + railways + power
  };
}

/**
 * Export GeoJSON (WGS 84) with optional CRS metadata note.
 */
export function exportFeaturesGeoJSON(geojson, meta = {}) {
  const out = {
    type: "FeatureCollection",
    properties: {
      source: "OpenStreetMap (Overpass API) & Copernicus DEM (Open-Meteo)",
      note: "Preliminary GIS/terrain context only; verify critical boundaries and levels in the field.",
      ...meta
    },
    features: geojson?.features || []
  };
  return JSON.stringify(out, null, 2);
}

/**
 * Reproject GeoJSON buildings, roads, contours, and optional 3D terrain mesh triangles
 * via forwardFn(crsId, lat, lon, h, ctx) -> { v: [E, N] } and serialize as strict AutoCAD R12 DXF
 * (AC1009: POLYLINE+VERTEX+SEQEND, TEXT contour labels, and 3DFACE terrain surface).
 * Avoids R2000-only LWPOLYLINE / group code 90 so every AutoCAD / Civil 3D / BricsCAD opens cleanly.
 */
export function exportFeaturesDXF(geojson, forwardFn, crsId, ctx = {}, opts = {}) {
  const terrainTriangles = Array.isArray(opts.terrainTriangles) ? opts.terrainTriangles : [];
  const labelHeight = Number(opts.labelHeight) || 2.5;

  const lines = [
    "0", "SECTION", "2", "HEADER",
    "9", "$ACADVER", "1", "AC1009",
    "9", "$MEASUREMENT", "70", "1",
    "0", "ENDSEC",
    "0", "SECTION", "2", "TABLES",
    "0", "TABLE", "2", "LTYPE", "70", "1",
    "0", "LTYPE", "2", "CONTINUOUS", "70", "0", "3", "Solid line", "72", "65", "73", "0", "40", "0.0",
    "0", "ENDTAB",
    "0", "TABLE", "2", "LAYER", "70", "10",
    "0", "LAYER", "2", "BUILDINGS", "70", "0", "62", "5", "6", "CONTINUOUS",
    "0", "LAYER", "2", "ROADS", "70", "0", "62", "8", "6", "CONTINUOUS",
    "0", "LAYER", "2", "TRACKS_SAND", "70", "0", "62", "2", "6", "CONTINUOUS",
    "0", "LAYER", "2", "WATERWAY", "70", "0", "62", "4", "6", "CONTINUOUS",
    "0", "LAYER", "2", "RAILWAY", "70", "0", "62", "1", "6", "CONTINUOUS",
    "0", "LAYER", "2", "POWERLINE", "70", "0", "62", "6", "6", "CONTINUOUS",
    "0", "LAYER", "2", "CONTOUR_MINOR", "70", "0", "62", "34", "6", "CONTINUOUS",
    "0", "LAYER", "2", "CONTOUR_MAJOR", "70", "0", "62", "30", "6", "CONTINUOUS",
    "0", "LAYER", "2", "CONTOUR_LABEL", "70", "0", "62", "30", "6", "CONTINUOUS",
    "0", "LAYER", "2", "TERRAIN", "70", "0", "62", "9", "6", "CONTINUOUS",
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

    // For closed polygon rings in DXF POLYLINE, drop duplicate closing vertex and set flag 70=1
    const verts = isPoly && ring.length > 2 &&
      ring[0][0] === ring[ring.length - 1][0] &&
      ring[0][1] === ring[ring.length - 1][1]
      ? ring.slice(0, -1)
      : ring;

    const elev = Number.isFinite(f?.properties?.elevation) ? Number(f.properties.elevation) : 0;
    const proj = [];
    for (const [lon, lat] of verts) {
      const res = forwardFn(crsId, lat, lon, elev, ctx);
      if (res?.v && Number.isFinite(res.v[0]) && Number.isFinite(res.v[1])) {
        proj.push(res.v);
      }
    }
    if (proj.length < 2) continue;

    const kind = f?.properties?.kind;
    let layer = "ROADS";
    if (kind === "building") layer = "BUILDINGS";
    else if (kind === "road" && ["track", "path", "service"].includes(f?.properties?.highway)) layer = "TRACKS_SAND";
    else if (kind === "waterway" || kind === "water") layer = "WATERWAY";
    else if (kind === "railway") layer = "RAILWAY";
    else if (kind === "power") layer = "POWERLINE";
    else if (kind === "contour") layer = f.properties.major ? "CONTOUR_MAJOR" : "CONTOUR_MINOR";

    const elevStr = elev.toFixed(3);
    lines.push(
      "0", "POLYLINE",
      "8", layer,
      "66", "1",
      "10", "0.0",
      "20", "0.0",
      "30", elevStr,
      "70", isPoly ? "1" : "0"
    );
    for (const [e, n] of proj) {
      lines.push(
        "0", "VERTEX",
        "8", layer,
        "10", e.toFixed(3),
        "20", n.toFixed(3),
        "30", elevStr
      );
    }
    lines.push("0", "SEQEND", "8", layer);

    // Place elevation TEXT label at midpoint of major contours
    if (kind === "contour" && f.properties.major && proj.length >= 2) {
      const mid = proj[Math.floor(proj.length / 2)];
      lines.push(
        "0", "TEXT",
        "8", "CONTOUR_LABEL",
        "10", mid[0].toFixed(3),
        "20", mid[1].toFixed(3),
        "30", elevStr,
        "40", labelHeight.toFixed(2),
        "1", `${Number(elev.toFixed(1))}m`
      );
    }
  }

  // Optional 3D Terrain surface triangles as AutoCAD 3DFACE entities
  for (const tri of terrainTriangles) {
    if (!Array.isArray(tri) || tri.length < 3) continue;
    const pts = [];
    for (let k = 0; k < 3; k++) {
      const [lon, lat, z] = tri[k];
      const res = forwardFn(crsId, lat, lon, z || 0, ctx);
      if (res?.v && Number.isFinite(res.v[0]) && Number.isFinite(res.v[1])) {
        pts.push([res.v[0], res.v[1], Number.isFinite(z) ? z : 0]);
      }
    }
    if (pts.length !== 3) continue;
    lines.push(
      "0", "3DFACE",
      "8", "TERRAIN",
      "10", pts[0][0].toFixed(3), "20", pts[0][1].toFixed(3), "30", pts[0][2].toFixed(3),
      "11", pts[1][0].toFixed(3), "21", pts[1][1].toFixed(3), "31", pts[1][2].toFixed(3),
      "12", pts[2][0].toFixed(3), "22", pts[2][1].toFixed(3), "32", pts[2][2].toFixed(3),
      "13", pts[2][0].toFixed(3), "23", pts[2][1].toFixed(3), "33", pts[2][2].toFixed(3)
    );
  }

  lines.push("0", "ENDSEC", "0", "EOF");
  return lines.join("\n") + "\n";
}
