import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

import {
  vincentyInverse,
  formatAzimuthDMS,
  evaluateTerrainLOS,
  computeTraverseClosure,
  polygonAreaM2,
  buildProfileSVG,
  fetchElevation
} from "../js/core/geodesy.js";
import { parseSGF, sampleGeoid } from "../js/core/geoid.js";

describe("geodesy & terrain LOS", () => {
  it("computes accurate GRS80 Vincenty inverse distance and 180° back azimuth", () => {
    const v = vincentyInverse(2.9184544, 101.6625458, 2.9184336, 101.6624863);
    assert(v.distance > 6.5 && v.distance < 7.5);
    assert(Math.abs(((v.revAzimuth - v.fwdAzimuth + 360) % 360) - 180) < 0.01);
    assert(formatAzimuthDMS(v.fwdAzimuth).includes("°"));
  });

  it("detects clear terrain LOS", () => {
    const res = evaluateTerrainLOS({
      p1: { lat: 3.139, lon: 101.6869, h: 100 },
      p2: { lat: 3.149, lon: 101.6869, h: 100 },
      elevations: [50, 52, 55, 51, 50]
    });
    assert.equal(res.blocked, false);
    assert(res.minClearanceM > 40);
  });

  it("detects blocked terrain LOS when ridge exceeds sightline", () => {
    const res = evaluateTerrainLOS({
      p1: { lat: 3.139, lon: 101.6869, h: 50 },
      p2: { lat: 3.149, lon: 101.6869, h: 50 },
      elevations: [50, 60, 120, 60, 50]
    });
    assert.equal(res.blocked, true);
    assert(res.maxObstructionM > 65);
  });

  it("computes closed-loop traverse closure, precision ratio, and shoelace area", () => {
    assert.equal(computeTraverseClosure([[0, 0], [10, 0]]), null);

    const closedSquare = [[0, 0], [100, 0], [100, 100], [0, 100], [0, 0]];
    const c = computeTraverseClosure(closedSquare);
    assert.equal(c.perimeterM, 400);
    assert.equal(c.dE, 0);
    assert.equal(c.dN, 0);
    assert.equal(c.miscloseM, 0);
    assert.equal(c.precision, Infinity);
    assert.equal(c.areaM2, 10000);

    const openLoop = [[0, 0], [100, 0], [100, 100], [0, 100], [0.03, 0.04]];
    const o = computeTraverseClosure(openLoop);
    assert(Math.abs(o.dE - 0.03) < 1e-9);
    assert(Math.abs(o.dN - 0.04) < 1e-9);
    assert(Math.abs(o.miscloseM - 0.05) < 1e-9);
    assert(o.precision > 7900 && o.precision < 8100);
    assert(Math.abs(o.areaM2 - 10000) < 5);
  });

  it("renders inline SVG terrain elevation profile", () => {
    assert.equal(buildProfileSVG([], 10, 10), "");
    assert.equal(buildProfileSVG([50], 10, 10), "");
    const svg = buildProfileSVG([50, 65, 80, 60, 52], 55, 58);
    assert(svg.includes('<svg class="los-chart"'));
    assert(svg.includes("<polyline"));
    assert(svg.includes("<line"));
  });

  it("handles fetchElevation via dependency injection (online, offline, error)", async () => {
    const offline = await fetchElevation(3.139, 101.6869, { online: false });
    assert.equal(offline, null);

    const ok = await fetchElevation(3.139, 101.6869, {
      online: true,
      fetchImpl: async () => ({ ok: true, json: async () => ({ elevation: [42.5] }) })
    });
    assert.equal(ok, 42.5);

    const httpErr = await fetchElevation(3.139, 101.6869, {
      online: true,
      fetchImpl: async () => ({ ok: false })
    });
    assert.equal(httpErr, null);

    const thrown = await fetchElevation(3.139, 101.6869, {
      online: true,
      fetchImpl: async () => { throw new Error("network down"); }
    });
    assert.equal(thrown, null);
  });

  it("computes geodesic polygon area in m² for cadastral lots", () => {
    assert.equal(polygonAreaM2([{ lat: 3.0, lon: 101.0 }, { lat: 3.0, lon: 101.001 }]), 0);
    // ~0.001° × 0.001° square near KL (~111.1 m × 111.1 m ≈ 12,350 m²)
    const area = polygonAreaM2([
      { lat: 3.139, lon: 101.686 },
      { lat: 3.139, lon: 101.687 },
      { lat: 3.140, lon: 101.687 },
      { lat: 3.140, lon: 101.686 }
    ]);
    assert(area > 12200 && area < 12500, `Unexpected area: ${area}`);
  });
});

describe("WMGEOID04 geoid grid", () => {
  it("returns realistic Peninsular Malaysia geoid undulation N", () => {
    const buf = fs.readFileSync(new URL("../vendor/wmgeoid04.sgf", import.meta.url));
    const g = parseSGF(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
    const nKL = sampleGeoid(g, 3.139, 101.6869);
    const nPen = sampleGeoid(g, 5.4141, 100.3288);
    const nJB = sampleGeoid(g, 1.4927, 103.7414);
    assert(nKL > -5 && nKL < 0);
    assert(nPen < -8 && nPen > -15);
    assert(nJB > 5 && nJB < 12);
    assert.equal(sampleGeoid(g, 6.0, 116.0), null);
  });
});
