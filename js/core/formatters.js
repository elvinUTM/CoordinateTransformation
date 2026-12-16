// Coordinate parsing & formatting helpers: Decimal Degrees (DD), DMS, DDM, and projected metres.

import { R2D } from "./ellipsoid.js";

/**
 * Parse an angle string in DD ("3.139"), DMS ("3°08'20.4\"N" or "3 08 20.4 N"), or DDM ("3 08.34 N").
 */
export function parseAngle(str) {
  const s = String(str ?? "").trim().toUpperCase();
  if (!s) return NaN;
  const neg = /[SW]/.test(s) || s.startsWith("-");
  const parts = s.replace(/[^0-9.\s]/g, " ").trim().split(/\s+/).filter(Boolean).map(Number);
  if (!parts.length || parts.some(isNaN)) return NaN;
  const val = parts[0] + (parts[1] || 0) / 60 + (parts[2] || 0) / 3600;
  return neg ? -val : val;
}

export function formatDMS(val, posHem, negHem) {
  const hem = val < 0 ? negHem : posHem;
  const abs = Math.abs(val);
  let d = Math.floor(abs);
  let m = Math.floor((abs - d) * 60);
  let sec = ((abs - d) * 60 - m) * 60;
  if (sec >= 59.9995) {
    sec = 0;
    m++;
  }
  if (m >= 60) {
    m = 0;
    d++;
  }
  return `${d}°${String(m).padStart(2, "0")}'${sec.toFixed(3).padStart(6, "0")}"${hem}`;
}

export function formatDDM(val, posHem, negHem) {
  const hem = val < 0 ? negHem : posHem;
  const abs = Math.abs(val);
  let d = Math.floor(abs);
  let m = (abs - d) * 60;
  if (m >= 59.99995) {
    m = 0;
    d++;
  }
  return `${d}°${m.toFixed(5).padStart(8, "0")}'${hem}`;
}

export function formatSignedDMS(rad) {
  const totalSec = Math.abs(rad) * R2D * 3600;
  const sign = rad < 0 ? "-" : "+";
  const d = Math.floor(totalSec / 3600);
  const m = String(Math.floor((totalSec % 3600) / 60)).padStart(2, "0");
  const s = (totalSec % 60).toFixed(1).padStart(4, "0");
  return `${sign}${d}°${m}'${s}"`;
}

export function formatSurveyCardinal(v) {
  const ew = v[0] < 0 ? "W." : "E.";
  const ns = v[1] < 0 ? "S." : "N.";
  return `${ns} ${Math.abs(v[1]).toFixed(3)}   ${ew} ${Math.abs(v[0]).toFixed(3)}`;
}

export function formatCoordPair(isGeo, v, gfmt = "dd", axisOrder = "en") {
  if (isGeo) {
    if (gfmt === "dms") return `${formatDMS(v[0], "N", "S")} ${formatDMS(v[1], "E", "W")}`;
    if (gfmt === "ddm") return `${formatDDM(v[0], "N", "S")} ${formatDDM(v[1], "E", "W")}`;
    return `${v[0].toFixed(8)}, ${v[1].toFixed(8)}`;
  }
  if (axisOrder === "ne") {
    return `N ${v[1].toFixed(3)}   E ${v[0].toFixed(3)}`;
  }
  return `E ${v[0].toFixed(3)}   N ${v[1].toFixed(3)}`;
}

export function formatCopyPair(isGeo, v, h = null, axisOrder = "en") {
  const ordered = isGeo || axisOrder !== "ne" ? [v[0], v[1]] : [v[1], v[0]];
  const dec = isGeo ? 8 : 3;
  const base = `${ordered[0].toFixed(dec)}, ${ordered[1].toFixed(dec)}`;
  return h != null && isFinite(h) && Math.abs(h) > 1e-6 ? `${base}, ${h.toFixed(3)}` : base;
}

/**
 * Parse a projected metre coordinate, supporting optional N/S/E/W prefix (e.g. "S. 84220.573" -> -84220.573).
 */
export function parseProjected(str) {
  const s = String(str ?? "").trim().toUpperCase();
  if (!s) return NaN;
  const neg = /^[SW]\b|^[SW]\.|^-/.test(s);
  const withoutCardinal = s.replace(/^[NSEW]\.?\s*/, "");
  const cleaned = withoutCardinal.replace(/[^0-9.\-+]/g, "");
  const v = parseFloat(cleaned);
  if (!Number.isFinite(v)) return NaN;
  return neg ? -Math.abs(v) : v;
}

export function readInputPair(isGeo, rawA, rawB, axisOrder = "en") {
  if (isGeo) return [parseAngle(rawA), parseAngle(rawB)];
  const a = parseProjected(rawA);
  const b = parseProjected(rawB);
  const sA = String(rawA ?? "").trim().toUpperCase();
  const sB = String(rawB ?? "").trim().toUpperCase();
  if (/^[NS]\b|^[NS]\./.test(sA) && /^[EW]\b|^[EW]\./.test(sB)) return [b, a];
  if (/^[EW]\b|^[EW]\./.test(sA) && /^[NS]\b|^[NS]\./.test(sB)) return [a, b];
  return axisOrder === "ne" ? [b, a] : [a, b];
}

/**
 * Split a single pasted coordinate string like "3.139, 101.6869" or "S. 84220.573  E. 17315.029" into [first, second].
 */
export function splitPastedPair(text) {
  const s = String(text ?? "").trim();
  if (!s) return null;
  const delim = s.split(/\s*[,;\t]\s*/).filter(Boolean);
  if (delim.length >= 2) return [delim[0], delim[1]];
  // Match two DMS/cardinal tokens separated by whitespace
  const cardMatch = s.match(/^([NSEW]\.?\s*[+-]?\d+(?:\.\d+)?)\s+([NSEW]\.?\s*[+-]?\d+(?:\.\d+)?)$/i);
  if (cardMatch) return [cardMatch[1], cardMatch[2]];
  const parts = s.split(/\s+/).filter(Boolean);
  if (parts.length === 2) return [parts[0], parts[1]];
  return null;
}
