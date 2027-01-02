// Pure input validation, recommended-area checks, feature-name sanitization,
// and Extract GIS bbox/radius preview geometry (zero DOM, 100% unit-testable).

import { SYSTEM_BOUNDS } from "../data/validation-data.js";
import { boundsAroundPoint } from "./features.js";

export const MALAYSIA_BOUNDS = {
  minLat: 0.5,
  maxLat: 8.0,
  minLon: 98.0,
  maxLon: 120.0
};

/**
 * Validate geographic latitude/longitude inputs.
 * Hard-fails outside lat [-90, 90] or lon [-180, 180] or non-finite values.
 * Warns (non-blocking) if outside Malaysia bounds (lat 0.5–8.0, lon 98.0–120.0).
 */
export function validateGeographicInput(lat, lon) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
    return { valid: false, error: "Enter valid numeric latitude and longitude.", outsideMalaysia: false };
  }
  if (lat < -90 || lat > 90) {
    return { valid: false, error: `Latitude must be between -90° and 90° (got ${lat}).`, outsideMalaysia: true };
  }
  if (lon < -180 || lon > 180) {
    return { valid: false, error: `Longitude must be between -180° and 180° (got ${lon}).`, outsideMalaysia: true };
  }
  const outsideMalaysia =
    lat < MALAYSIA_BOUNDS.minLat ||
    lat > MALAYSIA_BOUNDS.maxLat ||
    lon < MALAYSIA_BOUNDS.minLon ||
    lon > MALAYSIA_BOUNDS.maxLon;
  return {
    valid: true,
    error: null,
    outsideMalaysia,
    warning: outsideMalaysia
      ? "Coordinates are outside Malaysia (lat 0.5°–8.0°, lon 98.0°–120.0°). Conversion proceeds, but verify datum and input order."
      : null
  };
}

/**
 * Determine whether a target CRS is outside its recommended area for [lat, lon]
 * based on SYSTEM_BOUNDS (with a small margin) or excessive scale-factor distortion (|k - 1| > 0.001).
 */
export function isOutsideRecommendedArea(crsId, lat, lon, scaleFactor = null) {
  if (!crsId || crsId === "geo" || crsId === "custom" || crsId === "pmgsn94" || crsId === "emgsn97" || crsId.endsWith("_geo")) {
    return false;
  }
  if (Number.isFinite(scaleFactor) && Math.abs(scaleFactor - 1) > 0.001) {
    return true;
  }
  const b = SYSTEM_BOUNDS[crsId];
  if (b) {
    const [minLat, maxLat, minLon, maxLon] = b;
    const pad = 0.5;
    if (lat < minLat - pad || lat > maxLat + pad || lon < minLon - pad || lon > maxLon + pad) {
      return true;
    }
  }
  // Extra guard for East vs. West Malaysia projections (e.g. BRSO/UTM 49-50N at KL)
  if (crsId === "brso" || crsId === "timbalai" || crsId === "timbalai_swk") {
    if (lon < 108.0) return true;
  }
  if (crsId === "rso" || crsId === "kertau") {
    if (lon > 106.0) return true;
  }
  if (crsId === "utm47" && (lon < 96 || lon > 102.5)) return true;
  if (crsId === "utm48" && (lon < 101.5 || lon > 108.5)) return true;
  if (crsId === "utm49" && (lon < 107.5 || lon > 114.5)) return true;
  if (crsId === "utm50" && (lon < 113.5 || lon > 120.5)) return true;
  return false;
}

/**
 * Preserve internal spaces and casing; only trim leading/trailing whitespace.
 */
export function sanitizeFeatureName(raw, fallback = "Feature") {
  const trimmed = String(raw ?? "").trim();
  return trimmed.length ? trimmed : fallback;
}

/**
 * Build the exact square bbox + inscribed radius circle preview metadata matching boundsAroundPoint().
 */
export function buildBboxPreviewGeometry(lat, lon, radiusM = 200) {
  const r = Math.min(Math.max(Number(radiusM) || 200, 50), 800);
  const bounds = boundsAroundPoint(lat, lon, r);
  const ring = [
    [bounds.west, bounds.south],
    [bounds.east, bounds.south],
    [bounds.east, bounds.north],
    [bounds.west, bounds.north],
    [bounds.west, bounds.south]
  ];
  const widthM = r * 2;
  return {
    radiusM: r,
    widthM,
    bounds,
    ring,
    center: { lat, lon },
    label: `${r} m radius · ${widthM} × ${widthM} m`
  };
}
