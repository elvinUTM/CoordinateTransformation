// Ellipsoid parameters, 3D geocentric conversions, Helmert datum shifts, and elevation scale factors.

export const D2R = Math.PI / 180;
export const R2D = 180 / Math.PI;

function makeEllipsoid(a, invF) {
  const f = 1 / invF;
  const e2 = f * (2 - f);
  return { a, f, invF, e2, e: Math.sqrt(e2) };
}

export const GRS80 = makeEllipsoid(6378137, 298.257222101);
export const WGS84 = makeEllipsoid(6378137, 298.257223563);
export const EVEREST_1830_MOD = makeEllipsoid(6377304.063, 300.8017); // Kertau 1948 (evrst69)
export const EVEREST_1830_SS = makeEllipsoid(6377298.556, 300.8017);  // Timbalai 1948 (evrstSS)

/**
 * Convert geodetic (lat, lon in deg, h in m) to 3D geocentric Cartesian [X, Y, Z] in m.
 */
export function geodeticToCartesian(lat, lon, h = 0, ell = GRS80) {
  const p = lat * D2R;
  const l = lon * D2R;
  const sp = Math.sin(p);
  const cp = Math.cos(p);
  const nu = ell.a / Math.sqrt(1 - ell.e2 * sp * sp);
  return [
    (nu + h) * cp * Math.cos(l),
    (nu + h) * cp * Math.sin(l),
    (nu * (1 - ell.e2) + h) * sp
  ];
}

/**
 * Convert 3D geocentric Cartesian [X, Y, Z] in m to geodetic [lat, lon, h] (deg, deg, m).
 */
export function cartesianToGeodetic(X, Y, Z, ell = GRS80) {
  const p = Math.hypot(X, Y);
  const lon = Math.atan2(Y, X);
  let lat = Math.atan2(Z, p * (1 - ell.e2));
  for (let i = 0; i < 8; i++) {
    const sp = Math.sin(lat);
    const nu = ell.a / Math.sqrt(1 - ell.e2 * sp * sp);
    lat = Math.atan2(Z + ell.e2 * nu * sp, p);
  }
  const sp = Math.sin(lat);
  const cp = Math.cos(lat);
  const nu = ell.a / Math.sqrt(1 - ell.e2 * sp * sp);
  const h = Math.abs(cp) > 1e-10 ? p / cp - nu : Math.abs(Z) / Math.abs(sp) - nu * (1 - ell.e2);
  return [lat * R2D, lon * R2D, h];
}

/**
 * Apply 3-parameter geocentric translation [dX, dY, dZ] from source ellipsoid to target ellipsoid.
 */
export function shiftDatum3(lat, lon, h, srcEll, dstEll, [dX, dY, dZ]) {
  const [X, Y, Z] = geodeticToCartesian(lat, lon, h, srcEll);
  return cartesianToGeodetic(X + dX, Y + dY, Z + dZ, dstEll);
}

/**
 * Mean radius of curvature R_alpha = sqrt(rho * nu) at latitude (deg) on GRS80.
 */
export function meanRadius(lat, ell = GRS80) {
  const sp = Math.sin(lat * D2R);
  const w2 = 1 - ell.e2 * sp * sp;
  const nu = ell.a / Math.sqrt(w2);
  const rho = (ell.a * (1 - ell.e2)) / Math.pow(w2, 1.5);
  return Math.sqrt(rho * nu);
}

/**
 * Elevation (height) scale factor k_h = R / (R + h).
 */
export function elevationFactor(lat, h = 0, ell = GRS80) {
  const R = meanRadius(lat, ell);
  return R / (R + (h || 0));
}
