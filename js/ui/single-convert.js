// Single-point converter panel: handles inputs (including height), quick presets,
// per-field DD/DMS toggle, live pipeline display, and multi-system output cards.

import { REGISTRY, SYSTEM_ORDER, isGeoSystem } from "../data/systems.js";
import { stateAt, gridForState, inMalaysia } from "../data/states.js";
import { forward, inverse, gridInfo, buildPipeline } from "../core/converter.js";
import {
  formatDMS,
  formatDDM,
  formatSignedDMS,
  formatSurveyCardinal,
  formatCoordPair,
  formatCopyPair,
  readInputPair,
  splitPastedPair,
  parseAngle
} from "../core/formatters.js";
import { fetchElevation } from "../core/geodesy.js?v=10";
import { getGeoidN } from "../core/geoid.js?v=8";

export function initSingleConverter({ mapView, getContext, onStateSync }) {
  const el = (id) => document.getElementById(id);
  const srcEl = el("src");
  const dstEl = el("dst");
  const aEl = el("a");
  const bEl = el("b");
  const hEl = el("h");
  const hLockEl = el("hLock");
  const hSrcEl = el("hSrc");
  const laEl = el("la");
  const lbEl = el("lb");
  const hintEl = el("hint");
  const gfmtEl = el("gfmt");
  const axordEl = el("axord");
  const primEl = el("prim");
  const primhEl = el("primh");
  const siteEl = el("site");
  const resEl = el("res");
  const pipeEl = el("pipeline");
  const toggleA = el("togA");
  const toggleB = el("togB");

  let curGeo = null; // [lat, lon, hGdm]
  let revTok = 0;

  function axisOrder() {
    return axordEl?.value || "en";
  }

  function syncLabels() {
    const isGeo = isGeoSystem(srcEl.value);
    const ne = !isGeo && axisOrder() === "ne";
    laEl.textContent = isGeo ? "Latitude" : ne ? "Northing (Y, m)" : "Easting (X, m)";
    lbEl.textContent = isGeo ? "Longitude" : ne ? "Easting (X, m)" : "Northing (Y, m)";
    toggleA.hidden = !isGeo;
    toggleB.hidden = !isGeo;
    pipeEl.textContent = `Pipeline: ${buildPipeline(srcEl.value, dstEl.value)}`;
  }

  function formatFieldValue(id, v) {
    if (isGeoSystem(id)) return [v[0].toFixed(7), v[1].toFixed(7)];
    return axisOrder() === "ne" ? [v[1].toFixed(3), v[0].toFixed(3)] : [v[0].toFixed(3), v[1].toFixed(3)];
  }

  function buildSystemRow(id, geo, isRecommended) {
    const ctx = getContext();
    const r = REGISTRY[id];
    const f = forward(id, geo[0], geo[1], geo[2], ctx);
    const sub = [];

    if (!r.geo) {
      const info = gridInfo(id, geo[0], geo[1], geo[2], ctx);
      sub.push(`conv ${formatSignedDMS(info.conv)}`, `k ${info.k.toFixed(6)}`);
      if (Math.abs(geo[2]) > 1e-4) {
        sub.push(`csf ${info.csf.toFixed(6)}`);
      }
    }
    if (r.bw7) {
      sub.push("JUPEM 7-param Bursa-Wolf");
    }
    if (Math.abs(f.hOut - geo[2]) > 1e-4) {
      sub.push(`h ${f.hOut.toFixed(3)} m`);
    }

    const desc = r.getDesc ? r.getDesc(ctx) : r.desc || "";
    const copyVal = formatCopyPair(Boolean(r.geo), f.v, f.hOut, axisOrder());
    const cardLine = !r.geo ? `<small class="mono">${formatSurveyCardinal(f.v)}</small>` : "";

    return `
      <div class="row">
        <div class="nm">
          ${r.name}${isRecommended ? '<span class="tag">suits this point</span>' : ""}
          <small>${desc}</small>
        </div>
        <div class="vv">
          <div class="mono">${formatCoordPair(Boolean(r.geo), f.v, gfmtEl.value, axisOrder())}</div>
          ${cardLine}
          <small>${sub.join(" · ")}</small>
        </div>
        <button class="cp g" data-copy="${copyVal}">Copy</button>
      </div>`;
  }

  function paint(geo, detectedState, viaLabel) {
    const ctx = getContext();
    const dstId = dstEl.value;
    const prevOpen = resEl.querySelector("details")?.open ?? false;

    primhEl.textContent = `Converted result: ${REGISTRY[dstId].name}`;
    primEl.innerHTML = buildSystemRow(dstId, geo, false);

    const utmZone = Math.floor((geo[1] + 180) / 6) + 1;
    const recommended = ["geo"];
    if (utmZone >= 47 && utmZone <= 50) recommended.push(`utm${utmZone}`);
    recommended.push(geo[1] < 106 ? "rso" : "brso");
    const stGrid = gridForState(detectedState, geo[1]);
    if (stGrid && REGISTRY[stGrid] && !recommended.includes(stGrid)) {
      recommended.push(stGrid);
    }

    let html = recommended.map((id) => buildSystemRow(id, geo, id !== "geo")).join("");
    html += "<details><summary>All systems &amp; states</summary>";
    let currentGroup = "";
    for (const id of SYSTEM_ORDER) {
      const r = REGISTRY[id];
      if (r.grp !== currentGroup) {
        currentGroup = r.grp;
        html += `<div class="note" style="margin-top:8px;font-weight:600">${currentGroup}</div>`;
      }
      html += buildSystemRow(id, geo, false);
    }
    html += "</details>";
    resEl.innerHTML = html;
    if (prevOpen) {
      const det = resEl.querySelector("details");
      if (det) det.open = true;
    }

    let decl = "n/a";
    try {
      if (typeof globalThis.geomag !== "undefined") {
        const d = globalThis.geomag.field(geo[0], geo[1], (geo[2] || 0) / 1000).declination;
        decl = `${Math.abs(d).toFixed(2)}° ${d < 0 ? "W" : "E"} (WMM2020 extrapolated)`;
      }
    } catch (_) {}

    const dstOut = forward(dstId, geo[0], geo[1], geo[2], ctx);
    const kh = gridInfo(isGeoSystem(dstId) ? "rso" : dstId, geo[0], geo[1], geo[2], ctx).kh;
    const inMy = inMalaysia(geo[0], geo[1]);
    const hInVal = parseFloat(hEl.value) || 0;
    const geoidN = getGeoidN(geo[0], geo[1]);
    const geoidRow =
      geoidN != null
        ? `<span>MyGEOID (WMGEOID04)</span><span class="mono">N ${geoidN >= 0 ? "+" : ""}${geoidN.toFixed(3)} m · RL ${(hInVal - geoidN).toFixed(3)} m</span>`
        : "";

    siteEl.innerHTML = `
      <span>Location</span><span>${detectedState || (inMy ? "Malaysian waters / outside state polygon" : "Outside Malaysia")}${viaLabel ? ` (${viaLabel})` : ""}</span>
      <span>Recommended grid</span><span>${stGrid && REGISTRY[stGrid] ? `${REGISTRY[stGrid].name} <button class="g sm" id="useStGrid" data-grid="${stGrid}" type="button">Use</button>` : "n/a"}</span>
      <span>Natural UTM zone</span><span>${utmZone}N (CM ${utmZone * 6 - 183}°E)</span>
      <span>Height (in → out)</span><span>${hInVal.toFixed(3)} m → ${dstOut.hOut.toFixed(3)} m (k<sub>h</sub> ${kh.toFixed(7)})</span>
      ${geoidRow}
      <span>Magnetic declination</span><span>${decl}</span>
      <span>Decimal degrees (DD)</span><span class="mono">${geo[0].toFixed(7)}, ${geo[1].toFixed(7)}</span>
      <span>DMS</span><span class="mono">${formatDMS(geo[0], "N", "S")} ${formatDMS(geo[1], "E", "W")}</span>
      <span>DDM (Deg Min)</span><span class="mono">${formatDDM(geo[0], "N", "S")} ${formatDDM(geo[1], "E", "W")}</span>
      ${inMy ? "" : '<span class="w">Warning</span><span class="w">Point is outside Malaysia — check input order or system</span>'}
    `;
  }

  async function reverseGeocode(geo) {
    const token = ++revTok;
    if (!navigator.onLine || !inMalaysia(geo[0], geo[1])) return;
    try {
      const resp = await fetch(
        `https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=10&addressdetails=1&lat=${geo[0]}&lon=${geo[1]}`
      );
      const json = await resp.json();
      if (token !== revTok) return;
      const st = json.address && (json.address.state || json.address.region || json.address.city);
      if (st) paint(geo, st, "OpenStreetMap");
    } catch (_) {}
  }

  function update(fitMap = false) {
    const srcId = srcEl.value;
    const isGeo = isGeoSystem(srcId);
    const pair = readInputPair(isGeo, aEl.value, bEl.value, axisOrder());
    const hVal = parseFloat(hEl.value);
    const hIn = Number.isFinite(hVal) ? hVal : 0;

    if (pair.some(Number.isNaN)) {
      resEl.innerHTML = "";
      primEl.innerHTML = '<p class="w">Could not read input values. For DMS use e.g. <code>3 08 20.4 N</code>.</p>';
      return;
    }

    let geo;
    try {
      geo = inverse(srcId, pair[0], pair[1], hIn, getContext());
      if (!geo.every(Number.isFinite)) throw new Error("Non-finite coordinate");
    } catch (_) {
      primEl.innerHTML = '<p class="w">This position cannot be converted from the chosen system.</p>';
      return;
    }

    curGeo = geo;
    mapView.pin(geo);
    paint(geo, stateAt(geo[0], geo[1]), "offline outline");
    if (fitMap) mapView.fit(geo);
    reverseGeocode(geo);
    onStateSync?.({
      lat: geo[0],
      lon: geo[1],
      h: hIn,
      src: srcEl.value,
      dst: dstEl.value,
      gfmt: gfmtEl.value
    });
  }

  let elevTok = 0;

  function setGeo(lat, lon, fit = false, h = null) {
    srcEl.value = "geo";
    syncLabels();
    aEl.value = lat.toFixed(7);
    bEl.value = lon.toFixed(7);
    if (h != null && Number.isFinite(h)) {
      hEl.value = String(h);
      if (hSrcEl) hSrcEl.textContent = "Manual / GPS";
      update(fit);
      return;
    }
    update(fit);
    if (hLockEl?.checked) return;
    const tok = ++elevTok;
    fetchElevation(lat, lon).then((demH) => {
      if (tok !== elevTok || demH == null || hLockEl?.checked) return;
      hEl.value = demH.toFixed(1);
      if (hSrcEl) hSrcEl.textContent = "DEM approx.";
      update(false);
    });
  }

  function toggleDegFormat(inputEl, posHem, negHem) {
    if (!isGeoSystem(srcEl.value)) return;
    const val = inputEl.value.trim();
    const num = readInputPair(true, val, "0")[0];
    if (!Number.isFinite(num)) return;
    if (val.includes("°") || /[NSWE]/i.test(val)) {
      inputEl.value = num.toFixed(7);
    } else {
      inputEl.value = formatDMS(num, posHem, negHem);
    }
  }

  function copyText(text, btn) {
    const done = () => {
      btn.textContent = "Copied";
      setTimeout(() => { btn.textContent = "Copy"; }, 1200);
    };
    if (navigator.clipboard) {
      navigator.clipboard.writeText(text).then(done, () => done());
    } else {
      done();
    }
  }

  // Event bindings
  el("go").addEventListener("click", () => update(true));
  dstEl.addEventListener("change", () => { syncLabels(); update(false); });
  gfmtEl.addEventListener("change", () => update(false));
  axordEl?.addEventListener("change", () => {
    syncLabels();
    if (curGeo && !isGeoSystem(srcEl.value)) {
      const f = forward(srcEl.value, curGeo[0], curGeo[1], curGeo[2], getContext());
      const formatted = formatFieldValue(srcEl.value, f.v);
      aEl.value = formatted[0];
      bEl.value = formatted[1];
    }
    update(false);
  });
  hEl.addEventListener("change", () => {
    elevTok++;
    if (hSrcEl) hSrcEl.textContent = "Manual";
    if (hLockEl) hLockEl.checked = true;
    update(false);
  });
  ["c1", "c2", "c3", "c4"].forEach((id) => {
    el(id)?.addEventListener("change", () => update(false));
  });

  srcEl.addEventListener("change", () => {
    syncLabels();
    if (curGeo) {
      const f = forward(srcEl.value, curGeo[0], curGeo[1], curGeo[2], getContext());
      const formatted = formatFieldValue(srcEl.value, f.v);
      aEl.value = formatted[0];
      bEl.value = formatted[1];
      hEl.value = f.hOut.toFixed(3);
    }
    update(false);
  });

  el("swap").addEventListener("click", () => {
    if (!curGeo) update(false);
    if (!curGeo) return;
    const oldSrc = srcEl.value;
    const oldDst = dstEl.value;
    srcEl.value = oldDst;
    dstEl.value = oldSrc;
    syncLabels();
    const f = forward(oldDst, curGeo[0], curGeo[1], curGeo[2], getContext());
    const formatted = formatFieldValue(oldDst, f.v);
    aEl.value = formatted[0];
    bEl.value = formatted[1];
    hEl.value = f.hOut.toFixed(3);
    update(false);
  });

  [aEl, bEl, hEl].forEach((inp) => {
    inp.addEventListener("keydown", (e) => {
      if (e.key === "Enter") update(true);
    });
  });

  toggleA.addEventListener("click", () => toggleDegFormat(aEl, "N", "S"));
  toggleB.addEventListener("click", () => toggleDegFormat(bEl, "E", "W"));

  document.querySelectorAll(".presets button").forEach((btn) => {
    btn.addEventListener("click", () => {
      srcEl.value = btn.dataset.src;
      dstEl.value = btn.dataset.dst;
      syncLabels();
      if (curGeo) {
        const f = forward(srcEl.value, curGeo[0], curGeo[1], curGeo[2], getContext());
        const formatted = formatFieldValue(srcEl.value, f.v);
        aEl.value = formatted[0];
        bEl.value = formatted[1];
      }
      update(false);
    });
  });

  [primEl, resEl].forEach((container) => {
    container.addEventListener("click", (e) => {
      const btn = e.target.closest(".cp");
      if (btn) copyText(btn.dataset.copy, btn);
    });
  });

  el("shareBtn").addEventListener("click", (e) => {
    copyText(window.location.href, e.currentTarget);
  });

  el("gps").addEventListener("click", () => {
    if (!navigator.geolocation) {
      hintEl.textContent = "Location is not available in this browser.";
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => setGeo(pos.coords.latitude, pos.coords.longitude, true, pos.coords.altitude || 0),
      () => { hintEl.textContent = "Location was blocked. Allow access or enter coordinates manually."; }
    );
  });

  aEl.addEventListener("paste", (e) => {
    const text = e.clipboardData?.getData("text") || "";
    const split = splitPastedPair(text);
    if (split) {
      e.preventDefault();
      aEl.value = split[0];
      bEl.value = split[1];
      update(true);
    }
  });

  siteEl.addEventListener("click", (e) => {
    const btn = e.target.closest("#useStGrid");
    if (btn && btn.dataset.grid) {
      dstEl.value = btn.dataset.grid;
      syncLabels();
      update(false);
    }
  });

  function looksLikeAngle(str) {
    return /^[+-]?\s*\d+(?:\.\d+)?(?:\s+\d+(?:\.\d+)?){0,2}\s*[NSEW°'"]*\s*$/i.test(str.trim()) ||
      /^\d+°\s*\d+['′]\s*(?:\d+(?:\.\d+)?["″]?)?\s*[NSEW]?$/i.test(str.trim());
  }

  const DEFAULT_HINT = "Accepts DD, DMS (3 08 20.4 N), or survey cardinals (S. 84220.573). Click the map or drag the pin.";

  function showMapStatus(msg, isError = false) {
    hintEl.textContent = msg;
    const mapMsg = el("mapmsg");
    if (mapMsg) {
      mapMsg.textContent = msg;
      mapMsg.style.borderColor = isError ? "var(--pin)" : "var(--acc)";
      mapMsg.style.color = isError ? "var(--pin)" : "var(--ink)";
      mapMsg.hidden = false;
      clearTimeout(showMapStatus._t);
      showMapStatus._t = setTimeout(() => { mapMsg.hidden = true; }, 3500);
    }
  }

  async function searchAddress() {
    const q = el("q").value.trim();
    if (!q) return;

    // Direct coordinate search only when both parts strictly look like coordinates
    const pair = splitPastedPair(q);
    if (pair && looksLikeAngle(pair[0]) && looksLikeAngle(pair[1])) {
      const lat = parseAngle(pair[0]);
      const lon = parseAngle(pair[1]);
      if (Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180) {
        hintEl.textContent = DEFAULT_HINT;
        const mapMsg = el("mapmsg");
        if (mapMsg) mapMsg.hidden = true;
        setGeo(lat, lon, true);
        return;
      }
    }

    showMapStatus(`Searching "${q}"...`, false);
    try {
      const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&viewbox=99.0,7.5,120.0,0.5&q=${encodeURIComponent(q)}`;
      const resp = await fetch(url, { headers: { Accept: "application/json" } });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const json = await resp.json();
      if (!json.length) {
        showMapStatus(`No place found for "${q}".`, true);
        return;
      }
      hintEl.textContent = DEFAULT_HINT;
      const mapMsg = el("mapmsg");
      if (mapMsg) mapMsg.hidden = true;
      setGeo(+json[0].lat, +json[0].lon, true);
    } catch (err) {
      showMapStatus(`Search unavailable (${err.message || "offline"}).`, true);
    }
  }

  el("qb").addEventListener("click", searchAddress);
  el("q").addEventListener("keydown", (e) => {
    if (e.key === "Enter") searchAddress();
  });

  syncLabels();
  return { setGeo, update, syncLabels };
}
