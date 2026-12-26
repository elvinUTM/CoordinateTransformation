// Traverse & Sightline (LOS) checker module:
// - Row-by-row station table (+ Add row, Enter to append, Excel paste, slide-to-delete, CSV/XYZ/DXF import)
// - Plot survey traverse coordinates in any CRS onto the map
// - Draw a sightline between any two stations or by clicking two points on the map
// - Compute exact GRS80 Vincenty ellipsoidal distance, true azimuth, grid bearing, grid distance, and Δh
// - Optional online terrain elevation profile check (Open-Meteo Elevation API) with Earth curvature

import { inverse, forward } from "../core/converter.js";
import { isGeoSystem } from "../data/systems.js";
import { readInputPair } from "../core/formatters.js";
import { vincentyInverse, formatAzimuthDMS, sampleSegment, fetchElevation } from "../core/geodesy.js?v=4";
import { meanRadius } from "../core/ellipsoid.js";
import { parseDXF } from "../core/dxf.js";
import { enableSlideToDelete } from "./swipe-delete.js";

export function initTraverseTool({ mapView, getContext }) {
  const el = (id) => document.getElementById(id);
  const tsrcEl = el("tsrc");
  const tBodyEl = el("tBody");
  const tFileEl = el("tFile");
  const losAEl = el("losA");
  const losBEl = el("losB");
  const losOutEl = el("losOut");
  const drawBtn = el("drawLosBtn");
  const axordEl = el("axord");

  let stations = [];
  let drawMode = false;
  let drawFirst = null;

  function axisOrder() {
    return axordEl?.value || "en";
  }

  function updateHeaders() {
    const isGeo = isGeoSystem(tsrcEl.value);
    const ne = axisOrder() === "ne";
    el("th2").textContent = isGeo ? "Latitude" : ne ? "Northing (m)" : "Easting (m)";
    el("th3").textContent = isGeo ? "Longitude" : ne ? "Easting (m)" : "Northing (m)";
  }

  function renumber() {
    Array.from(tBodyEl.rows).forEach((tr, idx) => {
      tr.querySelector(".n").textContent = String(idx + 1);
    });
  }

  function addRow(vals = []) {
    const n = tBodyEl.rows.length + 1;
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td class="n">${n}</td>
      <td><input class="ti" value="${vals[0] ?? `STN${n}`}"></td>
      <td><input class="ta" value="${vals[1] ?? ""}"></td>
      <td><input class="tb" value="${vals[2] ?? ""}"></td>
      <td><input class="th" value="${vals[3] ?? "0"}"></td>
      <td><button class="x g" aria-label="Delete row">✕</button></td>
    `;
    tBodyEl.appendChild(tr);
  }

  function fillRows(rows, startIdx = 0) {
    rows.forEach((r, i) => {
      while (tBodyEl.rows.length <= startIdx + i) addRow();
      const tr = tBodyEl.rows[startIdx + i];
      tr.querySelector(".ti").value = r[0];
      tr.querySelector(".ta").value = r[1];
      tr.querySelector(".tb").value = r[2];
      tr.querySelector(".th").value = r[3] ?? "0";
    });
  }

  function parseText(text) {
    const lines = text.replace(/\r/g, "").split("\n").filter((l) => l.trim());
    const rows = lines.map((l) => l.split(/\t|,|;|\s+/).map((s) => s.trim()).filter(Boolean));
    if (rows.length && !/\d/.test(rows[0].slice(rows[0].length > 2 ? 1 : 0).join(""))) {
      rows.shift();
    }
    return rows.map((f, i) => {
      if (f.length >= 4) return [f[0], f[1], f[2], f[3]];
      if (f.length === 3) {
        if (f.every((v) => /^-?\d+(?:\.\d+)?$/.test(v))) {
          return [`STN${i + 1}`, f[0], f[1], f[2]];
        }
        return [f[0], f[1], f[2], "0"];
      }
      return [`STN${i + 1}`, f[0] ?? "", f[1] ?? "", "0"];
    });
  }

  function parseStations() {
    const srcId = tsrcEl.value;
    const isGeo = isGeoSystem(srcId);
    const ctx = getContext();
    const parsed = [];

    Array.from(tBodyEl.rows).forEach((tr, idx) => {
      const id = tr.querySelector(".ti").value.trim() || `STN${idx + 1}`;
      const rawA = tr.querySelector(".ta").value;
      const rawB = tr.querySelector(".tb").value;
      const rawH = tr.querySelector(".th").value;
      const pair = readInputPair(isGeo, rawA, rawB, axisOrder());
      if (pair.some(Number.isNaN)) return;
      const h = parseFloat(rawH);
      const hVal = Number.isFinite(h) ? h : 0;
      try {
        const [lat, lon, hGdm] = inverse(srcId, pair[0], pair[1], hVal, ctx);
        if (Number.isFinite(lat) && Number.isFinite(lon)) {
          parsed.push({ id, lat, lon, h: hGdm });
        }
      } catch (_) {}
    });

    return parsed;
  }

  function populateStationSelects() {
    const opts = stations.map((s, i) => `<option value="${i}">${s.id}</option>`).join("");
    losAEl.innerHTML = opts;
    losBEl.innerHTML = opts;
    if (stations.length >= 2) {
      losAEl.value = "0";
      losBEl.value = "1";
    }
  }

  function computeSightline(p1, p2, terrainMsg = "") {
    if (!p1 || !p2) {
      losOutEl.innerHTML = '<span class="w">Select or pick two distinct points.</span>';
      return;
    }
    const ctx = getContext();
    const crsId = isGeoSystem(tsrcEl.value) ? "rso" : tsrcEl.value;
    const g1 = forward(crsId, p1.lat, p1.lon, p1.h || 0, ctx).v;
    const g2 = forward(crsId, p2.lat, p2.lon, p2.h || 0, ctx).v;
    const gridDist = Math.hypot(g2[0] - g1[0], g2[1] - g1[1]);
    const gridBrg = ((Math.atan2(g2[0] - g1[0], g2[1] - g1[1]) * 180) / Math.PI + 360) % 360;

    const geo = vincentyInverse(p1.lat, p1.lon, p2.lat, p2.lon);
    const dh = (p2.h || 0) - (p1.h || 0);
    const slopeDist = Math.hypot(geo.distance, dh);
    const grade = geo.distance > 0 ? (dh / geo.distance) * 100 : 0;

    mapView.setSightline(p1, p2);

    losOutEl.innerHTML = `
      <div class="kv">
        <span>Line</span><span><b>${p1.id || "Point A"}</b> → <b>${p2.id || "Point B"}</b></span>
        <span>Ellipsoidal dist (GRS80)</span><span class="mono">${geo.distance.toFixed(4)} m</span>
        <span>Slope dist (3D)</span><span class="mono">${slopeDist.toFixed(4)} m</span>
        <span>Grid dist</span><span class="mono">${gridDist.toFixed(4)} m</span>
        <span>True azimuth (A→B)</span><span class="mono">${formatAzimuthDMS(geo.fwdAzimuth)}</span>
        <span>Back azimuth (B→A)</span><span class="mono">${formatAzimuthDMS(geo.revAzimuth)}</span>
        <span>Grid bearing</span><span class="mono">${formatAzimuthDMS(gridBrg)}</span>
        <span>ΔHeight / Grade</span><span class="mono">${dh >= 0 ? "+" : ""}${dh.toFixed(3)} m (${grade.toFixed(2)}%)</span>
        ${terrainMsg ? `<span>Terrain LOS</span><span>${terrainMsg}</span>` : ""}
      </div>
    `;
  }

  async function checkTerrainLOS(p1, p2) {
    if (!p1 || !p2) return;
    computeSightline(p1, p2, "Checking terrain elevation...");
    try {
      const pts = sampleSegment(p1.lat, p1.lon, p2.lat, p2.lon, 16);
      const lats = pts.map((p) => p[0].toFixed(6)).join(",");
      const lons = pts.map((p) => p[1].toFixed(6)).join(",");
      const resp = await fetch(`https://api.open-meteo.com/v1/elevation?latitude=${lats}&longitude=${lons}`);
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const data = await resp.json();
      const elev = data.elevation;
      if (!Array.isArray(elev) || elev.length !== pts.length) throw new Error("Invalid elevation data");

      const totalDist = vincentyInverse(p1.lat, p1.lon, p2.lat, p2.lon).distance;
      const R_eff = meanRadius((p1.lat + p2.lat) / 2) * (7 / 6);
      const h1 = (p1.h || 0) !== 0 ? p1.h : elev[0];
      const h2 = (p2.h || 0) !== 0 ? p2.h : elev[elev.length - 1];

      let minClearance = Infinity;
      let maxObstruction = 0;
      for (let i = 1; i < pts.length - 1; i++) {
        const t = i / (pts.length - 1);
        const d1 = t * totalDist;
        const d2 = (1 - t) * totalDist;
        const curv = (d1 * d2) / (2 * R_eff);
        const losH = h1 + (h2 - h1) * t - curv;
        const diff = losH - elev[i];
        minClearance = Math.min(minClearance, diff);
        if (diff < 0) maxObstruction = Math.max(maxObstruction, -diff);
      }

      const msg =
        maxObstruction > 0
          ? `<span class="w">BLOCKED by terrain (~${maxObstruction.toFixed(1)} m). Check satellite for buildings/trees.</span>`
          : `<span style="color:var(--ok);font-weight:600">TERRAIN CLEAR (min clearance +${minClearance.toFixed(1)} m). Check satellite for buildings/trees.</span>`;
      computeSightline(p1, p2, msg);
    } catch (err) {
      computeSightline(p1, p2, `<span class="w">Elevation API unavailable (${err.message}). Inspect satellite imagery along the red line.</span>`);
    }
  }

  function getSelectedPair() {
    return [stations[parseInt(losAEl.value, 10)], stations[parseInt(losBEl.value, 10)]];
  }

  // Row-by-row table interactions
  el("tAddr").addEventListener("click", () => {
    addRow();
    tBodyEl.lastElementChild?.querySelector(".ta")?.focus();
  });

  tBodyEl.addEventListener("click", (e) => {
    const btn = e.target.closest(".x");
    if (btn) {
      btn.closest("tr").remove();
      renumber();
    }
  });

  enableSlideToDelete(tBodyEl, renumber);

  tBodyEl.addEventListener("keydown", (e) => {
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

  tBodyEl.addEventListener("paste", (e) => {
    if (e.target.tagName !== "INPUT") return;
    const text = e.clipboardData?.getData("text") || "";
    if (/[\n\t]/.test(text.trim())) {
      e.preventDefault();
      fillRows(parseText(text), e.target.closest("tr").rowIndex - 1);
    }
  });

  el("tImp").addEventListener("click", () => tFileEl.click());
  tFileEl.addEventListener("change", () => {
    const f = tFileEl.files?.[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => {
      const content = String(reader.result || "");
      const isDxf = f.name.toLowerCase().endsWith(".dxf") || /^\s*0\s*\r?\n\s*SECTION\b/i.test(content);
      const rows = isDxf ? parseDXF(content) : parseText(content);
      tBodyEl.innerHTML = "";
      if (rows.length) fillRows(rows, 0);
      else addRow();
    };
    reader.readAsText(f);
    tFileEl.value = "";
  });

  tsrcEl.addEventListener("change", updateHeaders);
  axordEl?.addEventListener("change", updateHeaders);

  el("plotTrav").addEventListener("click", () => {
    stations = parseStations();
    if (!stations.length) {
      losOutEl.innerHTML = '<span class="w">No valid stations found. Check input system and format.</span>';
      return;
    }
    populateStationSelects();
    mapView.setTraverse(stations, true);
    if (stations.length >= 2) {
      computeSightline(stations[0], stations[1]);
    }
  });

  el("clrTrav").addEventListener("click", () => {
    stations = [];
    tBodyEl.innerHTML = "";
    addRow();
    losAEl.innerHTML = "";
    losBEl.innerHTML = "";
    losOutEl.innerHTML = "";
    mapView.clearTraverse();
    mapView.clearSightline();
  });

  el("calcLos").addEventListener("click", () => {
    const [a, b] = getSelectedPair();
    computeSightline(a, b);
  });

  el("checkLosElev").addEventListener("click", () => {
    const [a, b] = getSelectedPair();
    checkTerrainLOS(a, b);
  });

  drawBtn.addEventListener("click", () => {
    drawMode = !drawMode;
    drawFirst = null;
    mapView.setDrawMode(drawMode);
    drawBtn.textContent = drawMode ? "Click 2 points on map (Cancel)" : "Draw line on map";
    drawBtn.classList.toggle("g", !drawMode);
  });

  updateHeaders();
  fillRows([
    ["STN1", "S. 84220.573", "E. 17315.029", "70.564"],
    ["STN2", "S. 84222.869", "E. 17308.416", "70.558"],
    ["STN3", "S. 84229.482", "E. 17310.712", "70.557"],
    ["STN4", "S. 84227.186", "E. 17317.186", "70.538"]
  ]);

  return {
    async handleMapPick(lat, lon) {
      if (!drawMode) return;
      if (!drawFirst) {
        drawFirst = { id: "Map A", lat, lon, h: 0 };
        losOutEl.innerHTML = `<span class="note">Point A picked (${lat.toFixed(6)}, ${lon.toFixed(6)}). Fetching elevation & waiting for Point B...</span>`;
        const hA = await fetchElevation(lat, lon);
        if (hA != null && drawFirst) drawFirst.h = hA;
      } else {
        const first = drawFirst;
        const second = { id: "Map B", lat, lon, h: 0 };
        drawMode = false;
        drawFirst = null;
        mapView.setDrawMode(false);
        drawBtn.textContent = "Draw line on map";
        drawBtn.classList.add("g");
        const hB = await fetchElevation(lat, lon);
        if (hB != null) second.h = hB;
        computeSightline(first, second);
      }
    }
  };
}
