import { describe, it } from "node:test";
import assert from "node:assert/strict";

import {
  MALAYSIA_STATES,
  parseSimplePaste,
  detectStateGrid,
  detectCoordinateMismatch,
  buildSimpleSummary
} from "../js/core/simple-helpers.js";
import { GLOSSARY } from "../js/data/glossary.js";
import { forward } from "../js/core/converter.js";

describe("Simple Mode helpers", () => {
  it("splits pasted GPS strings including comma, space, and swapped lon/lat", () => {
    assert.deepEqual(parseSimplePaste("3.139, 101.687"), { lat: 3.139, lon: 101.687, swapped: false });
    assert.deepEqual(parseSimplePaste("3.139 101.687"), { lat: 3.139, lon: 101.687, swapped: false });
    assert.deepEqual(parseSimplePaste("101.687, 3.139"), { lat: 3.139, lon: 101.687, swapped: true });
    assert.equal(parseSimplePaste("not coordinates"), null);
    assert.equal(parseSimplePaste(""), null);
  });

  it("maps Malaysian states to recommended Cassini/local grids", () => {
    assert.equal(MALAYSIA_STATES.length, 16);
    assert.equal(detectStateGrid("Selangor", 101.68), "cas_selangor");
    assert.equal(detectStateGrid("Johor", 103.21), "cas_johor");
    assert.equal(detectStateGrid("Kuala Lumpur", 101.68), "cas_selangor");
    assert.equal(detectStateGrid("Sabah", 116.07), "brso");
  });

  it("detects GPS-in-plan, grid-in-GPS, and wrong-state mismatches with fix actions", () => {
    // E = 101.687 typed in drawing/plan mode -> warns with override option (never permanently blocks)
    const m1 = detectCoordinateMismatch({ mode: "plan", rawA: "101.687", rawB: "", selectedState: "Selangor" });
    assert.equal(m1.code, "gps_in_plan");
    assert.equal(m1.action, "switch_to_gps");
    assert.equal(m1.allowOverride, true);
    assert(m1.overrideLabel.includes("anyway"));
    assert(m1.message.includes("latitude/longitude"));

    const m2 = detectCoordinateMismatch({ mode: "plan", rawA: "101.687", rawB: "3.139", selectedState: "Selangor" });
    assert.equal(m2.code, "gps_in_plan");
    assert.equal(m2.allowOverride, true);

    // RSO/UTM-sized magnitude typed into Selangor Cassini -> warns about magnitude
    const mMag = detectCoordinateMismatch({ mode: "plan", rawA: "410073", rawB: "347389", selectedState: "Selangor", lat: 6.8, lon: 105.2 });
    assert.equal(mMag.code, "magnitude_or_outside_my");
    assert.equal(mMag.action, "switch_to_pro");

    // Inverse landed outside Malaysia -> warns
    const mOut = detectCoordinateMismatch({ mode: "plan", rawA: "100000", rawB: "200000", selectedState: "Selangor", lat: 10.5, lon: 102.0 });
    assert.equal(mOut.code, "magnitude_or_outside_my");

    // Large metres typed in GPS mode
    const m3 = detectCoordinateMismatch({ mode: "gps", rawA: "410073", rawB: "347389" });
    assert.equal(m3.code, "grid_in_gps");
    assert.equal(m3.action, "switch_to_plan");

    // Wrong state mismatch (selected Selangor, landed in Johor)
    const m4 = detectCoordinateMismatch({
      mode: "plan",
      rawA: "-39009",
      rawB: "14873",
      selectedState: "Selangor",
      actualState: "Johor",
      lon: 103.21
    });
    assert.equal(m4.code, "wrong_state");
    assert.equal(m4.suggestedState, "Johor");

    // KL inside Selangor grid is valid (no warning)
    const m5 = detectCoordinateMismatch({
      mode: "plan",
      rawA: "20018.581",
      rawB: "-59832.693",
      selectedState: "Selangor",
      actualState: "Kuala Lumpur",
      lon: 101.687
    });
    assert.equal(m5, null);
  });

  it("builds plain-English summaries, includes all 10 glossary terms, and preserves regression baseline", () => {
    const s = buildSimpleSummary({
      mode: "gps",
      locationName: "Kuala Lumpur",
      gridName: "Selangor Grid",
      gridE: 20018.581,
      gridN: -59832.693,
      stateName: "Selangor"
    });
    assert(s.includes("Kuala Lumpur"));
    assert(s.includes("E 20018.581, N -59832.693"));

    for (const k of ["RSO", "BRSO", "Cassini", "GDM2000", "Kertau", "Timbalai", "UTM", "geoid", "convergence", "scaleFactor"]) {
      assert(GLOSSARY[k]?.en?.length > 15, `Missing glossary term: ${k}`);
    }

    const rso = forward("rso", 3.139, 101.6869, 0, { epoch: "2000" });
    assert(Math.abs(rso.v[0] - 410073.001) <= 0.001);
    assert(Math.abs(rso.v[1] - 347389.585) <= 0.001);
  });
});
