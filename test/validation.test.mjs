import { describe, it } from "node:test";
import assert from "node:assert/strict";

import {
  validateGeographicInput,
  isOutsideRecommendedArea,
  sanitizeFeatureName,
  buildBboxPreviewGeometry
} from "../js/core/validation.js";
import { forward } from "../js/core/converter.js";

describe("validation & area checks", () => {
  it("hard-rejects latitude outside [-90, 90] and longitude outside [-180, 180]", () => {
    const badLat = validateGeographicInput(95, 101.6869);
    assert.equal(badLat.valid, false);
    assert(badLat.error.includes("-90°"));

    const badLon = validateGeographicInput(3.139, 185);
    assert.equal(badLon.valid, false);
    assert(badLon.error.includes("-180°"));

    const nanRes = validateGeographicInput(NaN, 101.6869);
    assert.equal(nanRes.valid, false);
  });

  it("warns for legal coordinates outside Malaysia while allowing conversion", () => {
    const outMy = validateGeographicInput(10, 101.6869);
    assert.equal(outMy.valid, true);
    assert.equal(outMy.outsideMalaysia, true);
    assert(outMy.warning.includes("outside Malaysia"));

    const inMy = validateGeographicInput(3.139, 101.6869);
    assert.equal(inMy.valid, true);
    assert.equal(inMy.outsideMalaysia, false);
    assert.equal(inMy.warning, null);
  });

  it("flags UTM 50N / BRSO as outside recommended area for KL, but not Peninsula RSO", () => {
    assert.equal(isOutsideRecommendedArea("utm50", 3.139, 101.6869, 1.015), true);
    assert.equal(isOutsideRecommendedArea("brso", 3.139, 101.6869, 1.002), true);
    assert.equal(isOutsideRecommendedArea("rso", 3.139, 101.6869, 0.99998), false);
    assert.equal(isOutsideRecommendedArea("utm47", 3.139, 101.6869, 0.9999), false);
  });

  it("preserves internal spaces and casing in feature names and builds exact bbox preview", () => {
    assert.equal(sanitizeFeatureName("  Test Pond  ", "Pond 1"), "Test Pond");
    assert.equal(sanitizeFeatureName("   ", "Pond 1"), "Pond 1");

    const prev = buildBboxPreviewGeometry(3.139, 101.6869, 500);
    assert.equal(prev.radiusM, 500);
    assert.equal(prev.widthM, 1000);
    assert.equal(prev.ring.length, 5);
    assert.equal(prev.label, "500 m radius · 1000 × 1000 m");
  });

  it("preserves exact regression baseline: KL 3.139, 101.6869 -> Peninsula RSO E 410073.001, N 347389.585", () => {
    const out = forward("rso", 3.139, 101.6869, 0, { epoch: "2000" });
    assert(Math.abs(out.v[0] - 410073.001) <= 0.001, `E mismatch: ${out.v[0]}`);
    assert(Math.abs(out.v[1] - 347389.585) <= 0.001, `N mismatch: ${out.v[1]}`);
  });
});
