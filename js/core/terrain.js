// Pure terrain elevation grid, Marching Squares contour generator, and 3D terrain mesh builder.
// Zero DOM, dependency-injectable fetchImpl for deterministic testing.

const DEFAULT_ELEV_URL = "https://api.open-meteo.com/v1/elevation";

/**
 * Build regular (cols x rows) sampling coordinates covering bounds { south, west, north, east }.
 */
export function buildElevationGridCoords(bounds, cols = 15, rows = 15) {
  const c = Math.max(3, Math.min(25, Math.round(cols)));
  const r = Math.max(3, Math.min(25, Math.round(rows)));
  const lats = [];
  const lons = [];
  for (let j = 0; j < r; j++) {
    lats.push(bounds.south + ((bounds.north - bounds.south) * j) / (r - 1));
  }
  for (let i = 0; i < c; i++) {
    lons.push(bounds.west + ((bounds.east - bounds.west) * i) / (c - 1));
  }
  return { cols: c, rows: r, lats, lons };
}

/**
 * Fetch elevation grid (m above MSL) via Open-Meteo Elevation API (batched <= 90 pts per call).
 * Returns { cols, rows, lats, lons, z, minZ, maxZ } where z[j][i] is elevation at (lats[j], lons[i]).
 */
export async function fetchElevationGrid(bounds, opts = {}) {
    const {
      cols = 15,
      rows = 15,
      endpoint = DEFAULT_ELEV_URL,
      fetchImpl = globalThis.fetch,
      timeoutMs = 25000,
      retryDelayMs = 1200
    } = opts;
  if (typeof fetchImpl !== "function") {
    throw new Error("Fetch API is unavailable in this environment.");
  }

  const { cols: c, rows: r, lats, lons } = buildElevationGridCoords(bounds, cols, rows);
  const flatPts = [];
  for (let j = 0; j < r; j++) {
    for (let i = 0; i < c; i++) {
      flatPts.push([lats[j], lons[i]]);
    }
  }

  const batchSize = 90;
  const batches = [];
  for (let k = 0; k < flatPts.length; k += batchSize) {
    batches.push(flatPts.slice(k, k + batchSize));
  }

  const doFetchWithTimeout = async (url) => {
    const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    let timer = null;
    if (controller && timeoutMs > 0) {
      timer = setTimeout(() => controller.abort(), timeoutMs);
    }
    try {
      return await fetchImpl(url, controller ? { signal: controller.signal } : undefined);
    } catch (err) {
      if (err?.name === "AbortError") {
        const e = new Error(`Elevation request timed out after ${Math.round(timeoutMs / 1000)}s. Click Retry.`);
        e.category = "timeout";
        throw e;
      }
      const e = new Error(`Elevation network error (${err?.message || "offline"}). Check connection and click Retry.`);
      e.category = "network";
      throw e;
    } finally {
      if (timer) clearTimeout(timer);
    }
  };

  const batchResults = [];
  for (let b = 0; b < batches.length; b++) {
    const pts = batches[b];
    const latStr = pts.map((p) => p[0].toFixed(6)).join(",");
    const lonStr = pts.map((p) => p[1].toFixed(6)).join(",");
    const url = `${endpoint}?latitude=${latStr}&longitude=${lonStr}`;
    let resp = await doFetchWithTimeout(url);
    if (resp.status === 429) {
      await new Promise((res) => setTimeout(res, retryDelayMs));
      resp = await doFetchWithTimeout(url);
    }
    if (!resp.ok) {
      const err = new Error(`Elevation API returned HTTP ${resp.status}. Please retry in a moment.`);
      err.category = "http";
      throw err;
    }
    const data = await resp.json();
    if (!Array.isArray(data.elevation) || data.elevation.length !== pts.length) {
      const err = new Error("Unexpected elevation grid response.");
      err.category = "http";
      throw err;
    }
    batchResults.push(data.elevation);
    if (b + 1 < batches.length && opts.fetchImpl == null) {
      await new Promise((res) => setTimeout(res, 200));
    }
  }

  const flatZ = batchResults.flat();
  const z = [];
  let minZ = Infinity;
  let maxZ = -Infinity;
  let idx = 0;
  for (let j = 0; j < r; j++) {
    const row = [];
    for (let i = 0; i < c; i++) {
      const val = Number(flatZ[idx++]);
      const safe = Number.isFinite(val) ? val : 0;
      row.push(safe);
      if (safe < minZ) minZ = safe;
      if (safe > maxZ) maxZ = safe;
    }
    z.push(row);
  }

  return { cols: c, rows: r, lats, lons, z, minZ, maxZ };
}

/**
 * Stitch disjoint 2-point contour segments into continuous polylines.
 */
function stitchSegments(segments) {
  if (!segments.length) return [];
  const keyOf = (pt) => `${pt[0].toFixed(7)},${pt[1].toFixed(7)}`;
  const adj = new Map();

  segments.forEach(([a, b], idx) => {
    const ka = keyOf(a);
    const kb = keyOf(b);
    if (ka === kb) return;
    if (!adj.has(ka)) adj.set(ka, []);
    if (!adj.has(kb)) adj.set(kb, []);
    adj.get(ka).push({ idx, other: b, otherKey: kb });
    adj.get(kb).push({ idx, other: a, otherKey: ka });
  });

  const used = new Uint8Array(segments.length);
  const lines = [];

  for (let i = 0; i < segments.length; i++) {
    if (used[i]) continue;
    const [p0, p1] = segments[i];
    if (keyOf(p0) === keyOf(p1)) continue;
    used[i] = 1;
    const chain = [p0, p1];

    // Extend forward
    let curKey = keyOf(p1);
    while (true) {
      const next = (adj.get(curKey) || []).find((e) => !used[e.idx]);
      if (!next) break;
      used[next.idx] = 1;
      chain.push(next.other);
      curKey = next.otherKey;
    }

    // Extend backward
    curKey = keyOf(p0);
    while (true) {
      const prev = (adj.get(curKey) || []).find((e) => !used[e.idx]);
      if (!prev) break;
      used[prev.idx] = 1;
      chain.unshift(prev.other);
      curKey = prev.otherKey;
    }

    if (chain.length >= 2) lines.push(chain);
  }
  return lines;
}

/**
 * Generate stitched GeoJSON contour LineStrings from an elevation grid using Marching Squares.
 * Major (index) contours are marked every `majorEvery` intervals (default: 5).
 */
export function generateContours(grid, intervalM = 2, majorEvery = 5) {
  const interval = Math.max(0.5, Number(intervalM) || 2);
  const { cols, rows, lats, lons, z, minZ, maxZ } = grid;
  const features = [];
  if (!Number.isFinite(minZ) || !Number.isFinite(maxZ) || maxZ - minZ < 1e-6) {
    return { type: "FeatureCollection", features };
  }

  const startLevel = Math.ceil(minZ / interval) * interval;
  const endLevel = Math.floor(maxZ / interval) * interval;
  // Cap total contour levels for safety on extreme cliffs
  const maxLevels = 120;
  const step = (endLevel - startLevel) / interval > maxLevels
    ? Math.ceil(((endLevel - startLevel) / interval) / maxLevels) * interval
    : interval;

  const interp = (a, b, va, vb, level) => {
    const dv = vb - va;
    if (Math.abs(dv) < 1e-9) return (a + b) / 2;
    const t = Math.max(0, Math.min(1, (level - va) / dv));
    return a + (b - a) * t;
  };

  for (let level = startLevel; level <= endLevel + 1e-6; level += step) {
    const lvl = Number(level.toFixed(3));
    const segments = [];

    for (let j = 0; j < rows - 1; j++) {
      const lat0 = lats[j];
      const lat1 = lats[j + 1];
      for (let i = 0; i < cols - 1; i++) {
        const lon0 = lons[i];
        const lon1 = lons[i + 1];
        const vBL = z[j][i];
        const vBR = z[j][i + 1];
        const vTR = z[j + 1][i + 1];
        const vTL = z[j + 1][i];

        const b0 = vBL >= lvl ? 1 : 0;
        const b1 = vBR >= lvl ? 2 : 0;
        const b2 = vTR >= lvl ? 4 : 0;
        const b3 = vTL >= lvl ? 8 : 0;
        const code = b0 | b1 | b2 | b3;
        if (code === 0 || code === 15) continue;

        const ptBottom = () => [interp(lon0, lon1, vBL, vBR, lvl), lat0];
        const ptRight = () => [lon1, interp(lat0, lat1, vBR, vTR, lvl)];
        const ptTop = () => [interp(lon0, lon1, vTL, vTR, lvl), lat1];
        const ptLeft = () => [lon0, interp(lat0, lat1, vBL, vTL, lvl)];

        switch (code) {
          case 1: case 14: segments.push([ptLeft(), ptBottom()]); break;
          case 2: case 13: segments.push([ptBottom(), ptRight()]); break;
          case 3: case 12: segments.push([ptLeft(), ptRight()]); break;
          case 4: case 11: segments.push([ptTop(), ptRight()]); break;
          case 5: {
            const avg = (vBL + vBR + vTR + vTL) / 4;
            if (avg >= lvl) {
              segments.push([ptLeft(), ptTop()], [ptBottom(), ptRight()]);
            } else {
              segments.push([ptLeft(), ptBottom()], [ptTop(), ptRight()]);
            }
            break;
          }
          case 6: case 9: segments.push([ptBottom(), ptTop()]); break;
          case 7: case 8: segments.push([ptLeft(), ptTop()]); break;
          case 10: {
            const avg = (vBL + vBR + vTR + vTL) / 4;
            if (avg >= lvl) {
              segments.push([ptLeft(), ptBottom()], [ptTop(), ptRight()]);
            } else {
              segments.push([ptLeft(), ptTop()], [ptBottom(), ptRight()]);
            }
            break;
          }
        }
      }
    }

    const lines = stitchSegments(segments);
    const idxStep = Math.round(lvl / step);
    const major = Math.abs(idxStep % majorEvery) === 0;
    for (const coords of lines) {
      features.push({
        type: "Feature",
        properties: {
          kind: "contour",
          elevation: lvl,
          major
        },
        geometry: { type: "LineString", coordinates: coords }
      });
    }
  }

  return { type: "FeatureCollection", features };
}

/**
 * Convert an elevation grid into an array of 3D triangles [[lon, lat, z], [lon, lat, z], [lon, lat, z]]
 * for AutoCAD 3DFACE terrain surface export (TopoExport style).
 */
export function buildTerrainMeshTriangles(grid) {
  const { cols, rows, lats, lons, z } = grid;
  const tris = [];
  for (let j = 0; j < rows - 1; j++) {
    for (let i = 0; i < cols - 1; i++) {
      const pBL = [lons[i], lats[j], z[j][i]];
      const pBR = [lons[i + 1], lats[j], z[j][i + 1]];
      const pTR = [lons[i + 1], lats[j + 1], z[j + 1][i + 1]];
      const pTL = [lons[i], lats[j + 1], z[j + 1][i]];
      tris.push([pBL, pBR, pTR]);
      tris.push([pBL, pTR, pTL]);
    }
  }
  return tris;
}
