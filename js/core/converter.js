// Unified dual-engine coordinate converter (Engine 1: pure JS + Engine 2: Proj4js).
// Supports 3D ellipsoidal height (h) across datums and computes grid convergence, scale factor, and combined scale factor.

import { D2R, GRS80, shiftDatum3, elevationFactor } from "./ellipsoid.js";
import { REGISTRY } from "../data/systems.js";
import { PROJ_DEFS } from "../data/validation-data.js";

const projCache = {};
const stateProjCache = {};
let projInitialized = false;

function getProj4() {
  return typeof globalThis !== "undefined" ? globalThis.proj4 : null;
}

function ensureProjDefs() {
  const p4 = getProj4();
  if (!p4 || projInitialized) return p4;
  for (const [id, def] of Object.entries(PROJ_DEFS)) {
    p4.defs(id, def);
    projCache[id] = p4("WGS84", id);
  }
  projInitialized = true;
  return p4;
}

function getProj4Converter(id, ctx) {
  const p4 = ensureProjDefs();
  if (!p4) return null;
  if (id === "custom") {
    const c = ctx?.custom || [3.680104939, 101.506801614, 0, 0];
    return p4("WGS84", `+proj=cass +lat_0=${c[0]} +lon_0=${c[1]} +x_0=${c[2] || 0} +y_0=${c[3] || 0} +ellps=GRS80 +units=m +no_defs`);
  }
  const sys = REGISTRY[id];
  if (sys?.st) {
    const epoch = ctx?.epoch || "2000";
    const o = epoch === "2009" ? sys.st.g2009 : sys.st.g2000;
    const key = `${id}_${epoch}`;
    return (
      stateProjCache[key] ||
      (stateProjCache[key] = p4("WGS84", `+proj=cass +lat_0=${o[0]} +lon_0=${o[1]} +x_0=0 +y_0=0 +ellps=GRS80 +units=m +no_defs`))
    );
  }
  return projCache[id] || null;
}

function getEngine1Projection(sys, ctx) {
  if (!sys) return null;
  if (sys.p) return sys.p;
  if (sys.getProjection) return sys.getProjection(ctx);
  return null;
}

/**
 * Forward: GDM2000/WGS84 (lat, lon, h) -> target system [x, y, hOut] with Engine 1 vs Proj4js diff (mm).
 */
export function forward(id, lat, lon, h = 0, ctx = {}) {
  const height = Number.isFinite(h) ? h : 0;
  if (id === "geo") {
    return { v: [lat, lon], hOut: height, w: null, d: null };
  }
  const sys = REGISTRY[id];
  const p4conv = getProj4Converter(id, ctx);
  const w = p4conv ? p4conv.forward([lon, lat, height]) : null;

  const p1 = getEngine1Projection(sys, ctx);
  if (p1) {
    const v = p1.fwd(lat, lon);
    const d = w ? Math.hypot(v[0] - w[0], v[1] - w[1]) * 1000 : null;
    return { v, hOut: height, w, d };
  }

  // Legacy datums (Kertau, Timbalai): Proj4js handles horizontal, datumHeightShift handles 3D height
  if (w) {
    const hOut = sys?.legacy ? datumHeightShift(lat, lon, height, sys, false) : height;
    return { v: [w[0], w[1]], hOut, w, d: null };
  }
  throw new Error(`No projection available for ${id}`);
}

/**
 * Inverse: source system (x, y, h) -> GDM2000/WGS84 [lat, lon, hGdm].
 */
export function inverse(id, x, y, h = 0, ctx = {}) {
  const height = Number.isFinite(h) ? h : 0;
  if (id === "geo") {
    return [x, y, height];
  }
  const sys = REGISTRY[id];
  const p1 = getEngine1Projection(sys, ctx);
  if (p1) {
    const [lat, lon] = p1.inv(x, y);
    return [lat, lon, height];
  }
  const p4conv = getProj4Converter(id, ctx);
  if (p4conv) {
    const g = p4conv.inverse([x, y, height]);
    const hGdm = sys?.legacy ? datumHeightShift(g[1], g[0], height, sys, true) : height;
    return [g[1], g[0], hGdm];
  }
  throw new Error(`No inverse projection available for ${id}`);
}

/**
 * Transform height only across a datum shift when needed for display/diagnostics.
 */
export function datumHeightShift(lat, lon, h, sys, toWgs = true) {
  if (!sys?.legacy || !sys.toWgs84) return h;
  const shift = toWgs ? sys.toWgs84 : sys.toWgs84.map((v) => -v);
  const srcEll = toWgs ? sys.ellipsoid : GRS80;
  const dstEll = toWgs ? GRS80 : sys.ellipsoid;
  return shiftDatum3(lat, lon, h, srcEll, dstEll, shift)[2];
}

/**
 * Full conversion from src -> dst with 3D height propagation and pipeline description.
 */
export function convertPoint(srcId, dstId, a, b, h = 0, ctx = {}) {
  const geo = inverse(srcId, a, b, h, ctx); // [lat, lon, hGdm]
  const f = forward(dstId, geo[0], geo[1], geo[2], ctx);
  return {
    geo,
    out: f.v,
    hOut: f.hOut,
    d: f.d,
    pipeline: buildPipeline(srcId, dstId)
  };
}

export function buildPipeline(srcId, dstId) {
  const s = REGISTRY[srcId];
  const d = REGISTRY[dstId];
  if (!s || !d) return "";
  if (srcId === dstId) return `${s.name} (identity)`;
  const steps = [s.id === "geo" ? "GDM2000 / WGS84 (lat, lon, h)" : s.name];
  if (s.legacy) steps.push(s.datum, "GDM2000 / WGS84 (3D Helmert)");
  else if (srcId !== "geo" && dstId !== "geo") steps.push("GDM2000 (lat, lon, h)");
  if (d.legacy && dstId !== "geo") steps.push(d.datum);
  if (dstId !== "geo") steps.push(d.name);
  else if (s.legacy) steps.push("GDM2000 / WGS84 (lat, lon, h)");
  else steps.push("GDM2000 / WGS84 (lat, lon, h)");
  return steps.join(" → ");
}

/**
 * Compute grid convergence (rad), point scale factor k, elevation factor kh, and combined scale factor (csf).
 */
export function gridInfo(id, lat, lon, h = 0, ctx = {}) {
  const step = 2e-5;
  const p0 = forward(id, lat, lon, h, ctx).v;
  const pn = forward(id, lat + step, lon, h, ctx).v;
  const pe = forward(id, lat, lon + step, h, ctx).v;
  const s = Math.sin(lat * D2R);
  const nu = GRS80.a / Math.sqrt(1 - GRS80.e2 * s * s);
  const conv = Math.atan2(pn[0] - p0[0], pn[1] - p0[1]);
  const k = Math.hypot(pe[0] - p0[0], pe[1] - p0[1]) / (nu * Math.cos(lat * D2R) * step * D2R);
  const kh = elevationFactor(lat, h, GRS80);
  return { conv, k, kh, csf: k * kh };
}
