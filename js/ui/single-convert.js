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
import { fetchElevation } from "../core/geodesy.js?v=12";
import { getGeoidN } from "../core/geoid.js?v=8";
import { validateGeographicInput, isOutsideRecommendedArea } from "../core/validation.js?v=19";

export function initSingleConverter({ mapView, getContext, onStateSync, onInvalidState }) {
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
  let elevTok = 0;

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
    const finite = Array.isArray(f?.v) && f.v.every(Number.isFinite) && Number.isFinite(f.hOut);
    const sub = [];
    let scaleK = null;

    if (!r.geo && finite) {
      const info = gridInfo(id, geo[0], geo[1], geo[2], ctx);
      scaleK = info.k;
      if (Number.isFinite(info.conv) && Number.isFinite(info.k)) {
        sub.push(`conv ${formatSignedDMS(info.conv)}`, `k ${info.k.toFixed(6)}`);
        if (Math.abs(geo[2]) > 1e-4 && Number.isFinite(info.csf)) {
          sub.push(`csf ${info.csf.toFixed(6)}`);
        }
      }
    }
    if (r.bw7) {
      sub.push("JUPEM 7-param Bursa-Wolf");
    }
    if (finite && Math.abs(f.hOut - geo[2]) > 1e-4) {
      sub.push(`h ${f.hOut.toFixed(3)} m`);
    }

    const outsideArea = isOutsideRecommendedArea(id, geo[0], geo[1], scaleK);
    const badgeHtml = isRecommended && !outsideArea
      ? '<span class="tag">suits this point</span>'
      : outsideArea
        ? '<span class="tag tag-warn">Outside recommended area</span>'
        : "";

    const desc = r.getDesc ? r.getDesc(ctx) : r.desc || "";
    const copyVal = finite ? formatCopyPair(Boolean(r.geo), f.v, f.hOut, axisOrder()) : "";
    const coordDisplay = finite
      ? formatCoordPair(Boolean(r.geo), f.v, gfmtEl.value, axisOrder())
      : '<span class="w">Out of projection domain</span>';
    const cardLine = !r.geo && finite ? `<small class="mono">${formatSurveyCardinal(f.v)}</small>` : "";

    return `
      <div class="row">
        <div class="nm">
          ${r.name}${badgeHtml}
          <small>${desc}</small>
        </div>
        <div class="vv">
          <div class="mono coord-val">${coordDisplay}</div>
          ${cardLine}
          <small>${sub.join(" · ")}</small>
        </div>
        ${finite ? `<button class="cp g" data-copy="${copyVal}">Copy</button>` : ""}
      </div>`;
  }

  function clearInvalidState(errorMsg) {
    revTok++;
    elevTok++;
    curGeo = null;
    primhEl.textContent = "Converted result";
    primEl.innerHTML = `<p class="w" role="alert">${errorMsg}</p>`;
    resEl.innerHTML = '<p class="note">No valid coordinate — enter valid coordinates above.</p>';
    siteEl.innerHTML = `<span>Status</span><span class="w">Invalid input — previous point cleared.</span>`;
    onInvalidState?.(errorMsg);
  }

  function paint(geo, detectedState, viaLabel, warningMsg = null) {
    const ctx = getContext();
    const dstId = dstEl.value;
    const prevOpen = resEl.querySelector("details")?.open ?? false;

    primhEl.textContent = `Converted result: ${REGISTRY[dstId].name}`;
    const warnHtml = warningMsg ? `<div class="warn-banner">${warningMsg}</div>` : "";
    primEl.innerHTML = warnHtml + buildSystemRow(dstId, geo, false);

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
      clearInvalidState('Could not read input values. For DMS use e.g. <code>3 08 20.4 N</code>.');
      return;
    }

    if (isGeo) {
      const check = validateGeographicInput(pair[0], pair[1]);
      if (!check.valid) {
        clearInvalidState(check.error);
        return;
      }
    }

    let geo;
    try {
      geo = inverse(srcId, pair[0], pair[1], hIn, getContext());
      if (!geo.every(Number.isFinite)) throw new Error("Non-finite coordinate");
    } catch (_) {
      clearInvalidState("This position cannot be converted from the chosen system.");
      return;
    }

    const geoCheck = validateGeographicInput(geo[0], geo[1]);
    if (!geoCheck.valid) {
      clearInvalidState(geoCheck.error);
      return;
    }

    curGeo = geo;
    mapView.pin(geo);
    paint(geo, stateAt(geo[0], geo[1]), "offline outline", geoCheck.warning);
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

  function showMapStatus(msg, { isError = false, sticky = false, retryFn = null } = {}) {
    hintEl.textContent = msg;
    const mapMsg = el("mapmsg");
    if (mapMsg) {
      mapMsg.innerHTML = "";
      const span = document.createElement("span");
      span.textContent = msg;
      mapMsg.appendChild(span);
      if (retryFn) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "g sm";
        btn.textContent = "Retry";
        btn.style.margin = "0 0 0 8px";
        btn.onclick = () => retryFn();
        mapMsg.appendChild(btn);
      }
      mapMsg.style.borderColor = isError ? "var(--pin)" : "var(--acc)";
      mapMsg.style.color = isError ? "var(--pin)" : "var(--ink)";
      mapMsg.hidden = false;
      clearTimeout(showMapStatus._t);
      if (!sticky) {
        showMapStatus._t = setTimeout(() => { mapMsg.hidden = true; }, 4500);
      }
    }
  }

  async function fetchJsonWithTimeout(url, timeoutMs = 6500) {
    const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
    try {
      const resp = await fetch(url, {
        headers: { Accept: "application/json" },
        ...(ctrl ? { signal: ctrl.signal } : {})
      });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      return await resp.json();
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  async function geocodePlace(q) {
    const errors = [];
    let anySucceeded = false;
    // 1. Primary: Nominatim (biased to Malaysia)
    try {
      const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&viewbox=99.0,7.5,120.0,0.5&q=${encodeURIComponent(q)}`;
      const json = await fetchJsonWithTimeout(url, 6000);
      anySucceeded = true;
      if (Array.isArray(json) && json.length) {
        return { lat: +json[0].lat, lon: +json[0].lon, label: json[0].display_name || q };
      }
      // Empty array -> continue to fallback providers
    } catch (e) {
      errors.push(e.message || "Nominatim");
    }
    // 2. Fallback: Photon (Komoot OSM geocoder)
    try {
      const url = `https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=1&lat=3.5&lon=102.0`;
      const json = await fetchJsonWithTimeout(url, 6000);
      anySucceeded = true;
      const feat = json?.features?.[0];
      if (feat?.geometry?.coordinates) {
        const [lon, lat] = feat.geometry.coordinates;
        return { lat, lon, label: feat.properties?.name || q };
      }
      // Empty features -> continue to Open-Meteo fallback
    } catch (e) {
      errors.push(e.message || "Photon");
    }
    // 3. Fallback: Open-Meteo Geocoding
    try {
      const firstToken = q.split(",")[0].trim();
      const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(firstToken)}&count=3&language=en&format=json`;
      const json = await fetchJsonWithTimeout(url, 6000);
      anySucceeded = true;
      const results = json?.results || [];
      if (results.length) {
        const my = results.find((r) => r.country_code === "MY") || results[0];
        return { lat: my.latitude, lon: my.longitude, label: `${my.name}${my.admin1 ? ", " + my.admin1 : ""}` };
      }
    } catch (e) {
      errors.push(e.message || "Open-Meteo");
    }
    if (anySucceeded) return null;
    throw new Error(errors[0] || "offline");
  }

  async function searchAddress() {
    const q = el("q").value.trim();
    if (!q) {
      showMapStatus("Enter an address, place name, or lat, lon to search.", { isError: true });
      return;
    }

    // Direct coordinate search only when both parts strictly look like coordinates
    const pair = splitPastedPair(q);
    if (pair && looksLikeAngle(pair[0]) && looksLikeAngle(pair[1])) {
      const lat = parseAngle(pair[0]);
      const lon = parseAngle(pair[1]);
      const check = validateGeographicInput(lat, lon);
      if (check.valid) {
        hintEl.textContent = DEFAULT_HINT;
        const mapMsg = el("mapmsg");
        if (mapMsg) mapMsg.hidden = true;
        setGeo(lat, lon, true);
        return;
      }
    }

    const qb = el("qb");
    if (qb) {
      qb.disabled = true;
      qb.textContent = "Searching...";
    }
    showMapStatus(`Searching "${q}"...`, { isError: false, sticky: true });
    try {
      const hit = await geocodePlace(q);
      if (!hit) {
        showMapStatus(`No results for "${q}". Try adding state or country (e.g. "Ipoh, Perak, Malaysia").`, {
          isError: true,
          sticky: true,
          retryFn: searchAddress
        });
        return;
      }
      hintEl.textContent = DEFAULT_HINT;
      showMapStatus(`Found: ${hit.label}`, { isError: false, sticky: false });
      setGeo(hit.lat, hit.lon, true);
    } catch (err) {
      showMapStatus(`Search failed (${err.message || "network error"}).`, {
        isError: true,
        sticky: true,
        retryFn: searchAddress
      });
    } finally {
      if (qb) {
        qb.disabled = false;
        qb.textContent = "Search";
      }
    }
  }

  el("qb").addEventListener("click", searchAddress);
  el("q").addEventListener("keydown", (e) => {
    if (e.key === "Enter") searchAddress();
  });

  function getState() {
    return {
      src: srcEl.value,
      dst: dstEl.value,
      a: aEl.value,
      b: bEl.value,
      h: hEl.value,
      gfmt: gfmtEl.value,
      axord: axordEl?.value || "en"
    };
  }

  function applyState(st, fit = true) {
    if (!st) return;
    if (st.src && REGISTRY[st.src]) srcEl.value = st.src;
    if (st.dst && REGISTRY[st.dst]) dstEl.value = st.dst;
    if (st.gfmt) gfmtEl.value = st.gfmt;
    if (st.axord && axordEl) axordEl.value = st.axord;
    syncLabels();
    if (st.a != null) aEl.value = String(st.a);
    if (st.b != null) bEl.value = String(st.b);
    if (st.h != null) hEl.value = String(st.h);
    update(fit);
  }

  syncLabels();
  return { setGeo, update, syncLabels, getState, applyState };
}
