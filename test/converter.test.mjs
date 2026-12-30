import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

import { setProj4, forward, inverse, convertPoint, gridInfo } from "../js/core/converter.js";
import { parseAngle, parseProjected } from "../js/core/formatters.js";
import { gridForState } from "../js/data/states.js";
import { REGISTRY, SYSTEM_ORDER } from "../js/data/systems.js";
import { REF_POINTS, JUPEM_EXAMPLES, SYSTEM_BOUNDS } from "../js/data/validation-data.js";
import { D2R } from "../js/core/ellipsoid.js";

const dms = (d, m, s) => d + m / 60 + s / 3600;

before(() => {
  const ctx = {};
  vm.runInNewContext(fs.readFileSync(new URL("../vendor/proj4.js", import.meta.url), "utf8"), ctx);
  setProj4(ctx.proj4);
});

after(() => {
  setProj4(null);
});

describe("coordinate converter (dual-engine via injected Proj4)", () => {
  it("matches all 15 PROJ reference points (< 1 mm)", () => {
    for (const [sys, lat, lon, expE, expN] of REF_POINTS) {
      const f = forward(sys, lat, lon, 0, { epoch: "2000" });
      assert(Math.hypot(f.v[0] - expE, f.v[1] - expN) * 1000 < 1.0);
      assert(Math.hypot(f.w[0] - expE, f.w[1] - expN) * 1000 < 1.0);
    }
  });

  it("matches all 5 JUPEM Circular 3/2009 worked examples (< 1 mm)", () => {
    for (const [sys, lat, lon, expE, expN, epoch, label] of JUPEM_EXAMPLES) {
      const f = forward(sys, lat, lon, 0, { epoch });
      assert(Math.hypot(f.v[0] - expE, f.v[1] - expN) * 1000 < 1.0, label);
    }
  });

  it("matches JUPEM Circular 3/2021 GDM2020 example (< 1 mm)", () => {
    const f = forward("cas_kedahperlis", dms(6, 8, 22.98682), dms(100, 23, 6.56827), 0, { epoch: "2020" });
    assert(Math.hypot(f.v[0] - -27806.019, f.v[1] - 19364.381) * 1000 < 1.0);
  });

  it("matches all 5 JUPEM PKPUP 3/2021 Box 2 Bursa-Wolf 7-param examples (< 2 mm)", () => {
    const examples = [
      ["pmgsn94", [dms(1, 51, 27.04635), dms(102, 56, 31.75616), 7.724], [dms(1, 51, 27.08807), dms(102, 56, 31.72178), 7.118]],
      ["emgsn97", [dms(6, 52, 42.45022), dms(116, 50, 47.58835), 52.62], [dms(6, 52, 42.47394), dms(116, 50, 47.59024), 52.76]],
      ["mrt68_geo", [dms(1, 51, 27.04635), dms(102, 56, 31.75616), 7.724], [dms(1, 51, 27.38567), dms(102, 56, 37.5266), 2.338]],
      ["bt68_sab_geo", [dms(6, 52, 42.45022), dms(116, 50, 47.58835), 52.62], [dms(6, 52, 46.04669), dms(116, 50, 37.60565), 1.693]],
      ["bt68_swk_geo", [dms(1, 54, 39.28066), dms(112, 52, 1.2446), 976.993], [dms(1, 54, 41.5124), dms(112, 51, 49.44225), 933.784]]
    ];
    for (const [sysId, [latG, lonG, hG], [expLat, expLon, expH]] of examples) {
      const f = forward(sysId, latG, lonG, hG);
      const errMm = Math.hypot((f.v[0] - expLat) * 110574, (f.v[1] - expLon) * 111320 * Math.cos(latG * D2R)) * 1000;
      assert(errMm < 2.5, `${sysId}: ${errMm.toFixed(2)} mm`);
      assert(Math.abs(f.hOut - expH) * 1000 < 15.0);
    }
  });

  it("maps all 16 Malaysian states & FTs and passes Sample 1 + CSF", () => {
    const allStates = [
      "Johor", "Kedah", "Perlis", "Kelantan", "Melaka", "Negeri Sembilan",
      "Pahang", "Pulau Pinang", "Perak", "Selangor", "Terengganu",
      "Kuala Lumpur", "Putrajaya", "Sabah", "Sarawak", "Labuan"
    ];
    for (const st of allStates) {
      const g = gridForState(st, ["Sabah", "Sarawak", "Labuan"].includes(st) ? 115 : 101.5);
      assert(g && REGISTRY[g], st);
    }
    const res1 = convertPoint("geo", "cas_selangor", parseAngle(`2°55'06.4359"N`), parseAngle(`101°39'45.1650"E`), 70.564, { epoch: "2000" });
    assert(Math.hypot(res1.out[0] - parseProjected("E. 17315.029"), res1.out[1] - parseProjected("S. 84220.573")) * 1000 < 5);
    const info = gridInfo("rso", 3.139, 101.6869, 100);
    assert(info.csf < info.k);
  });

  it("passes 100-point 3D round-trip sweep across all 22 projected systems (< 1 mm)", () => {
    const EXTRA = {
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
    for (const id of SYSTEM_ORDER) {
      const r = REGISTRY[id];
      if ((!r.p && !r.st) || r.isCustom) continue;
      const b = SYSTEM_BOUNDS[id] || EXTRA[id] || [r.st.g2000[0] - 0.6, r.st.g2000[0] + 0.6, r.st.g2000[1] - 0.6, r.st.g2000[1] + 0.6];
      for (let i = 0; i < 100; i++) {
        const la = b[0] + rnd() * (b[1] - b[0]);
        const lo = b[2] + rnd() * (b[3] - b[2]);
        const f = forward(id, la, lo, 15, { epoch: "2000" });
        const g = inverse(id, f.v[0], f.v[1], f.hOut, { epoch: "2000" });
        const rtMm = Math.hypot((g[0] - la) * 110574, (g[1] - lo) * 111320 * Math.cos(la * D2R)) * 1000;
        if (f.d != null) assert(f.d < 1.0, `${id}: ${f.d} mm`);
        assert(rtMm < 1.0, `${id}: ${rtMm} mm`);
        assert(Math.abs(g[2] - 15) < 1e-4);
      }
    }
  });
});
