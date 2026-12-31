import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { inverse, gridInfo } from "../js/core/converter.js";
import {
  reduceSet,
  predictObservation,
  scanObservationWindows,
  evaluateSunObstruction,
  evaluateSolarSets,
  computeROBearing,
  parseDmmss,
  angleDiff
} from "../js/core/solar.js";
import { vincentyInverse } from "../js/core/geodesy.js";
import { almanakDec } from "../js/data/almanak.js";

describe("solar (Cerapan Matahari)", () => {
  it("matches signed JUPEM sheet LOT514_2025_06_09 within 2 arcsec", () => {
    const [lat, lon] = inverse("cas_selangor", -10885.855, -40885.48, 0, { epoch: "2000" });
    const gammaDeg = -gridInfo("cas_selangor", lat, lon, 0, { epoch: "2000" }).conv * (180 / Math.PI);
    const res = reduceSet({
      name: "SET 1",
      lat,
      lon,
      h: 0,
      gammaDeg,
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
    const errSec = Math.abs(angleDiff(res.grid, parseDmmss("350.0917")) * 3600);
    assert(errSec < 2.0, `LOT514 err ${errSec.toFixed(2)}" >= 2.0"`);
  });

  it("generates 4-pointing schedule and ideal observation windows", () => {
    const pred = predictObservation({ lat: 3.139, lon: 101.6869, h: 40, gammaDeg: 0, gridBS: 0, date: "2026-12-27", startTime: "08:30" });
    assert.equal(pred.pointings.length, 4);
    assert(pred.pressure < 1013.25);

    const wins = scanObservationWindows({ lat: 3.139, lon: 101.6869, h: 40, gammaDeg: 0, date: "2026-12-27", stepMin: 30 });
    assert(wins.some((w) => w.ideal));
  });

  it("evaluates Sun ray terrain obstruction (clear vs blocked)", () => {
    const clear = evaluateSunObstruction({ altDeg: 20, stationLat: 3.14, stationH: 50, elevations: [50, 50, 60, 55, 50], rayDistM: 2500 });
    assert.equal(clear.blocked, false);
    assert(clear.marginDeg > 15);

    const blocked = evaluateSunObstruction({ altDeg: 15, stationLat: 3.14, stationH: 50, elevations: [50, 400, 50, 50, 50], rayDistM: 2500 });
    assert.equal(blocked.blocked, true);
    assert(blocked.marginDeg < 0);
  });

  it("looks up Almanak 2024-2028 and returns null outside range", () => {
    assert(almanakDec(2026, 7, 9, 9) != null);
    assert.equal(almanakDec(2035, 1, 1, 12), null);
  });

  it("evaluates single and dual solar sets with 20 arcsec spread tolerance", () => {
    assert.equal(evaluateSolarSets([]), null);

    const single = evaluateSolarSets([{ grid: 100.0 }], 100.005);
    assert.equal(single.hasSpread, false);
    assert.equal(single.pass, true);
    assert(Math.abs(single.miscloseSec - -18) < 0.01);

    // 10 arcsec spread -> PASS
    const passPair = evaluateSolarSets([{ grid: 100.0 }, { grid: 100.0 + 10 / 3600 }], 100.0);
    assert.equal(passPair.hasSpread, true);
    assert.equal(passPair.pass, true);
    assert(Math.abs(passPair.spreadSec - 10) < 0.01);

    // 25 arcsec spread -> FAIL
    const failPair = evaluateSolarSets([{ grid: 359.998 }, { grid: 0.0049444 }]);
    assert.equal(failPair.hasSpread, true);
    assert.equal(failPair.pass, false);
    assert(failPair.spreadSec > 20);
  });

  it("computes RO grid bearing and distance for projected and geographic CRS", () => {
    assert.equal(computeROBearing({ isGeo: false, sE: 0, sN: 0, rE: NaN, rN: NaN }), null);

    // 100 m due East in Selangor Cassini -> 90° bearing, 100 m distance
    const projRO = computeROBearing({
      isGeo: false,
      sE: -10885.855,
      sN: -40885.48,
      rE: -10785.855,
      rN: -40885.48,
      crsId: "cas_selangor",
      ctx: { epoch: "2000" },
      inverseFn: inverse
    });
    assert(Math.abs(projRO.gridBS - 90) < 1e-6);
    assert(Math.abs(projRO.roDistM - 100) < 1e-6);

    // Geographic CRS due North -> ~0° azimuth
    const geoRO = computeROBearing({
      isGeo: true,
      lat: 3.139,
      lon: 101.6869,
      rE: 101.6869,
      rN: 3.149,
      vincentyFn: vincentyInverse
    });
    assert(geoRO.gridBS < 0.01 || geoRO.gridBS > 359.99);
    assert(geoRO.roDistM > 1100 && geoRO.roDistM < 1115);
  });
});
