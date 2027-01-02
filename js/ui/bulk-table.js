// Bulk conversion table module: supports Excel paste, CSV/TSV import, height column,
// dual-engine mm difference, CSV export, GeoJSON export, and map plotting.

import { inMalaysia } from "../data/states.js";
import { isGeoSystem } from "../data/systems.js";
import { forward, inverse } from "../core/converter.js";
import { formatDMS, formatDDM, readInputPair } from "../core/formatters.js";
import { buildDXF, parseDXF } from "../core/dxf.js";
import { parseTabularRows, isDxfContent } from "../core/table-parser.js";
import { enableSlideToDelete, deleteRowWithUndo } from "./swipe-delete.js?v=8";

export function initBulkTable({ mapView, getContext }) {
  const el = (id) => document.getElementById(id);
  const bsrcEl = el("bsrc");
  const bdstEl = el("bdst");
  const tbEl = el("tb");
  const fileEl = el("file");
  const gfmtEl = el("gfmt");
  const axordEl = el("axord");

  let bulkResults = [];

  function axisOrder() {
    return axordEl?.value || "en";
  }

  function updateHeaders() {
    const gi = isGeoSystem(bsrcEl.value);
    const go = isGeoSystem(bdstEl.value);
    const ne = axisOrder() === "ne";
    el("h2").textContent = gi ? "Latitude" : ne ? "Northing (m)" : "Easting (m)";
    el("h3").textContent = gi ? "Longitude" : ne ? "Easting (m)" : "Northing (m)";
    el("h4").textContent = go ? "Latitude" : ne ? "Northing (m)" : "Easting (m)";
    el("h5").textContent = go ? "Longitude" : ne ? "Easting (m)" : "Northing (m)";
  }

  function renumber() {
    Array.from(tbEl.rows).forEach((tr, idx) => {
      tr.querySelector(".n").textContent = String(idx + 1);
    });
  }

  function addRow(vals = []) {
    const n = tbEl.rows.length + 1;
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td class="n">${n}</td>
      <td><input class="ci" value="${vals[0] ?? `P${n}`}"></td>
      <td><input class="ca" value="${vals[1] ?? ""}"></td>
      <td><input class="cb" value="${vals[2] ?? ""}"></td>
      <td><input class="ch" value="${vals[3] ?? "0"}"></td>
      <td class="oa"></td>
      <td class="ob"></td>
      <td class="oh"></td>
      <td class="os"></td>
      <td><button class="x g" aria-label="Delete row">✕</button></td>
    `;
    tbEl.appendChild(tr);
  }

  function fillRows(rows, startIdx = 0) {
    rows.forEach((r, i) => {
      while (tbEl.rows.length <= startIdx + i) addRow();
      const tr = tbEl.rows[startIdx + i];
      tr.querySelector(".ci").value = r[0];
      tr.querySelector(".ca").value = r[1];
      tr.querySelector(".cb").value = r[2];
      tr.querySelector(".ch").value = r[3] ?? "0";
    });
  }

  const parseText = (text) => parseTabularRows(text, "P");

  function formatDisplay(dstId, v) {
    if (isGeoSystem(dstId)) {
      if (gfmtEl.value === "dms") return [formatDMS(v[0], "N", "S"), formatDMS(v[1], "E", "W")];
      if (gfmtEl.value === "ddm") return [formatDDM(v[0], "N", "S"), formatDDM(v[1], "E", "W")];
      return [v[0].toFixed(8), v[1].toFixed(8)];
    }
    return axisOrder() === "ne" ? [v[1].toFixed(3), v[0].toFixed(3)] : [v[0].toFixed(3), v[1].toFixed(3)];
  }

  function convertAll() {
    const srcId = bsrcEl.value;
    const dstId = bdstEl.value;
    const ctx = getContext();
    bulkResults = [];
    mapView.bulkClear();

    Array.from(tbEl.rows).forEach((tr) => {
      const id = tr.querySelector(".ci").value;
      const rawA = tr.querySelector(".ca").value;
      const rawB = tr.querySelector(".cb").value;
      const hIn = parseFloat(tr.querySelector(".ch").value);
      const hVal = Number.isFinite(hIn) ? hIn : 0;
      const pair = readInputPair(isGeoSystem(srcId), rawA, rawB, axisOrder());
      const rowOut = { id, ia: rawA, ib: rawB, ih: hVal, st: "ok" };

      if (pair.some(Number.isNaN)) {
        rowOut.st = "check input";
      } else {
        try {
          const g = inverse(srcId, pair[0], pair[1], hVal, ctx);
          const f = forward(dstId, g[0], g[1], g[2], ctx);
          rowOut.v = f.v;
          rowOut.hOut = f.hOut;
          rowOut.d = f.d;
          rowOut.g = g;
          if (!inMalaysia(g[0], g[1])) rowOut.st = "outside Malaysia";
          mapView.bulkAdd(g, id);
        } catch (_) {
          rowOut.st = "cannot convert";
        }
      }

      const dv = rowOut.v ? formatDisplay(dstId, rowOut.v) : ["", ""];
      tr.querySelector(".oa").textContent = dv[0];
      tr.querySelector(".ob").textContent = dv[1];
      tr.querySelector(".oh").textContent = rowOut.hOut != null ? rowOut.hOut.toFixed(3) : "";
      const stCell = tr.querySelector(".os");
      stCell.textContent = rowOut.st;
      stCell.classList.toggle("w", rowOut.st !== "ok");
      bulkResults.push(rowOut);
    });

    mapView.bulkFit();
  }

  function downloadFile(filename, content, mime) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([content], { type: mime }));
    a.download = filename;
    a.click();
  }

  el("addr").addEventListener("click", () => {
    addRow();
    const last = tbEl.lastElementChild;
    last?.querySelector(".ca")?.focus();
  });
  el("add10").addEventListener("click", () => {
    for (let i = 0; i < 10; i++) addRow();
  });

  tbEl.addEventListener("click", (e) => {
    const btn = e.target.closest(".x");
    if (btn) {
      deleteRowWithUndo(tbEl, btn.closest("tr"), renumber);
    }
  });

  enableSlideToDelete(tbEl, renumber);

  tbEl.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && e.target.tagName === "INPUT") {
      e.preventDefault();
      const tr = e.target.closest("tr");
      let next = tr.nextElementSibling;
      if (!next) {
        addRow();
        next = tr.nextElementSibling;
      }
      const colIdx = e.target.closest("td").cellIndex - 1;
      next.querySelectorAll("input")[colIdx]?.focus();
    }
  });

  tbEl.addEventListener("paste", (e) => {
    if (e.target.tagName !== "INPUT") return;
    const text = e.clipboardData?.getData("text") || "";
    if (/[\n\t]/.test(text.trim())) {
      e.preventDefault();
      fillRows(parseText(text), e.target.closest("tr").rowIndex - 1);
    }
  });

  el("imp").addEventListener("click", () => fileEl.click());
  fileEl.addEventListener("change", () => {
    const f = fileEl.files?.[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => {
      const content = String(reader.result || "");
      const rows = isDxfContent(f.name, content) ? parseDXF(content) : parseText(content);
      tbEl.innerHTML = "";
      if (rows.length) fillRows(rows, 0);
      else addRow();
    };
    reader.readAsText(f);
    fileEl.value = "";
  });

  el("clr").addEventListener("click", () => {
    tbEl.innerHTML = "";
    mapView.bulkClear();
    addRow();
  });

  bsrcEl.addEventListener("change", updateHeaders);
  bdstEl.addEventListener("change", updateHeaders);
  axordEl?.addEventListener("change", updateHeaders);
  el("conv").addEventListener("click", convertAll);

  el("edxf")?.addEventListener("click", () => {
    if (!bulkResults.length) convertAll();
    const dxf = buildDXF(bulkResults, isGeoSystem(bdstEl.value));
    downloadFile("points.dxf", dxf, "application/dxf");
  });

  el("ecsv").addEventListener("click", () => {
    if (!bulkResults.length) convertAll();
    const esc = (s) => `"${String(s).replace(/"/g, '""')}"`;
    const dec = isGeoSystem(bdstEl.value) ? 8 : 3;
    const header = "id,input_1,input_2,height_in_m,output_1,output_2,height_out_m,engine_diff_mm,status\n";
    const body = bulkResults
      .map((o) =>
        [
          esc(o.id),
          esc(o.ia),
          esc(o.ib),
          o.ih.toFixed(3),
          o.v ? o.v[0].toFixed(dec) : "",
          o.v ? o.v[1].toFixed(dec) : "",
          o.hOut != null ? o.hOut.toFixed(3) : "",
          o.d != null ? o.d.toFixed(3) : "",
          o.st
        ].join(",")
      )
      .join("\n");
    downloadFile("converted.csv", header + body, "text/csv");
  });

  el("ejson").addEventListener("click", () => {
    if (!bulkResults.length) convertAll();
    const fc = {
      type: "FeatureCollection",
      features: bulkResults
        .filter((o) => o.g)
        .map((o) => ({
          type: "Feature",
          geometry: { type: "Point", coordinates: [o.g[1], o.g[0], o.g[2] || 0] },
          properties: { id: o.id, output: o.v, heightOut: o.hOut, status: o.st }
        }))
    };
    downloadFile("points.geojson", JSON.stringify(fc, null, 2), "application/geo+json");
  });

  updateHeaders();
  // Seed initial 3 rows with KL & user's sample point
  addRow(["KL", "3.1390000", "101.6869000", "0"]);
  addRow(["Putrajaya-Sample1", "2.9184544", "101.6625458", "70.564"]);
  addRow([]);

  function getState() {
    const rows = Array.from(tbEl.rows).map((tr) => [
      tr.querySelector(".ci")?.value || "",
      tr.querySelector(".ca")?.value || "",
      tr.querySelector(".cb")?.value || "",
      tr.querySelector(".ch")?.value || "0"
    ]);
    return {
      bsrc: bsrcEl.value,
      bdst: bdstEl.value,
      rows
    };
  }

  function applyState(st) {
    if (!st) return;
    if (st.bsrc) bsrcEl.value = st.bsrc;
    if (st.bdst) bdstEl.value = st.bdst;
    updateHeaders();
    tbEl.innerHTML = "";
    const rows = Array.isArray(st.rows) && st.rows.length ? st.rows : [[]];
    rows.forEach((r) => addRow(r));
    convertAll();
  }

  return { getState, applyState, convertAll };
}
