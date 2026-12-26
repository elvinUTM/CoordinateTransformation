// Offline JUPEM WMGEOID04 (Peninsular Malaysia MyGEOID, 1-arcminute) reader.
// Format: SOUTH GRID FILE (256-byte header + N->S float32 grid of geoid undulation N in metres).
// Orthometric height (RL, H) = Ellipsoidal height (h) - Geoid separation (N).

let grid = null;
let loadPromise = null;

/**
 * Parse a SOUTH GRID FILE (.sgf) ArrayBuffer into a fast lookup object.
 */
export function parseSGF(arrayBuffer) {
  const view = new DataView(arrayBuffer);
  const minLat = view.getFloat64(96, true);
  const maxLat = view.getFloat64(104, true);
  const minLon = view.getFloat64(112, true);
  const maxLon = view.getFloat64(120, true);
  const dLat = view.getFloat64(128, true);
  const dLon = view.getFloat64(136, true);
  const nLat = view.getInt32(144, true);
  const nLon = view.getInt32(148, true);
  const values = new Float32Array(arrayBuffer, 256, nLat * nLon);
  return { minLat, maxLat, minLon, maxLon, dLat, dLon, nLat, nLon, values };
}

/**
 * Bilinear interpolation of geoid undulation N (m) from a parsed SGF grid.
 * Returns null if (lat, lon) is outside the grid bounds.
 */
export function sampleGeoid(g, lat, lon) {
  if (!g) return null;
  if (lat < g.minLat || lat > g.maxLat || lon < g.minLon || lon > g.maxLon) return null;
  // Rows are ordered North -> South (row 0 = maxLat)
  const r = (g.maxLat - lat) / g.dLat;
  const c = (lon - g.minLon) / g.dLon;
  const r0 = Math.min(Math.floor(r), g.nLat - 2);
  const c0 = Math.min(Math.floor(c), g.nLon - 2);
  const fr = r - r0;
  const fc = c - c0;
  const v00 = g.values[r0 * g.nLon + c0];
  const v01 = g.values[r0 * g.nLon + c0 + 1];
  const v10 = g.values[(r0 + 1) * g.nLon + c0];
  const v11 = g.values[(r0 + 1) * g.nLon + c0 + 1];
  const v0 = v00 * (1 - fc) + v01 * fc;
  const v1 = v10 * (1 - fc) + v11 * fc;
  return v0 * (1 - fr) + v1 * fr;
}

/**
 * Load vendor/wmgeoid04.sgf asynchronously in the browser.
 */
export function loadGeoid(url = "vendor/wmgeoid04.sgf") {
  if (grid) return Promise.resolve(grid);
  if (loadPromise) return loadPromise;
  loadPromise = fetch(url)
    .then((r) => (r.ok ? r.arrayBuffer() : null))
    .then((buf) => {
      if (buf) grid = parseSGF(buf);
      return grid;
    })
    .catch(() => null);
  return loadPromise;
}

export function getGeoidN(lat, lon) {
  return grid ? sampleGeoid(grid, lat, lon) : null;
}

export function isGeoidLoaded() {
  return Boolean(grid);
}
