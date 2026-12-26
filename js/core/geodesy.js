// High-precision GRS80 ellipsoidal geodesy (Vincenty inverse) & line-of-sight geometry.

import { D2R, R2D, GRS80 } from "./ellipsoid.js";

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
 * Fetch approximate ground elevation (metres above MSL, Copernicus DEM) for [lat, lon].
 * Returns null if offline or unavailable.
 */
export async function fetchElevation(lat, lon) {
  if (typeof navigator !== "undefined" && !navigator.onLine) return null;
  try {
    const resp = await fetch(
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
