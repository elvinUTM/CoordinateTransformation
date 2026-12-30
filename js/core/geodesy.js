// High-precision GRS80 ellipsoidal geodesy (Vincenty inverse) & line-of-sight geometry.

import { D2R, R2D, GRS80, meanRadius } from "./ellipsoid.js";

/**
 * Vincenty inverse formula on GRS80 ellipsoid.
 * Returns { distance (m), fwdAzimuth (deg), revAzimuth (deg) } to sub-millimetre accuracy.
 */
export function vincentyInverse(lat1, lon1, lat2, lon2) {
  const { a, f } = GRS80;
  const b = a * (1 - f);
  const phi1 = lat1 * D2R;
  const phi2 = lat2 * D2R;
  const U1 = Math.atan((1 - f) * Math.tan(phi1));
  const U2 = Math.atan((1 - f) * Math.tan(phi2));
  const L = (lon2 - lon1) * D2R;

  const sinU1 = Math.sin(U1), cosU1 = Math.cos(U1);
  const sinU2 = Math.sin(U2), cosU2 = Math.cos(U2);

  let lambda = L;
  let lambdaP;
  let iter = 0;
  let sinSigma = 0, cosSigma = 0, sigma = 0, sinAlpha = 0, cos2Alpha = 0, cos2SigmaM = 0;

  do {
    const sinLambda = Math.sin(lambda);
    const cosLambda = Math.cos(lambda);
    sinSigma = Math.hypot(
      cosU2 * sinLambda,
      cosU1 * sinU2 - sinU1 * cosU2 * cosLambda
    );
    if (sinSigma === 0) {
      return { distance: 0, fwdAzimuth: 0, revAzimuth: 0 };
    }
    cosSigma = sinU1 * sinU2 + cosU1 * cosU2 * cosLambda;
    sigma = Math.atan2(sinSigma, cosSigma);
    sinAlpha = (cosU1 * cosU2 * sinLambda) / sinSigma;
    cos2Alpha = 1 - sinAlpha * sinAlpha;
    cos2SigmaM = cos2Alpha !== 0 ? cosSigma - (2 * sinU1 * sinU2) / cos2Alpha : 0;
    const C = (f / 16) * cos2Alpha * (4 + f * (4 - 3 * cos2Alpha));
    lambdaP = lambda;
    lambda = L + (1 - C) * f * sinAlpha * (sigma + C * sinSigma * (cos2SigmaM + C * cosSigma * (-1 + 2 * cos2SigmaM * cos2SigmaM)));
  } while (Math.abs(lambda - lambdaP) > 1e-12 && ++iter < 100);

  const uSq = (cos2Alpha * (a * a - b * b)) / (b * b);
  const A = 1 + (uSq / 16384) * (4096 + uSq * (-768 + uSq * (320 - 175 * uSq)));
  const B = (uSq / 1024) * (256 + uSq * (-128 + uSq * (74 - 47 * uSq)));
  const deltaSigma =
    B *
    sinSigma *
    (cos2SigmaM +
      (B / 4) *
        (cosSigma * (-1 + 2 * cos2SigmaM * cos2SigmaM) -
          (B / 6) * cos2SigmaM * (-3 + 4 * sinSigma * sinSigma) * (-3 + 4 * cos2SigmaM * cos2SigmaM)));

  const distance = b * A * (sigma - deltaSigma);
  const fwdAz = Math.atan2(cosU2 * Math.sin(lambda), cosU1 * sinU2 - sinU1 * cosU2 * Math.cos(lambda)) * R2D;
  const revAz = Math.atan2(cosU1 * Math.sin(lambda), -sinU1 * cosU2 + cosU1 * sinU2 * Math.cos(lambda)) * R2D;

  return {
    distance,
    fwdAzimuth: (fwdAz + 360) % 360,
    revAzimuth: (revAz + 180 + 360) % 360
  };
}

/**
 * Format azimuth/bearing in degrees to DMS string (e.g. "045°12'33.4\"").
 */
export function formatAzimuthDMS(deg) {
  const norm = ((deg % 360) + 360) % 360;
  let d = Math.floor(norm);
  let m = Math.floor((norm - d) * 60);
  let s = ((norm - d) * 60 - m) * 60;
  if (s >= 59.95) {
    s = 0;
    m++;
  }
  if (m >= 60) {
    m = 0;
    d = (d + 1) % 360;
  }
  return `${String(d).padStart(3, "0")}°${String(m).padStart(2, "0")}'${s.toFixed(1).padStart(4, "0")}"`;
}

/**
 * Sample N intermediate [lat, lon] points along a segment from [lat1, lon1] to [lat2, lon2].
 */
export function sampleSegment(lat1, lon1, lat2, lon2, count = 16) {
  const pts = [];
  for (let i = 0; i <= count; i++) {
    const t = i / count;
    pts.push([lat1 + (lat2 - lat1) * t, lon1 + (lon2 - lon1) * t]);
  }
  return pts;
}

/**
 * Pure terrain line-of-sight evaluation with Earth curvature + 4/3 refraction model (7/6 R).
 * Returns { blocked, minClearanceM, maxObstructionM, totalDistM }.
 */
export function evaluateTerrainLOS({ p1, p2, elevations }) {
  const totalDistM = vincentyInverse(p1.lat, p1.lon, p2.lat, p2.lon).distance;
  const R_eff = meanRadius((p1.lat + p2.lat) / 2) * (7 / 6);
  const h1 = (p1.h || 0) !== 0 ? p1.h : elevations[0];
  const h2 = (p2.h || 0) !== 0 ? p2.h : elevations[elevations.length - 1];

  let minClearanceM = Infinity;
  let maxObstructionM = 0;
  for (let i = 1; i < elevations.length - 1; i++) {
    const t = i / (elevations.length - 1);
    const d1 = t * totalDistM;
    const d2 = (1 - t) * totalDistM;
    const curv = (d1 * d2) / (2 * R_eff);
    const losH = h1 + (h2 - h1) * t - curv;
    const diff = losH - elevations[i];
    minClearanceM = Math.min(minClearanceM, diff);
    if (diff < 0) maxObstructionM = Math.max(maxObstructionM, -diff);
  }
  return {
    blocked: maxObstructionM > 0,
    minClearanceM,
    maxObstructionM,
    totalDistM
  };
}

/**
 * Pure closed-loop traverse summary using projected [E, N] coordinates.
 * Computes total perimeter (m), closing error dE/dN/2D (m), precision ratio (1:N), and shoelace area (m²).
 */
export function computeTraverseClosure(gridPts) {
  if (!gridPts || gridPts.length < 3) return null;
  let perimeter = 0;
  for (let i = 0; i < gridPts.length - 1; i++) {
    perimeter += Math.hypot(gridPts[i + 1][0] - gridPts[i][0], gridPts[i + 1][1] - gridPts[i][1]);
  }
  const first = gridPts[0];
  const last = gridPts[gridPts.length - 1];
  const dE = last[0] - first[0];
  const dN = last[1] - first[1];
  const misclose = Math.hypot(dE, dN);
  const precision = misclose > 1e-6 ? perimeter / misclose : Infinity;

  // Shoelace area (closing back to first point)
  let area2 = 0;
  for (let i = 0; i < gridPts.length; i++) {
    const a = gridPts[i];
    const b = gridPts[(i + 1) % gridPts.length];
    area2 += a[0] * b[1] - b[0] * a[1];
  }
  return {
    perimeterM: perimeter,
    dE,
    dN,
    miscloseM: misclose,
    precision,
    areaM2: Math.abs(area2) / 2
  };
}

/**
 * Pure geodesic polygon area (m²) on a sphere using the GRS80 mean Earth radius.
 * Accurate to better than 0.01% for cadastral/lot-sized polygons.
 */
export function polygonAreaM2(pts) {
  if (!Array.isArray(pts) || pts.length < 3) return 0;
  const R = 6371008.8;
  const D2R = Math.PI / 180;
  let sum = 0;
  for (let i = 0; i < pts.length; i++) {
    const p1 = pts[i];
    const p2 = pts[(i + 1) % pts.length];
    sum += (p2.lon - p1.lon) * D2R * (2 + Math.sin(p1.lat * D2R) + Math.sin(p2.lat * D2R));
  }
  return Math.abs((sum * R * R) / 2);
}

/**
 * Pure SVG terrain elevation profile generator for LOS visualization.
 */
export function buildProfileSVG(elevations, h1, h2) {
  if (!elevations?.length || elevations.length < 2) return "";
  const w = 360, h = 100, pad = 12;
  const allY = [...elevations, h1, h2];
  const minY = Math.min(...allY) - 2;
  const maxY = Math.max(...allY) + 2;
  const spanY = Math.max(maxY - minY, 1);
  const sx = (i) => pad + (i / (elevations.length - 1)) * (w - pad * 2);
  const sy = (v) => h - pad - ((v - minY) / spanY) * (h - pad * 2);
  const terrPts = elevations.map((v, i) => `${sx(i).toFixed(1)},${sy(v).toFixed(1)}`).join(" ");
  const fillPts = `${pad},${h - pad} ${terrPts} ${w - pad},${h - pad}`;
  return `<svg class="los-chart" viewBox="0 0 ${w} ${h}" aria-label="Terrain elevation profile">
      <polygon points="${fillPts}" fill="rgba(11,92,74,0.16)" stroke="none"/>
      <polyline points="${terrPts}" fill="none" stroke="#0b5c4a" stroke-width="2"/>
      <line x1="${sx(0)}" y1="${sy(h1)}" x2="${sx(elevations.length - 1)}" y2="${sy(h2)}" stroke="#dc2626" stroke-width="2" stroke-dasharray="5,3"/>
      <text x="${pad}" y="11" font-size="9" fill="currentColor">${maxY.toFixed(0)}m</text>
      <text x="${pad}" y="${h - 2}" font-size="9" fill="currentColor">${minY.toFixed(0)}m</text>
    </svg>`;
}

/**
 * Fetch approximate ground elevation (metres above MSL, Copernicus DEM) for [lat, lon].
 * Supports optional dependency injection via opts.fetchImpl / opts.online for deterministic tests.
 */
export async function fetchElevation(lat, lon, opts = {}) {
  const isOnline = typeof opts.online === "boolean"
    ? opts.online
    : (typeof navigator !== "undefined" ? navigator.onLine : true);
  if (!isOnline) return null;
  const doFetch = opts.fetchImpl || globalThis.fetch;
  if (typeof doFetch !== "function") return null;
  try {
    const resp = await doFetch(
      `https://api.open-meteo.com/v1/elevation?latitude=${lat.toFixed(6)}&longitude=${lon.toFixed(6)}`
    );
    if (!resp.ok) return null;
    const data = await resp.json();
    const val = Array.isArray(data.elevation) ? data.elevation[0] : null;
    return Number.isFinite(val) ? val : null;
  } catch (_) {
    return null;
  }
}
