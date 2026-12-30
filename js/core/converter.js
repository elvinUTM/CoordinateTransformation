// Unified dual-engine coordinate converter (Engine 1: pure JS + Engine 2: Proj4js).
// Supports 3D ellipsoidal height (h) across datums and computes grid convergence, scale factor, and combined scale factor.

import { D2R, GRS80, shiftDatum3, elevationFactor } from "./ellipsoid.js";
import { REGISTRY, isGeoSystem } from "../data/systems.js";
import { PROJ_DEFS } from "../data/validation-data.js";

const projCache = {};
const stateProjCache = {};
let projInitialized = false;
let injectedProj4 = null;

/**
 * Inject a custom Proj4js instance for isolated unit testing without mutating globalThis.
 */
export function setProj4(instance) {
  injectedProj4 = instance || null;
  projInitialized = false;
  for (const k of Object.keys(projCache)) delete projCache[k];
  for (const k of Object.keys(stateProjCache)) delete stateProjCache[k];
}

function getProj4() {
  return injectedProj4 || (typeof globalThis !== "undefined" ? globalThis.proj4 : null);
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
    const o = epoch === "2020" ? sys.st.g2020 : epoch === "2009" ? sys.st.g2009 : sys.st.g2000;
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
 * Forward: GDM2000/WGS84 (lat, lon, h) -> target system [x, y] + hOut with Engine 1 vs Proj4js diff (mm).
 */
export function forward(id, lat, lon, h = 0, ctx = {}) {
  const height = Number.isFinite(h) ? h : 0;
  if (id === "geo") {
    return { v: [lat, lon], hOut: height, w: null, d: null };
  }
  const sys = REGISTRY[id];
  if (!sys) throw new Error(`Unknown CRS: ${id}`);

  // Step 1: Apply JUPEM 7-parameter Bursa-Wolf datum transformation (Box 2) if defined
  const [latL, lonL, hOut] = sys.bw7 ? sys.bw7.fromGdm(lat, lon, height) : [lat, lon, height];

  if (sys.geo) {
    return { v: [latL, lonL], hOut, w: null, d: null };
  }

  const p1 = getEngine1Projection(sys, ctx);
  const p4conv = !sys.bw7 ? getProj4Converter(id, ctx) : null;
  const w = p4conv ? p4conv.forward([lonL, latL, hOut]) : null;

  if (p1) {
    const v = p1.fwd(latL, lonL);
    const d = w ? Math.hypot(v[0] - w[0], v[1] - w[1]) * 1000 : null;
    return { v, hOut, w, d };
  }

  if (w) {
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
  if (!sys) throw new Error(`Unknown CRS: ${id}`);

  let latL, lonL;
  if (sys.geo) {
    latL = x;
    lonL = y;
  } else {
    const p1 = getEngine1Projection(sys, ctx);
    if (p1) {
      [latL, lonL] = p1.inv(x, y);
    } else {
      const p4conv = getProj4Converter(id, ctx);
      if (!p4conv) throw new Error(`No inverse projection available for ${id}`);
      const g = p4conv.inverse([x, y, height]);
      latL = g[1];
      lonL = g[0];
    }
  }

  // Apply JUPEM 7-parameter Bursa-Wolf to GDM2000 (Box 2) if defined
  return sys.bw7 ? sys.bw7.toGdm(latL, lonL, height) : [latL, lonL, height];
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
  const steps = [s.id === "geo" ? "WGS 84 (lat, lon, h)" : s.name];
  if (s.bw7) steps.push(`${s.datum} → GDM2000 (7-param Bursa-Wolf)`);
  else if (!isGeoSystem(srcId) && !isGeoSystem(dstId)) steps.push("WGS 84 / GDM2000");
  if (d.bw7) steps.push(`GDM2000 → ${d.datum} (7-param Bursa-Wolf)`);
  if (!d.bw7 || !d.geo) {
    steps.push(d.id === "geo" ? "WGS 84 (lat, lon, h)" : d.name);
  }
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
