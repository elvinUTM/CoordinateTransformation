// Pure solar ephemeris & JUPEM Cerapan Matahari engine.
// Zero duplicate CRS code — callers inject { lat, lon, h, gridBS, gammaDeg } from MyTransform Pro.

import { D2R, R2D, meanRadius } from "./ellipsoid.js";

export function dmsStr(dd, pad = 3) {
  const s = dd < 0 ? "-" : "";
  const abs = Math.abs(dd);
  let d = Math.floor(abs);
  let m = Math.floor((abs - d) * 60);
  let sec = Math.round(((abs - d) * 60 - m) * 60);
  if (sec === 60) { sec = 0; m++; }
  if (m === 60) { m = 0; d++; }
  return `${s}${String(d).padStart(pad, "0")}°${String(m).padStart(2, "0")}'${String(sec).padStart(2, "0")}"`;
}

export function parseDmmss(v) {
  if (typeof v === "string") {
    const s = v.trim();
    if (/[°'′"″\s]/.test(s)) {
      const m = s.match(/^([+-]?)\s*(\d+(?:\.\d+)?)\D+(\d+(?:\.\d+)?)(?:\D+(\d+(?:\.\d+)?))?/);
      if (m) {
        const sg = m[1] === "-" ? -1 : 1;
        return sg * (parseFloat(m[2]) + parseFloat(m[3]) / 60 + (m[4] ? parseFloat(m[4]) / 3600 : 0));
      }
    }
  }
  const num = parseFloat(v);
  if (!Number.isFinite(num)) return NaN;
  const s = Math.sign(num) || 1;
  const abs = Math.abs(num);
  const d = Math.floor(abs);
  const r = Math.round((abs - d) * 10000);
  return s * (d + Math.floor(r / 100) / 60 + (r % 100) / 3600);
}

export function parseTime(v) {
  if (typeof v === "string" && v.includes(":")) {
    const p = v.trim().split(":").map(Number);
    return p[0] + (p[1] || 0) / 60 + (p[2] || 0) / 3600;
  }
  return parseDmmss(v);
}

export function formatTimeColon(h) {
  const norm = ((h % 24) + 24) % 24;
  let tot = Math.round(norm * 3600) % 86400;
  const hh = Math.floor(tot / 3600);
  tot -= hh * 3600;
  const mm = Math.floor(tot / 60);
  const ss = tot - mm * 60;
  return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}:${String(ss).padStart(2, "0")}`;
}

export function angleDiff(a, b) {
  return (((a - b + 180) % 360) + 360) % 360 - 180;
}

export function meanAngle(arr) {
  const ref = arr[0];
  let sum = 0;
  for (const a of arr) sum += angleDiff(a, ref);
  return (((ref + sum / arr.length) % 360) + 360) % 360;
}

/**
 * Standard barometric pressure (hPa) from station elevation (m).
 */
export function pressureFromElevation(elevation = 0) {
  const h = Number.isFinite(elevation) ? elevation : 0;
  return 1013.25 * Math.pow(1 - 2.25577e-5 * h, 5.25588);
}

export function julianDay(y, m, d, hUT) {
  if (m <= 2) { y--; m += 12; }
  const Aa = Math.floor(y / 100);
  const B = 2 - Aa + Math.floor(Aa / 4);
  return Math.floor(365.25 * (y + 4716)) + Math.floor(30.6001 * (m + 1)) + d + B - 1524.5 + hUT / 24;
}

/**
 * JUPEM atmospheric correction (refraction - parallax) in degrees.
 */
export function jupemBiasan(altDeg, P = 1010, Tc = 30, Rau = 1) {
  const h = Math.max(altDeg, 1) * D2R;
  const r = (52.5 / Math.tan(h)) * (P / 1010) * (303 / (273 + Tc));
  const p = (8.794 / Rau) * Math.cos(h);
  return (r - p) / 3600;
}

/**
 * NOAA solar position at (lat, lon) in degrees, UTC date/time.
 */
export function sunPos(lat, lon, y, mo, d, hUT, P = 1010, Tc = 30) {
  const T = (julianDay(y, mo, d, hUT) - 2451545) / 36525;
  const L0 = ((280.46646 + T * (36000.76983 + T * 3.032e-4)) % 360 + 360) % 360;
  const M = 357.52911 + T * (35999.05029 - 1.537e-4 * T);
  const e = 0.016708634 - T * (4.2037e-5 + 1.267e-7 * T);
  const Mr = M * D2R;
  const C =
    Math.sin(Mr) * (1.914602 - T * (0.004817 + 1.4e-5 * T)) +
    Math.sin(2 * Mr) * (0.019993 - 1.01e-4 * T) +
    Math.sin(3 * Mr) * 2.89e-4;
  const trueLong = L0 + C;
  const nu = M + C;
  const Rau = (1.000001018 * (1 - e * e)) / (1 + e * Math.cos(nu * D2R));
  const omega = 125.04 - 1934.136 * T;
  const appLong = trueLong - 0.00569 - 0.00478 * Math.sin(omega * D2R);
  const eps0 = 23 + (26 + (21.448 - T * (46.815 + T * (5.9e-4 - T * 1.813e-3))) / 60) / 60;
  const eps = eps0 + 0.00256 * Math.cos(omega * D2R);
  const decl = Math.asin(Math.sin(eps * D2R) * Math.sin(appLong * D2R)) * R2D;
  const y2 = Math.tan((eps * D2R) / 2) ** 2;
  const L0r = L0 * D2R;
  const eot =
    4 *
    R2D *
    (y2 * Math.sin(2 * L0r) -
      2 * e * Math.sin(Mr) +
      4 * e * y2 * Math.sin(Mr) * Math.cos(2 * L0r) -
      0.5 * y2 * y2 * Math.sin(4 * L0r) -
      1.25 * e * e * Math.sin(2 * Mr));
  const tst = (((hUT * 60 + eot + 4 * lon) % 1440) + 1440) % 1440;
  const ha = tst / 4 - 180;
  const latr = lat * D2R;
  const dr = decl * D2R;
  const har = ha * D2R;
  let cosz = Math.sin(latr) * Math.sin(dr) + Math.cos(latr) * Math.cos(dr) * Math.cos(har);
  cosz = Math.min(1, Math.max(-1, cosz));
  const zen = Math.acos(cosz) * R2D;
  let az;
  const den = Math.cos(latr) * Math.sin(zen * D2R);
  if (Math.abs(den) > 1e-3) {
    let c = (Math.sin(latr) * cosz - Math.sin(dr)) / den;
    c = Math.min(1, Math.max(-1, c));
    az = 180 - Math.acos(c) * R2D;
    if (ha > 0) az = -az;
    az = ((az % 360) + 360) % 360;
  } else {
    az = lat > 0 ? 180 : 0;
  }
  const elTrue = 90 - zen;
  const h1 = elTrue + jupemBiasan(Math.max(elTrue, 3), P, Tc, Rau);
  const elApp = elTrue + jupemBiasan(Math.max(h1, 3), P, Tc, Rau);
  const sd = 959.63 / Rau / 3600;
  return { az, alt: elApp, trueAlt: elTrue, zen: 90 - elApp, decl, sd, ha, Rau };
}

export function altAzimuth(lat, dec, hAdj, isAfternoon = false) {
  const phi = lat * D2R;
  const d = dec * D2R;
  const h = hAdj * D2R;
  let c = (Math.sin(d) - Math.sin(phi) * Math.sin(h)) / (Math.cos(phi) * Math.cos(h));
  c = Math.min(1, Math.max(-1, c));
  const az = Math.acos(c) * R2D;
  return isAfternoon ? (360 - az) % 360 : az;
}

export function purataTR(openS, closeS) {
  const o = ((parseDmmss(openS) % 360) + 360) % 360;
  if (closeS === undefined || closeS === null || closeS === "") return o;
  const c = ((parseDmmss(closeS) % 360) + 360) % 360;
  const sameFace = Math.abs(angleDiff(c, o)) < 90;
  const cb = sameFace ? c : (((c - 180) % 360) + 360) % 360;
  return meanAngle([o, cb]);
}

function localToUTC(Y, Mo, Dd, localHour, utcOffset) {
  let hUT = localHour - utcOffset;
  let y = Y, mo = Mo, dd = Dd;
  if (hUT < 0) {
    hUT += 24;
    const dt = new Date(Date.UTC(Y, Mo - 1, Dd));
    dt.setUTCDate(dt.getUTCDate() - 1);
    y = dt.getUTCFullYear(); mo = dt.getUTCMonth() + 1; dd = dt.getUTCDate();
  } else if (hUT >= 24) {
    hUT -= 24;
    const dt = new Date(Date.UTC(Y, Mo - 1, Dd));
    dt.setUTCDate(dt.getUTCDate() + 1);
    y = dt.getUTCFullYear(); mo = dt.getUTCMonth() + 1; dd = dt.getUTCDate();
  }
  return { y, mo, dd, hUT };
}

/**
 * Compute Sun position at a local date/time using station { lat, lon, h, gammaDeg }.
 */
export function sunAtLocal({ lat, lon, h = 0, gammaDeg = 0, date, localHour, utcOffset = 8, temperature = 30, pressure = null }) {
  const [Y, Mo, Dd] = date.split("-").map(Number);
  const P = pressure != null && Number.isFinite(pressure) ? pressure : pressureFromElevation(h);
  const utc = localToUTC(Y, Mo, Dd, localHour, utcOffset);
  const p = sunPos(lat, lon, utc.y, utc.mo, utc.dd, utc.hUT, P, temperature);
  const gridBearing = (((p.az - gammaDeg) % 360) + 360) % 360;
  return { ...p, gridBearing, pressure: P };
}

/**
 * Compute destination [lat, lon] at distance (m) and true bearing (deg) using spherical approx (for map Sun ray).
 */
export function destinationPoint(lat, lon, bearingDeg, distM = 1500) {
  const R = 6371008.8;
  const ang = distM / R;
  const brg = bearingDeg * D2R;
  const p1 = lat * D2R;
  const l1 = lon * D2R;
  const p2 = Math.asin(Math.sin(p1) * Math.cos(ang) + Math.cos(p1) * Math.sin(ang) * Math.cos(brg));
  const l2 = l1 + Math.atan2(Math.sin(brg) * Math.sin(ang) * Math.cos(p1), Math.cos(ang) - Math.sin(p1) * Math.sin(p2));
  return { lat: p2 * R2D, lon: l2 * R2D };
}

/**
 * Generate a 4-pointing (FL O+, FL +O, FR +O, FR O+) Cerapan Matahari prediction schedule.
 */
export function predictObservation({
  lat, lon, h = 0, gammaDeg = 0, gridBS = 0,
  circleOnBacksight = "0.0000",
  date, startTime = "08:30", utcOffset = 8,
  intervalMin = 1, temperature = 30, pressure = null
}) {
  const [Y, Mo, Dd] = date.split("-").map(Number);
  const h0 = typeof startTime === "number" ? startTime : parseTime(startTime);
  const trSet = ((parseDmmss(circleOnBacksight) % 360) + 360) % 360;
  const P = pressure != null && Number.isFinite(pressure) ? pressure : pressureFromElevation(h);

  const seq = [
    { face: "FL", limb: +1, tag: "O+ right" },
    { face: "FL", limb: -1, tag: "+O left" },
    { face: "FR", limb: -1, tag: "+O left" },
    { face: "FR", limb: +1, tag: "O+ right" }
  ];

  const pointings = [];
  const azList = [];
  let decl = 0, sd = 0;

  seq.forEach((s, i) => {
    const lm = h0 + (i * intervalMin) / 60;
    const utc = localToUTC(Y, Mo, Dd, lm, utcOffset);
    const p = sunPos(lat, lon, utc.y, utc.mo, utc.dd, utc.hUT, P, temperature);
    azList.push(p.az);
    decl = p.decl;
    sd = p.sd;
    const sunGrid = (((p.az - gammaDeg) % 360) + 360) % 360;
    const centre = (((trSet + sunGrid - gridBS) % 360) + 360) % 360;
    const dH = (s.limb * p.sd) / Math.cos(p.alt * D2R);
    let hz = (((centre + dH) % 360) + 360) % 360;
    let vt = p.zen;
    if (s.face === "FR") {
      hz = (hz + 180) % 360;
      vt = 360 - p.zen;
    }
    pointings.push({
      face: s.face,
      limb: s.limb,
      tag: s.tag,
      localHour: lm,
      timeStr: formatTimeColon(lm),
      horizontal: hz,
      vertical: vt,
      azimuth: p.az,
      gridBearing: sunGrid,
      altitude: p.alt
    });
  });

  const u0 = localToUTC(Y, Mo, Dd, h0, utcOffset);
  const pa = sunPos(lat, lon, u0.y, u0.mo, u0.dd, u0.hUT, P, temperature);
  const pb = sunPos(lat, lon, u0.y, u0.mo, u0.dd, u0.hUT + 1 / 3600, P, temperature);
  const azRate = Math.abs(angleDiff(pb.az, pa.az) * 3600);

  return { lat, lon, decl, sd, gridBS, gammaDeg, trSet, pressure: P, meanAzimuth: meanAngle(azList), azRate, pointings };
}

/**
 * Scan the day (07:00 - 18:30 local) every stepMin minutes and return optimal observation windows (15° - 35° alt).
 */
export function scanObservationWindows({ lat, lon, h = 0, gammaDeg = 0, date, utcOffset = 8, stepMin = 15 }) {
  const rows = [];
  for (let mins = 7 * 60; mins <= 18.5 * 60; mins += stepMin) {
    const localHour = mins / 60;
    const s = sunAtLocal({ lat, lon, h, gammaDeg, date, localHour, utcOffset });
    const ideal = s.alt >= 15 && s.alt <= 35;
    rows.push({
      localHour,
      timeStr: formatTimeColon(localHour).slice(0, 5),
      az: s.az,
      gridBearing: s.gridBearing,
      alt: s.alt,
      ideal
    });
  }
  return rows;
}

/**
 * Pure terrain obstruction check along a Sun azimuth ray with Earth curvature + 4/3 refraction.
 * Returns { blocked, marginDeg, maxBlockAngleDeg, blockDistM }.
 */
export function evaluateSunObstruction({ altDeg, stationLat, stationH = 0, elevations, rayDistM = 2500 }) {
  const h0 = stationH !== 0 ? stationH : elevations[0];
  const R_eff = meanRadius(stationLat) * (7 / 6);
  let maxBlockAngleDeg = -90;
  let blockDistM = 0;

  for (let i = 1; i < elevations.length; i++) {
    const d = (i / (elevations.length - 1)) * rayDistM;
    const curv = (d * d) / (2 * R_eff);
    const terrAngle = Math.atan2(elevations[i] - h0 - curv, d) * R2D;
    if (terrAngle > maxBlockAngleDeg) {
      maxBlockAngleDeg = terrAngle;
      blockDistM = d;
    }
  }
  const marginDeg = altDeg - maxBlockAngleDeg;
  return {
    blocked: marginDeg < 0,
    marginDeg,
    maxBlockAngleDeg,
    blockDistM
  };
}

/**
 * Reduce a single Cerapan Matahari observation set using station { lat, lon, h, gammaDeg }.
 */
export function reduceSet({
  name = "SET 1",
  lat, lon, h = 0, gammaDeg = 0,
  utcOffset = 8, date,
  trOpen, trClose = "", declination = "",
  pointings, temperature = 30, pressure = null,
  almanakLookup = null
}) {
  const [Y, Mo, Dd] = date.split("-").map(Number);
  const tirusan = -gammaDeg;
  const P = pressure != null && Number.isFinite(pressure) ? pressure : pressureFromElevation(h);

  const hzL = [], altL = [], tL = [], frL = [];
  for (const pt of pointings) {
    if (!pt || pt.time === "" || pt.horizontal === "" || pt.vertical === "") continue;
    const tt = typeof pt.time === "number" ? pt.time : parseTime(pt.time);
    if (Number.isNaN(tt)) throw new Error(`Invalid time "${pt.time}" in ${name}.`);
    tL.push(tt);
    const isFR = pt.face ? String(pt.face).toUpperCase() === "FR" : Boolean(pt.isFR);
    frL.push(isFR);
    let hz = typeof pt.horizontal === "number" ? pt.horizontal : parseDmmss(pt.horizontal);
    if (Number.isNaN(hz)) throw new Error(`Invalid horizontal reading "${pt.horizontal}" in ${name}.`);
    hz = isFR ? (((hz - 180) % 360) + 360) % 360 : ((hz % 360) + 360) % 360;
    hzL.push(hz);
    const vt = typeof pt.vertical === "number" ? pt.vertical : parseDmmss(pt.vertical);
    if (Number.isNaN(vt)) throw new Error(`Invalid vertical reading "${pt.vertical}" in ${name}.`);
    const zen = isFR ? 360 - vt : vt;
    altL.push(90 - zen);
  }
  if (!hzL.length) return null;

  const meanT = tL.reduce((a, b) => a + b, 0) / tL.length;
  const meanUT = meanT - utcOffset;
  const meanHz = meanAngle(hzL);
  const meanAlt = altL.reduce((a, b) => a + b, 0) / altL.length;

  let dec, decSrc;
  if (declination !== "" && declination !== null && declination !== undefined) {
    dec = typeof declination === "number" ? declination : parseDmmss(declination);
    decSrc = "manual";
  } else {
    const ad = typeof almanakLookup === "function" ? almanakLookup(Y, Mo, Dd, meanT) : null;
    if (ad != null) {
      dec = ad;
      decSrc = `Almanak ${Y}`;
    } else {
      dec = sunPos(lat, lon, Y, Mo, Dd, meanUT, P, temperature).decl;
      decSrc = "NOAA";
    }
  }

  const biasan = jupemBiasan(meanAlt, P, temperature, 1);
  const altAdj = meanAlt - biasan;

  const e0 = sunPos(lat, lon, Y, Mo, Dd, meanUT, P, temperature);
  const e1 = sunPos(lat, lon, Y, Mo, Dd, meanUT + 30 / 3600, P, temperature);
  const az = altAzimuth(lat, dec, altAdj, e0.ha > 0);

  const altRate = ((e1.alt - e0.alt) * 3600) / 30;
  const clockSec = altRate !== 0 ? ((meanAlt - e0.alt) * 3600) / altRate : 0;

  const flA = [], frA = [];
  for (let i = 0; i < altL.length; i++) {
    const adj = altL[i] - ((tL[i] - meanT) * 3600 * altRate) / 3600;
    (frL[i] ? frA : flA).push(adj);
  }
  const idx =
    flA.length && frA.length
      ? (flA.reduce((a, b) => a + b, 0) / flA.length - frA.reduce((a, b) => a + b, 0) / frA.length) / 2
      : 0;

  const pTR = purataTR(trOpen, trClose);
  const trTrue = (((pTR + az - meanHz) % 360) + 360) % 360;
  const grid = (((trTrue + tirusan) % 360) + 360) % 360;

  return { name, lat, lon, tirusan, pressure: P, meanT, meanUT, meanHz, pTR, meanAlt, biasan, altAdj, dec, decSrc, az, trTrue, grid, clockSec, idx };
}

/**
 * Pure comparison of 1 or 2 reduced solar sets against optional RO target bearing.
 * Returns { meanGrid, spreadSec, hasSpread, pass, miscloseSec }.
 */
export function evaluateSolarSets(results, roTarget = null, toleranceSec = 20) {
  if (!Array.isArray(results) || results.length === 0) return null;
  const meanGrid = meanAngle(results.map((r) => r.grid));
  const hasSpread = results.length >= 2;
  const spreadSec = hasSpread ? Math.abs(angleDiff(results[0].grid, results[1].grid)) * 3600 : 0;
  const pass = hasSpread ? spreadSec <= toleranceSec : true;
  const miscloseSec = Number.isFinite(roTarget) ? angleDiff(meanGrid, roTarget) * 3600 : null;
  return { meanGrid, spreadSec, hasSpread, pass, miscloseSec };
}

/**
 * Pure RO (backsight) bearing & distance resolver from Station and RO coordinates.
 * Works for both projected grids (E/N) and geographic CRS (Lon/Lat) via injected inverseFn & vincentyFn.
 */
export function computeROBearing({
  isGeo = false,
  lat,
  lon,
  sE,
  sN,
  rE,
  rN,
  h = 0,
  crsId = "rso",
  ctx = {},
  inverseFn,
  vincentyFn
}) {
  if (!Number.isFinite(rE) || !Number.isFinite(rN)) return null;
  if (isGeo) {
    const roLat = rN;
    const roLon = rE;
    const v = vincentyFn(lat, lon, roLat, roLon);
    if (!Number.isFinite(v?.fwdAzimuth)) return null;
    return { ro: { lat: roLat, lon: roLon }, roDistM: v.distance, gridBS: v.fwdAzimuth };
  }
  if (!Number.isFinite(sE) || !Number.isFinite(sN)) return null;
  const rr = inverseFn(crsId, rE, rN, h, ctx);
  const dE = rE - sE;
  const dN = rN - sN;
  const roDistM = Math.hypot(dE, dN);
  if (roDistM < 1e-6) return null;
  const gridBS = ((Math.atan2(dE, dN) * 180) / Math.PI + 360) % 360;
  return { ro: { lat: rr[0], lon: rr[1] }, roDistM, gridBS };
}
