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

const AS2R = Math.PI / (180 * 3600);

/**
 * JUPEM PKPUP 3/2021 Eq 3.2.2 7-parameter Bursa-Wolf datum transformation factory.
 * params = [dX (m), dY (m), dZ (m), Rx (arcsec), Ry (arcsec), Rz (arcsec), dL (ppm)]
 * dir = "toGdm" (params map local -> GDM2000) or "fromGdm" (params map GDM2000 -> local).
 * Uses exact 3x3 matrix inversion for the reverse direction so round-trip error is 0.000 mm.
 */
export function makeBursaWolf7([dX, dY, dZ, rxAs, ryAs, rzAs, dLppm], localEll, geocentricEll = GRS80, dir = "toGdm") {
  const rx = rxAs * AS2R;
  const ry = ryAs * AS2R;
  const rz = rzAs * AS2R;
  const s = 1 + dLppm * 1e-6;
  const M = [
    [s, rz, -ry],
    [-rz, s, rx],
    [ry, -rx, s]
  ];
  const det =
    M[0][0] * (M[1][1] * M[2][2] - M[1][2] * M[2][1]) -
    M[0][1] * (M[1][0] * M[2][2] - M[1][2] * M[2][0]) +
    M[0][2] * (M[1][0] * M[2][1] - M[1][1] * M[2][0]);
  const invM = [
    [(M[1][1] * M[2][2] - M[1][2] * M[2][1]) / det, (M[0][2] * M[2][1] - M[0][1] * M[2][2]) / det, (M[0][1] * M[1][2] - M[0][2] * M[1][1]) / det],
    [(M[1][2] * M[2][0] - M[1][0] * M[2][2]) / det, (M[0][0] * M[2][2] - M[0][2] * M[2][0]) / det, (M[0][2] * M[1][0] - M[0][0] * M[1][2]) / det],
    [(M[1][0] * M[2][1] - M[1][1] * M[2][0]) / det, (M[0][1] * M[2][0] - M[0][0] * M[2][1]) / det, (M[0][0] * M[1][1] - M[0][1] * M[1][0]) / det]
  ];

  const fwdVec = ([X, Y, Z]) => [
    dX + M[0][0] * X + M[0][1] * Y + M[0][2] * Z,
    dY + M[1][0] * X + M[1][1] * Y + M[1][2] * Z,
    dZ + M[2][0] * X + M[2][1] * Y + M[2][2] * Z
  ];
  const invVec = ([X, Y, Z]) => {
    const uX = X - dX, uY = Y - dY, uZ = Z - dZ;
    return [
      invM[0][0] * uX + invM[0][1] * uY + invM[0][2] * uZ,
      invM[1][0] * uX + invM[1][1] * uY + invM[1][2] * uZ,
      invM[2][0] * uX + invM[2][1] * uY + invM[2][2] * uZ
    ];
  };

  return {
    toGdm(lat, lon, h = 0) {
      const v = geodeticToCartesian(lat, lon, h, localEll);
      const [Xg, Yg, Zg] = dir === "toGdm" ? fwdVec(v) : invVec(v);
      return cartesianToGeodetic(Xg, Yg, Zg, geocentricEll);
    },
    fromGdm(lat, lon, h = 0) {
      const v = geodeticToCartesian(lat, lon, h, geocentricEll);
      const [Xl, Yl, Zl] = dir === "fromGdm" ? fwdVec(v) : invVec(v);
      return cartesianToGeodetic(Xl, Yl, Zl, localEll);
    }
  };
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
