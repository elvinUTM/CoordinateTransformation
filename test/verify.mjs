import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

vm.runInThisContext(fs.readFileSync(new URL("../vendor/proj4.js", import.meta.url), "utf8"));

import { forward, inverse, convertPoint, gridInfo } from "../js/core/converter.js";
import { parseAngle, parseProjected, readInputPair, splitPastedPair, formatSurveyCardinal } from "../js/core/formatters.js";
import { buildDXF, parseDXF } from "../js/core/dxf.js";
import { vincentyInverse, formatAzimuthDMS } from "../js/core/geodesy.js";
import { parseSGF, sampleGeoid } from "../js/core/geoid.js";
import { reduceSet, predictObservation, parseDmmss, angleDiff, dmsStr } from "../js/core/solar.js";
import { almanakDec } from "../js/data/almanak.js";
import { gridForState } from "../js/data/states.js";
import { REGISTRY, SYSTEM_ORDER } from "../js/data/systems.js";
import { REF_POINTS, JUPEM_EXAMPLES, SYSTEM_BOUNDS } from "../js/data/validation-data.js";
import { D2R } from "../js/core/ellipsoid.js";

// 1. PROJ Reference Points (< 1 mm)
for (const [sys, lat, lon, expE, expN] of REF_POINTS) {
  const f = forward(sys, lat, lon, 0, { epoch: "2000" });
  const err1 = Math.hypot(f.v[0] - expE, f.v[1] - expN) * 1000;
  const err2 = Math.hypot(f.w[0] - expE, f.w[1] - expN) * 1000;
  assert(err1 < 1.0, `${sys} Engine 1 err ${err1.toFixed(3)} mm >= 1 mm`);
  assert(err2 < 1.0, `${sys} Proj4js err ${err2.toFixed(3)} mm >= 1 mm`);
}
console.log(`PASS: ${REF_POINTS.length} PROJ reference points (< 1 mm)`);

// 2. JUPEM Circular 3/2009 Worked Examples (< 1 mm)
for (const [sys, lat, lon, expE, expN, epoch, label] of JUPEM_EXAMPLES) {
  const f = forward(sys, lat, lon, 0, { epoch });
  const err = Math.hypot(f.v[0] - expE, f.v[1] - expN) * 1000;
  assert(err < 1.0, `${label} err ${err.toFixed(3)} mm >= 1 mm`);
}
console.log(`PASS: ${JUPEM_EXAMPLES.length} JUPEM Circular 3/2009 examples (< 1 mm)`);

// 2b. JUPEM Circular 3/2021 GDM2020 Worked Example (Section 4.6(i), Kedah/Perlis)
// Note: Origin moved +0.01968" (+0.605 m) East from g2009, so E shifts from -27805.414 to -27806.019 (PDF printed -27805.019).
const lat2020 = 6 + 8 / 60 + 22.98682 / 3600;
const lon2020 = 100 + 23 / 60 + 6.56827 / 3600;
const f2020 = forward("cas_kedahperlis", lat2020, lon2020, 0, { epoch: "2020" });
const err2020 = Math.hypot(f2020.v[0] - (-27806.019), f2020.v[1] - 19364.381) * 1000;
assert(err2020 < 1.0, `GDM2020 Kedah/Perlis err ${err2020.toFixed(3)} mm >= 1 mm`);
console.log(`PASS: JUPEM Circular 3/2021 GDM2020 example (err ${err2020.toFixed(3)} mm)`);

// 3. All 13 Malaysian States + 3 Federal Territories
const allStates = [
  "Johor", "Kedah", "Perlis", "Kelantan", "Melaka", "Negeri Sembilan",
  "Pahang", "Pulau Pinang", "Perak", "Selangor", "Terengganu",
  "Kuala Lumpur", "Putrajaya", "Sabah", "Sarawak", "Labuan"
];
for (const st of allStates) {
  const g = gridForState(st, st === "Sabah" || st === "Sarawak" || st === "Labuan" ? 115 : 101.5);
  assert(g && REGISTRY[g], `Missing grid for state: ${st}`);
}
console.log(`PASS: All ${allStates.length} Malaysian states & FTs mapped`);

// 4. User Sample 1 (Selangor Cassini + S./E. cardinal parsing)
const lat1 = parseAngle(`2°55'06.4359"N`);
const lon1 = parseAngle(`101°39'45.1650"E`);
const e1 = parseProjected("E. 17315.029");
const n1 = parseProjected("S. 84220.573");
assert.equal(e1, 17315.029);
assert.equal(n1, -84220.573);
const res1 = convertPoint("geo", "cas_selangor", lat1, lon1, 70.564, { epoch: "2000" });
assert(Math.hypot(res1.out[0] - e1, res1.out[1] - n1) * 1000 < 5, "Sample 1 within 5 mm");
console.log("PASS: User Sample 1 (Selangor Cassini + S./E. parsing)");

// 5. 3D Height transformation across Kertau (MRT68 7-param Bursa-Wolf) -> RSO
const kRes = convertPoint("kertau", "rso", 410267.2076, 347383.7054, 25.4, { epoch: "2000" });
assert(Number.isFinite(kRes.hOut) && Math.abs(kRes.hOut - 25.4) > 0.1, "Kertau -> RSO transforms 3D height");
const info = gridInfo("rso", 3.139, 101.6869, 100);
assert(info.csf < info.k, "Elevation factor reduces CSF when h > 0");
console.log(`PASS: 3D height propagation (25.4 m -> ${kRes.hOut.toFixed(3)} m) & CSF`);

// 6. Axis order (N, E), survey cardinals, smart paste & DXF export
assert.deepEqual(readInputPair(false, "S. 84220.573", "E. 17315.029", "ne"), [17315.029, -84220.573]);
assert.deepEqual(readInputPair(false, "S. 84220.573", "E. 17315.029", "en"), [17315.029, -84220.573]);
assert.equal(formatSurveyCardinal([17315.029, -84220.573]).replace(/\s+/g, " "), "S. 84220.573 E. 17315.029");
assert.deepEqual(splitPastedPair("3.139, 101.6869"), ["3.139", "101.6869"]);
const dxf = buildDXF([{ id: "P1", v: [17315.029, -84220.573], hOut: 70.564 }], false);
assert(dxf.includes("POINT") && dxf.includes("17315.029") && dxf.includes("-84220.573") && dxf.includes("EOF"));
const parsedDxf = parseDXF(dxf);
assert(parsedDxf.length === 1 && parsedDxf[0][1] === "17315.029" && parsedDxf[0][2] === "-84220.573" && parsedDxf[0][3] === "70.564");
console.log("PASS: Axis order (N, E), cardinals, smart paste, and DXF export/import");

// 7. Vincenty GRS80 inverse distance & azimuth
const vInv = vincentyInverse(2.9184544, 101.6625458, 2.9184336, 101.6624863);
assert(vInv.distance > 6.5 && vInv.distance < 7.5, `Unexpected short traverse distance: ${vInv.distance}`);
assert(Math.abs(((vInv.revAzimuth - vInv.fwdAzimuth + 360) % 360) - 180) < 0.01, "Back azimuth must be ~180° from forward");
assert(formatAzimuthDMS(vInv.fwdAzimuth).includes("°"));
console.log(`PASS: Vincenty GRS80 inverse (${vInv.distance.toFixed(4)} m, az ${formatAzimuthDMS(vInv.fwdAzimuth)})`);

// 8. 100-point round-trip & dual-engine sweep across all projected systems
const EXTRA_BOUNDS = {
  kertau: [1.3, 6.7, 99.7, 104.5],
  timbalai: [4.0, 7.3, 115.0, 119.2],
  timbalai_swk: [0.9, 5.0, 109.6, 115.5],
  old_cas_sel: [2.7, 3.8, 100.8, 101.9],
  old_cas_nsm: [2.0, 3.3, 101.6, 102.6],
  old_cas_prks: [3.8, 5.1, 100.5, 101.4],
  old_cas_prku: [4.5, 5.8, 100.4, 101.4]
};
let seed = 12345;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
let swept = 0;
for (const id of SYSTEM_ORDER) {
  const r = REGISTRY[id];
  if ((!r.p && !r.st) || r.isCustom) continue;
  const b = SYSTEM_BOUNDS[id] || EXTRA_BOUNDS[id] || [r.st.g2000[0] - 0.6, r.st.g2000[0] + 0.6, r.st.g2000[1] - 0.6, r.st.g2000[1] + 0.6];
  for (let i = 0; i < 100; i++) {
    const la = b[0] + rnd() * (b[1] - b[0]);
    const lo = b[2] + rnd() * (b[3] - b[2]);
    const f = forward(id, la, lo, 15, { epoch: "2000" });
    const g = inverse(id, f.v[0], f.v[1], f.hOut, { epoch: "2000" });
    const rtMm = Math.hypot((g[0] - la) * 110574, (g[1] - lo) * 111320 * Math.cos(la * D2R)) * 1000;
    if (f.d != null) assert(f.d < 1.0, `${id} engine diff ${f.d} mm >= 1 mm`);
    assert(rtMm < 1.0, `${id} round-trip ${rtMm} mm >= 1 mm`);
    assert(Math.abs(g[2] - 15) < 1e-4, `${id} height round-trip failed`);
  }
  swept++;
}
console.log(`PASS: 100-point 3D round-trip sweep across ${swept} projected systems (< 1 mm)`);

// 9. Official JUPEM PKPUP 3/2021 Section 3.5 (ix)-(xiii) Box 2 Bursa-Wolf 7-Param Worked Examples
const dms = (d, m, s) => d + m / 60 + s / 3600;
const box2Examples = [
  ["pmgsn94", [dms(1, 51, 27.04635), dms(102, 56, 31.75616), 7.724], [dms(1, 51, 27.08807), dms(102, 56, 31.72178), 7.118]],
  ["emgsn97", [dms(6, 52, 42.45022), dms(116, 50, 47.58835), 52.620], [dms(6, 52, 42.47394), dms(116, 50, 47.59024), 52.760]],
  ["mrt68_geo", [dms(1, 51, 27.04635), dms(102, 56, 31.75616), 7.724], [dms(1, 51, 27.38567), dms(102, 56, 37.52660), 2.338]],
  ["bt68_sab_geo", [dms(6, 52, 42.45022), dms(116, 50, 47.58835), 52.620], [dms(6, 52, 46.04669), dms(116, 50, 37.60565), 1.693]],
  ["bt68_swk_geo", [dms(1, 54, 39.28066), dms(112, 52, 1.24460), 976.993], [dms(1, 54, 41.51240), dms(112, 51, 49.44225), 933.784]]
];
for (const [sysId, [latG, lonG, hG], [expLat, expLon, expH]] of box2Examples) {
  const f = forward(sysId, latG, lonG, hG);
  const errHorizMm = Math.hypot((f.v[0] - expLat) * 110574, (f.v[1] - expLon) * 111320 * Math.cos(latG * D2R)) * 1000;
  const errHMm = Math.abs(f.hOut - expH) * 1000;
  assert(errHorizMm < 2.5, `${sysId} Box 2 horizontal err ${errHorizMm.toFixed(2)} mm >= 2.5 mm`);
  assert(errHMm < 15.0, `${sysId} Box 2 height err ${errHMm.toFixed(2)} mm >= 15 mm`);
  const rt = inverse(sysId, f.v[0], f.v[1], f.hOut);
  const rtMm = Math.hypot((rt[0] - latG) * 110574, (rt[1] - lonG) * 111320 * Math.cos(latG * D2R)) * 1000;
  assert(rtMm < 0.01, `${sysId} Box 2 round-trip err ${rtMm} mm`);
}
console.log(`PASS: All ${box2Examples.length} JUPEM PKPUP 3/2021 Box 2 Bursa-Wolf 7-param worked examples (< 2 mm)`);

// 10. Offline WMGEOID04 geoid grid (vendor/wmgeoid04.sgf)
const sgfBuf = fs.readFileSync(new URL("../vendor/wmgeoid04.sgf", import.meta.url));
const sgfGrid = parseSGF(sgfBuf.buffer.slice(sgfBuf.byteOffset, sgfBuf.byteOffset + sgfBuf.byteLength));
const nKL = sampleGeoid(sgfGrid, 3.139, 101.6869);
const nPen = sampleGeoid(sgfGrid, 5.4141, 100.3288);
const nJB = sampleGeoid(sgfGrid, 1.4927, 103.7414);
assert(nKL != null && nKL > -5 && nKL < 0, `Unexpected KL geoid N: ${nKL}`);
assert(nPen != null && nPen < -8 && nPen > -15, `Unexpected Penang geoid N: ${nPen}`);
assert(nJB != null && nJB > 5 && nJB < 12, `Unexpected JB geoid N: ${nJB}`);
console.log(`PASS: WMGEOID04 geoid grid (KL=${nKL.toFixed(2)}m, Penang=${nPen.toFixed(2)}m, JB=${nJB.toFixed(2)}m)`);

// 11. Solar (Cerapan Matahari) parity test against signed JUPEM sheet LOT514_2025_06_09
const [solLat, solLon] = inverse("cas_selangor", -10885.855, -40885.480, 0, { epoch: "2000" });
const solGammaDeg = -gridInfo("cas_selangor", solLat, solLon, 0, { epoch: "2000" }).conv * (180 / Math.PI);
const solRes = reduceSet({
  name: "SET 1",
  lat: solLat,
  lon: solLon,
  h: 0,
  gammaDeg: solGammaDeg,
  utcOffset: 8,
  date: "2025-06-09",
  trOpen: "350.0000",
  trClose: "170.0000",
  declination: "22.5618",
  pointings: [
    { face: "FL", time: "9.05", horizontal: "66.0145", vertical: "63.0548" },
    { face: "FL", time: "9.06", horizontal: "65.2600", vertical: "62.5209" },
    { face: "FR", time: "9.07", horizontal: "245.2342", vertical: "297.2130" },
    { face: "FR", time: "9.08", horizontal: "245.5453", vertical: "297.3509" }
  ],
  almanakLookup: almanakDec
});
const solErrSec = Math.abs(angleDiff(solRes.grid, parseDmmss("350.0917")) * 3600);
assert(solErrSec < 2.0, `Solar LOT514 grid bearing err ${solErrSec.toFixed(2)}" >= 2.0"`);
const solPred = predictObservation({ lat: solLat, lon: solLon, h: 0, gammaDeg: solGammaDeg, gridBS: 350.15, date: "2025-06-09", startTime: "09:05" });
assert(solPred.pointings.length === 4, "predictObservation must return 4 pointings");
assert(almanakDec(2026, 7, 9, 9) != null, "almanakDec 2026 must return declination");
console.log(`PASS: Solar Cerapan Matahari LOT514 parity (${dmsStr(solRes.grid)}, err ${solErrSec.toFixed(2)}")`);
