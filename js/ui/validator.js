// Validation & accuracy check module:
// 1. Check Engine 1 & Proj4js against PROJ reference points
// 2. 100-point round-trip sweep per system
// 3. JUPEM Circular 3/2009 worked examples
// 4. Custom RMSE comparison against published survey values

import { D2R } from "../core/ellipsoid.js";
import { REGISTRY, SYSTEM_ORDER } from "../data/systems.js";
import { REF_POINTS, LEGACY_POINTS, JUPEM_EXAMPLES, SYSTEM_BOUNDS } from "../data/validation-data.js";
import { forward, inverse } from "../core/converter.js";

export function initValidator({ getContext }) {
  const el = (id) => document.getElementById(id);
  const soEl = el("so");
  const joEl = el("jo");
  const vsysEl = el("vsys");
  const jrEl = el("jr");

  el("st1").addEventListener("click", () => {
    const ctx = getContext();
    const mx = {};
    for (const r of REF_POINTS) {
      const f = forward(r[0], r[1], r[2], 0, ctx);
      const m = (mx[r[0]] = mx[r[0]] || { a: 0, b: 0 });
      m.a = Math.max(m.a, Math.hypot(f.v[0] - r[3], f.v[1] - r[4]));
      if (f.w) m.b = Math.max(m.b, Math.hypot(f.w[0] - r[3], f.w[1] - r[4]));
    }
    let out = `PROJ reference points: ${REF_POINTS.length}\nsystem     engine 1 (mm)   Proj4js (mm)\n`;
    for (const k of Object.keys(mx)) {
      out += `${k.padEnd(10)} ${(mx[k].a * 1000).toFixed(3).padStart(10)}   ${(mx[k].b * 1000).toFixed(3).padStart(10)}   ${mx[k].a < 0.001 && mx[k].b < 0.001 ? "PASS" : "CHECK"}\n`;
    }
    out += "\nLegacy rows (Proj4js against PROJ):\n";
    for (const r of LEGACY_POINTS) {
      const f = forward(r[0], r[1], r[2], 0, ctx);
      out += `${r[0].padEnd(10)} ${(Math.hypot(f.v[0] - r[3], f.v[1] - r[4]) * 1000).toFixed(1)} mm\n`;
    }
    soEl.textContent = out;
  });

  el("st2").addEventListener("click", () => {
    const ctx = getContext();
    let seed = 12345;
    const rnd = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
    let out = "system              n   engines max mm   round trip max mm\n";

    for (const id of SYSTEM_ORDER) {
      const r = REGISTRY[id];
      if ((!r.p && !r.st) || r.isCustom) continue;
      let b = SYSTEM_BOUNDS[id];
      if (!b && r.st) {
        const o = r.st.g2000;
        b = [o[0] - 0.6, o[0] + 0.6, o[1] - 0.6, o[1] + 0.6];
      }
      let md = 0;
      let mr = 0;
      for (let i = 0; i < 100; i++) {
        const la = b[0] + rnd() * (b[1] - b[0]);
        const lo = b[2] + rnd() * (b[3] - b[2]);
        const f = forward(id, la, lo, 0, ctx);
        const g = inverse(id, f.v[0], f.v[1], 0, ctx);
        if (f.d != null) md = Math.max(md, f.d);
        mr = Math.max(
          mr,
          Math.hypot((g[0] - la) * 110574, (g[1] - lo) * 111320 * Math.cos(la * D2R)) * 1000
        );
      }
      out += `${id.padEnd(18)} 100   ${md.toFixed(3).padStart(10)}   ${mr.toFixed(4).padStart(14)}   ${md < 1 && mr < 1 ? "PASS" : "CHECK"}\n`;
    }
    soEl.textContent = out;
  });

  el("st3").addEventListener("click", () => {
    let out = "JUPEM Circular 3/2009 worked examples (Technical Guide, section 4.6)\nexample                          dE mm    dN mm\n";
    for (const x of JUPEM_EXAMPLES) {
      const f = forward(x[0], x[1], x[2], 0, { ...getContext(), epoch: x[5] }).v;
      out += `${x[6].padEnd(30)} ${((f[0] - x[3]) * 1000).toFixed(1).padStart(7)} ${((f[1] - x[4]) * 1000).toFixed(1).padStart(8)}\n`;
    }
    soEl.textContent = `${out}\nThe circular prints values to 1 mm (Cassini to 0.1 mm). Differences under 1 mm mean this tool reproduces JUPEM's published figures.`;
  });

  el("jc").addEventListener("click", () => {
    const id = vsysEl.value;
    if (id === "geo") {
      joEl.textContent = "Choose a projected system.";
      return;
    }
    const ctx = getContext();
    let out = "point    dE (m)     dN (m)     2D (m)\n";
    let ss = 0;
    let n = 0;
    let max2d = 0;

    for (const line of jrEl.value.split("\n").filter((l) => l.trim())) {
      const p = line.split(/,|\t|;/).map(Number);
      if (p.length < 4 || p.some(Number.isNaN)) continue;
      const f = forward(id, p[0], p[1], 0, ctx).v;
      const de = f[0] - p[2];
      const dn = f[1] - p[3];
      const d2 = Math.hypot(de, dn);
      ss += de * de + dn * dn;
      max2d = Math.max(max2d, d2);
      n++;
      out += `${String(n).padEnd(8)} ${de.toFixed(4).padStart(8)} ${dn.toFixed(4).padStart(10)} ${d2.toFixed(4).padStart(10)}\n`;
    }
    joEl.textContent = n
      ? `${out}\nRMSE 2D: ${Math.sqrt(ss / n).toFixed(4)} m · Max 2D: ${max2d.toFixed(4)} m over ${n} point(s)`
      : "No valid rows. Enter: lat, lon, expected_E, expected_N";
  });
}
