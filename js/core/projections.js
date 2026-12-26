// Pure 2D map projection formulas on GRS80 (Engine 1 — independent from Proj4js).
// Supports Transverse Mercator (UTM), Cassini-Soldner (State Grids), and Hotine Oblique Mercator A (RSO/BRSO).

import { D2R, R2D, GRS80 } from "./ellipsoid.js";

const { a: A_, e2, e } = GRS80;
const { sinh, cosh, atanh } = Math;

/**
 * Transverse Mercator (Kruger series, 3 terms).
 */
export function tmMake(lon0, k0, FE, FN) {
  const n = GRS80.f / (2 - GRS80.f);
  const n2 = n * n;
  const n3 = n2 * n;
  const A = (A_ / (1 + n)) * (1 + n2 / 4 + (n2 * n2) / 64);
  const al = [n / 2 - (2 * n2) / 3 + (5 * n3) / 16, (13 * n2) / 48 - (3 * n3) / 5, (61 * n3) / 240];
  const be = [n / 2 - (2 * n2) / 3 + (37 * n3) / 96, n2 / 48 + n3 / 15, (17 * n3) / 480];
  const de = [2 * n - (2 * n2) / 3 - 2 * n3, (7 * n2) / 3 - (8 * n3) / 5, (56 * n3) / 15];
  const q = (2 * Math.sqrt(n)) / (1 + n);

  return {
    fwd(lat, lon) {
      const p = lat * D2R;
      const dl = (lon - lon0) * D2R;
      const s = Math.sin(p);
      const t = sinh(atanh(s) - q * atanh(q * s));
      let xi = Math.atan2(t, Math.cos(dl));
      let et = atanh(Math.sin(dl) / Math.sqrt(1 + t * t));
      const xi0 = xi;
      const et0 = et;
      for (let j = 1; j <= 3; j++) {
        xi += al[j - 1] * Math.sin(2 * j * xi0) * cosh(2 * j * et0);
        et += al[j - 1] * Math.cos(2 * j * xi0) * sinh(2 * j * et0);
      }
      return [FE + k0 * A * et, FN + k0 * A * xi];
    },
    inv(E, N) {
      let xi = (N - FN) / (k0 * A);
      let et = (E - FE) / (k0 * A);
      const xi0 = xi;
      const et0 = et;
      for (let j = 1; j <= 3; j++) {
        xi -= be[j - 1] * Math.sin(2 * j * xi0) * cosh(2 * j * et0);
        et -= be[j - 1] * Math.cos(2 * j * xi0) * sinh(2 * j * et0);
      }
      const chi = Math.asin(Math.sin(xi) / cosh(et));
      let p = chi;
      for (let j = 1; j <= 3; j++) {
        p += de[j - 1] * Math.sin(2 * j * chi);
      }
      return [p * R2D, lon0 + Math.atan2(sinh(et), Math.cos(xi)) * R2D];
    }
  };
}

/**
 * Cassini-Soldner projection with configurable origin and false origin.
 */
export function cassMake(lat0, lon0, FE = 0, FN = 0) {
  const c0 = 1 - e2 / 4 - (3 * e2 * e2) / 64 - (5 * e2 ** 3) / 256;
  const M = (p) =>
    A_ *
    (c0 * p -
      ((3 * e2) / 8 + (3 * e2 * e2) / 32 + (45 * e2 ** 3) / 1024) * Math.sin(2 * p) +
      ((15 * e2 * e2) / 256 + (45 * e2 ** 3) / 1024) * Math.sin(4 * p) -
      ((35 * e2 ** 3) / 3072) * Math.sin(6 * p));
  const M0 = M(lat0 * D2R);
  const e1 = (1 - Math.sqrt(1 - e2)) / (1 + Math.sqrt(1 - e2));

  return {
    fwd(lat, lon) {
      const p = lat * D2R;
      const s = Math.sin(p);
      const c = Math.cos(p);
      const T = Math.tan(p) ** 2;
      const C = (e2 * c * c) / (1 - e2);
      const nu = A_ / Math.sqrt(1 - e2 * s * s);
      const Aa = (lon - lon0) * D2R * c;
      return [
        FE + nu * (Aa - (T * Aa ** 3) / 6 - ((8 - T + 8 * C) * T * Aa ** 5) / 120),
        FN + M(p) - M0 + nu * Math.tan(p) * ((Aa * Aa) / 2 + ((5 - T + 6 * C) * Aa ** 4) / 24)
      ];
    },
    inv(E, N) {
      const mu = (M0 + N - FN) / (A_ * c0);
      const p1 =
        mu +
        ((3 * e1) / 2 - (27 * e1 ** 3) / 32) * Math.sin(2 * mu) +
        ((21 * e1 * e1) / 16 - (55 * e1 ** 4) / 32) * Math.sin(4 * mu) +
        ((151 * e1 ** 3) / 96) * Math.sin(6 * mu) +
        ((1097 * e1 ** 4) / 512) * Math.sin(8 * mu);
      const s = Math.sin(p1);
      const T1 = Math.tan(p1) ** 2;
      const nu = A_ / Math.sqrt(1 - e2 * s * s);
      const rho = (A_ * (1 - e2)) / Math.pow(1 - e2 * s * s, 1.5);
      const d = (E - FE) / nu;
      const p = p1 - ((nu * Math.tan(p1)) / rho) * ((d * d) / 2 - ((1 + 3 * T1) * d ** 4) / 24);
      return [p * R2D, lon0 + ((d - (T1 * d ** 3) / 3 + ((1 + 3 * T1) * T1 * d ** 5) / 15) / Math.cos(p1)) * R2D];
    }
  };
}

/**
 * Hotine Oblique Mercator, Variant A (RSO / BRSO) on any ellipsoid (defaults to GRS80).
 */
export function hotMake(latc, lonc, azi, grid, k0, FE, FN, ell = GRS80) {
  const { a: A_, e2, e } = ell;
  const pc = latc * D2R;
  const ac = azi * D2R;
  const gc = grid * D2R;
  const sc = Math.sin(pc);
  const cc = Math.cos(pc);
  const B = Math.sqrt(1 + (e2 * cc ** 4) / (1 - e2));
  const Aa = (A_ * B * k0 * Math.sqrt(1 - e2)) / (1 - e2 * sc * sc);
  const tf = (p) => Math.tan(Math.PI / 4 - p / 2) / Math.pow((1 - e * Math.sin(p)) / (1 + e * Math.sin(p)), e / 2);
  const t0 = tf(pc);
  let Dd = (B * Math.sqrt(1 - e2)) / (cc * Math.sqrt(1 - e2 * sc * sc));
  if (Dd * Dd < 1) Dd = 1;
  const F = Dd + Math.sqrt(Dd * Dd - 1) * Math.sign(pc);
  const H = F * Math.pow(t0, B);
  const G = (F - 1 / F) / 2;
  const g0 = Math.asin(Math.sin(ac) / Dd);
  const l0 = lonc * D2R - Math.asin(G * Math.tan(g0)) / B;
  const sg = Math.sin(g0);
  const cg = Math.cos(g0);

  return {
    fwd(lat, lon) {
      const p = lat * D2R;
      const Q = H / Math.pow(tf(p), B);
      const S = (Q - 1 / Q) / 2;
      const T = (Q + 1 / Q) / 2;
      const dl = B * (lon * D2R - l0);
      const V = Math.sin(dl);
      const U = (-V * cg + S * sg) / T;
      const v = (Aa * Math.log((1 - U) / (1 + U))) / (2 * B);
      const u = (Aa * Math.atan2(S * cg + V * sg, Math.cos(dl))) / B;
      return [v * Math.cos(gc) + u * Math.sin(gc) + FE, u * Math.cos(gc) - v * Math.sin(gc) + FN];
    },
    inv(E, N) {
      const x = E - FE;
      const y = N - FN;
      const v = x * Math.cos(gc) - y * Math.sin(gc);
      const u = y * Math.cos(gc) + x * Math.sin(gc);
      const Q = Math.exp((-B * v) / Aa);
      const S = (Q - 1 / Q) / 2;
      const T = (Q + 1 / Q) / 2;
      const V = Math.sin((B * u) / Aa);
      const U = (V * cg + S * sg) / T;
      const t = Math.pow(H / Math.sqrt((1 + U) / (1 - U)), 1 / B);
      const chi = Math.PI / 2 - 2 * Math.atan(t);
      const e4 = e2 * e2;
      const e6 = e4 * e2;
      const e8 = e4 * e4;
      const p =
        chi +
        Math.sin(2 * chi) * (e2 / 2 + (5 * e4) / 24 + e6 / 12 + (13 * e8) / 360) +
        Math.sin(4 * chi) * ((7 * e4) / 48 + (29 * e6) / 240 + (811 * e8) / 11520) +
        Math.sin(6 * chi) * ((7 * e6) / 120 + (81 * e8) / 1120) +
        Math.sin(8 * chi) * ((4279 * e8) / 161280);
      const l = l0 - Math.atan2(S * cg - V * sg, Math.cos((B * u) / Aa)) / B;
      return [p * R2D, l * R2D];
    }
  };
}
