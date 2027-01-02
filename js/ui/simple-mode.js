// Simple Mode (beginner-friendly, task-oriented wizard) controller.
// Runs completely alongside Pro mode without modifying or removing any Pro features.

import { REGISTRY } from "../data/systems.js";
import { stateAt } from "../data/states.js";
import { forward, inverse, gridInfo } from "../core/converter.js";
import { formatDMS, formatSignedDMS, readInputPair } from "../core/formatters.js";
import { validateGeographicInput } from "../core/validation.js?v=21";
import { getGeoidN } from "../core/geoid.js?v=8";
import {
  MALAYSIA_STATES,
  parseSimplePaste,
  detectStateGrid,
  detectCoordinateMismatch,
  buildSimpleSummary
} from "../core/simple-helpers.js?v=22";
import { glossaryBtnHTML } from "./glossary-ui.js?v=21";

export function initSimpleMode({ mapView, getContext, onSwitchToPro, onSyncGeo, onInvalidState }) {
  const root = document.getElementById("simplePane");
  if (!root) return { setActive() {}, handleMapPick() { return false; } };

  let step = "home"; // "home" | "gps" | "plan"
  let selectedState = "Selangor";
  let lastGeo = null;

  function renderHome() {
    step = "home";
    root.innerHTML = `
      <div class="card simple-card">
        <h1 class="simple-title">What do you have?</h1>
        <p class="simple-sub">Pick your starting coordinates and we will convert them clearly in seconds.</p>
        <div class="simple-choices">
          <button type="button" class="simple-choice" data-go="gps">
            <strong>GPS / phone coordinates</strong>
            <span>Latitude &amp; longitude from Google Maps, a phone, or a drone (e.g. 3.139, 101.687)</span>
          </button>
          <button type="button" class="simple-choice" data-go="plan">
            <strong>Coordinates from a drawing / plan</strong>
            <span>East (E) and North (N) numbers from a land survey plan or CAD file</span>
          </button>
          <button type="button" class="simple-choice" data-go="bulk">
            <strong>A list of points (Excel / CSV)</strong>
            <span>Convert many rows at once from a spreadsheet or DXF file</span>
          </button>
        </div>
        <div class="simple-home-foot">
          <button type="button" class="link-btn" id="simpTryEx">Try an example (Kuala Lumpur)</button>
        </div>
      </div>
    `;
    root.querySelector('[data-go="gps"]')?.addEventListener("click", () => renderGps());
    root.querySelector('[data-go="plan"]')?.addEventListener("click", () => renderPlan());
    root.querySelector('[data-go="bulk"]')?.addEventListener("click", () => {
      onSwitchToPro?.("bulk", { highlightImport: true });
    });
    root.querySelector("#simpTryEx")?.addEventListener("click", () => {
      renderGps("3.1390000", "101.6869000", true);
    });
  }

  function renderGps(initLat = "", initLon = "", autoRun = false) {
    step = "gps";
    root.innerHTML = `
      <div class="card simple-card">
        <button type="button" class="g sm" id="simpBack">← Back</button>
        <h2 class="simple-step-title">GPS / phone coordinates</h2>
        <p class="note">Paste both numbers together (e.g. <code>3.139, 101.687</code>) into the first box and they split automatically.</p>
        <div class="two" style="margin-top:8px">
          <div>
            <label for="simpLat">Latitude</label>
            <input id="simpLat" placeholder="e.g. 3.139" inputmode="decimal">
          </div>
          <div>
            <label for="simpLon">Longitude</label>
            <input id="simpLon" placeholder="e.g. 101.687" inputmode="decimal">
          </div>
        </div>
        <div style="margin-top:8px;display:flex;flex-wrap:wrap;gap:6px">
          <button type="button" id="simpConvertBtn">Convert</button>
          <button type="button" class="g" id="simpGpsBtn">Use my location</button>
        </div>
        <div id="simpWarn"></div>
        <div id="simpOut"></div>
      </div>
    `;
    const latEl = root.querySelector("#simpLat");
    const lonEl = root.querySelector("#simpLon");
    if (latEl) latEl.value = String(initLat ?? "");
    if (lonEl) lonEl.value = String(initLon ?? "");

    const handlePasteOrSplit = (el) => {
      const parsed = parseSimplePaste(el.value);
      if (parsed) {
        latEl.value = String(parsed.lat);
        lonEl.value = String(parsed.lon);
        runGpsConvert();
      }
    };
    latEl?.addEventListener("paste", () => setTimeout(() => handlePasteOrSplit(latEl), 10));
    latEl?.addEventListener("change", () => {
      if (!lonEl.value.trim()) handlePasteOrSplit(latEl);
    });
    root.querySelector("#simpBack")?.addEventListener("click", renderHome);
    root.querySelector("#simpConvertBtn")?.addEventListener("click", runGpsConvert);
    root.querySelector("#simpGpsBtn")?.addEventListener("click", () => {
      if (!navigator.geolocation) {
        showWarn({ message: "Location services are not available in this browser." });
        return;
      }
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          latEl.value = pos.coords.latitude.toFixed(6);
          lonEl.value = pos.coords.longitude.toFixed(6);
          runGpsConvert();
        },
        () => showWarn({ message: "Could not read your phone location. Allow location permission or type coordinates manually." })
      );
    });
    if (autoRun) runGpsConvert();
  }

  function renderPlan(initE = "", initN = "", stateOverride = null) {
    step = "plan";
    if (stateOverride) selectedState = stateOverride;
    const stateOpts = MALAYSIA_STATES.map(
      (s) => `<option value="${s}"${s === selectedState ? " selected" : ""}>${s}</option>`
    ).join("");
    root.innerHTML = `
      <div class="card simple-card">
        <button type="button" class="g sm" id="simpBack">← Back</button>
        <h2 class="simple-step-title">Coordinates from a drawing / plan</h2>
        <p class="note">Choose the state on the plan (or click the map to auto-pick the state), then enter East (E) and North (N).</p>
        <label for="simpState" style="margin-top:8px">State / Federal Territory</label>
        <select id="simpState">${stateOpts}</select>
        <div class="two" style="margin-top:8px">
          <div>
            <label for="simpE">East (E, metres)</label>
            <input id="simpE" placeholder="e.g. 20018.581" inputmode="decimal">
          </div>
          <div>
            <label for="simpN">North (N, metres)</label>
            <input id="simpN" placeholder="e.g. -59832.693" inputmode="decimal">
          </div>
        </div>
        <div style="margin-top:8px;display:flex;flex-wrap:wrap;gap:6px">
          <button type="button" id="simpConvertBtn">Convert</button>
        </div>
        <div id="simpWarn"></div>
        <div id="simpOut"></div>
      </div>
    `;
    const eEl = root.querySelector("#simpE");
    const nEl = root.querySelector("#simpN");
    if (eEl) eEl.value = String(initE ?? "");
    if (nEl) nEl.value = String(initN ?? "");
    root.querySelector("#simpBack")?.addEventListener("click", renderHome);
    root.querySelector("#simpState")?.addEventListener("change", (e) => {
      selectedState = e.target.value;
    });
    root.querySelector("#simpConvertBtn")?.addEventListener("click", () => runPlanConvert(false));
  }

  function clearSimpleInvalid(warnObj) {
    lastGeo = null;
    showWarn(warnObj);
    const out = root.querySelector("#simpOut");
    if (out) out.innerHTML = "";
    mapView.clearPin?.();
    onInvalidState?.(warnObj?.message || "Invalid input");
  }

  function showWarn(warn) {
    const el = root.querySelector("#simpWarn");
    if (!el) return;
    if (!warn) {
      el.innerHTML = "";
      return;
    }
    const btns = [];
    if (warn.actionLabel) {
      btns.push(`<button type="button" class="sm" id="simpFixBtn">${warn.actionLabel}</button>`);
    }
    if (warn.allowOverride && warn.overrideLabel) {
      btns.push(`<button type="button" class="g sm" id="simpProceedPlanBtn">${warn.overrideLabel}</button>`);
    }
    const btnRow = btns.length
      ? `<div style="margin-top:6px;display:flex;flex-wrap:wrap;gap:6px">${btns.join("")}</div>`
      : "";
    el.innerHTML = `<div class="warn-banner" style="margin-top:8px" role="alert">${warn.message}${btnRow}</div>`;
    if (warn.action === "switch_to_gps") {
      root.querySelector("#simpFixBtn")?.addEventListener("click", () => {
        const rawA = root.querySelector("#simpE")?.value || "";
        const rawB = root.querySelector("#simpN")?.value || "";
        const a = parseFloat(rawA);
        const b = parseFloat(rawB);
        if (a > 90 && b >= 0 && b <= 90) renderGps(String(b), String(a), true);
        else if (b > 90 && a >= 0 && a <= 90) renderGps(String(a), String(b), true);
        else renderGps(rawA, rawB, false);
      });
    } else if (warn.action === "switch_to_plan") {
      root.querySelector("#simpFixBtn")?.addEventListener("click", () => {
        const rawA = root.querySelector("#simpLat")?.value || "";
        const rawB = root.querySelector("#simpLon")?.value || "";
        renderPlan(rawA, rawB);
      });
    } else if (warn.action === "switch_to_pro") {
      root.querySelector("#simpFixBtn")?.addEventListener("click", () => {
        onSwitchToPro?.("conv");
      });
    } else if (warn.action === "switch_state" && warn.suggestedState) {
      root.querySelector("#simpFixBtn")?.addEventListener("click", () => {
        const eVal = root.querySelector("#simpE")?.value || "";
        const nVal = root.querySelector("#simpN")?.value || "";
        renderPlan(eVal, nVal, warn.suggestedState);
        runPlanConvert(true);
      });
    }
    if (warn.allowOverride) {
      root.querySelector("#simpProceedPlanBtn")?.addEventListener("click", () => {
        runPlanConvert(true);
      });
    }
  }

  function renderResult({ mode, lat, lon, gridId, gridE, gridN, stateName, extraWarn = null }) {
    const out = root.querySelector("#simpOut");
    if (!out) return;
    lastGeo = [lat, lon, 0];
    const ctx = getContext();
    const detected = stateAt(lat, lon);
    const place = detected || "Malaysia";
    const gridName = REGISTRY[gridId]?.name || gridId;
    const summary = buildSimpleSummary({
      mode,
      locationName: place,
      lat,
      lon,
      gridName: gridName.replace(/\s*\(GDM2000.*\)/i, ""),
      gridE,
      gridN,
      stateName: stateName || detected
    });

    const copyVal =
      mode === "gps"
        ? `E ${gridE.toFixed(3)}, N ${gridN.toFixed(3)}`
        : `${lat.toFixed(6)}, ${lon.toFixed(6)}`;

    const info = gridInfo(gridId, lat, lon, 0, ctx);
    const rso = forward("rso", lat, lon, 0, ctx).v;
    const brso = forward("brso", lat, lon, 0, ctx).v;
    const utmZone = Math.floor((lon + 180) / 6) + 1;
    const utmId = utmZone >= 47 && utmZone <= 50 ? `utm${utmZone}` : "utm47";
    const utmV = forward(utmId, lat, lon, 0, ctx).v;
    const kertau = forward("kertau", lat, lon, 0, ctx).v;
    const geoidN = getGeoidN(lat, lon);

    const isEast = lon >= 106;
    showWarn(extraWarn);

    out.innerHTML = `
      <div class="simple-result">
        <p class="simple-summary">${summary}</p>
        <div class="simple-result-actions">
          <button type="button" id="simpCopyBtn">Copy</button>
          <button type="button" class="g" id="simpShowMapBtn">Show on map</button>
        </div>

        <details class="simple-tech">
          <summary>Technical details</summary>
          <div class="kv" style="margin-top:6px">
            <span>Datum ${glossaryBtnHTML("GDM2000")}</span><span class="mono">GDM2000 / WGS 84</span>
            <span>Lat / Lon (DMS)</span><span class="mono">${formatDMS(lat, "N", "S")} ${formatDMS(lon, "E", "W")}</span>
            <span>State grid ${glossaryBtnHTML("Cassini")}</span><span class="mono">${gridName}</span>
            ${!isEast
              ? `<span>Peninsula ${glossaryBtnHTML("RSO")}</span><span class="mono">E ${rso[0].toFixed(3)}, N ${rso[1].toFixed(3)}</span>
                 <span>Legacy ${glossaryBtnHTML("Kertau")}</span><span class="mono">E ${kertau[0].toFixed(3)}, N ${kertau[1].toFixed(3)}</span>`
              : `<span>Borneo ${glossaryBtnHTML("BRSO")}</span><span class="mono">E ${brso[0].toFixed(3)}, N ${brso[1].toFixed(3)}</span>
                 <span>Legacy ${glossaryBtnHTML("Timbalai")}</span><span class="mono">See Pro mode</span>`}
            <span>${glossaryBtnHTML("UTM")} ${utmZone}N</span><span class="mono">E ${utmV[0].toFixed(3)}, N ${utmV[1].toFixed(3)}</span>
            <span>Grid ${glossaryBtnHTML("convergence")}</span><span class="mono">${formatSignedDMS(info.conv)}</span>
            <span>Point ${glossaryBtnHTML("scaleFactor")}</span><span class="mono">${info.k.toFixed(6)}</span>
            ${geoidN != null ? `<span>${glossaryBtnHTML("geoid")} height (N)</span><span class="mono">${geoidN >= 0 ? "+" : ""}${geoidN.toFixed(3)} m</span>` : ""}
          </div>
        </details>

        <p class="simple-disclaimer">Preliminary engineering use only. For official or legal submission, verify with JUPEM / LJT.</p>
        <p class="simple-bridge">Need bulk conversion, traverse, or solar observation? <button type="button" class="link-btn" id="simpToPro">Switch to Pro mode.</button></p>
      </div>
    `;

    mapView.pin([lat, lon, 0]);
    mapView.fit([lat, lon, 0], 13);
    onSyncGeo?.(lat, lon, 0);

    root.querySelector("#simpCopyBtn")?.addEventListener("click", (e) => {
      navigator.clipboard?.writeText(copyVal).catch(() => {});
      e.target.textContent = "Copied";
      setTimeout(() => { e.target.textContent = "Copy"; }, 1400);
    });
    root.querySelector("#simpShowMapBtn")?.addEventListener("click", () => {
      mapView.fit([lat, lon, 0], 15);
      document.getElementById("mapcol")?.scrollIntoView({ behavior: "smooth" });
    });
    root.querySelector("#simpToPro")?.addEventListener("click", () => onSwitchToPro?.("conv"));
  }

  function runGpsConvert() {
    const rawA = root.querySelector("#simpLat")?.value || "";
    const rawB = root.querySelector("#simpLon")?.value || "";
    const mismatch = detectCoordinateMismatch({ mode: "gps", rawA, rawB });
    if (mismatch) {
      clearSimpleInvalid(mismatch);
      return;
    }
    const pair = readInputPair(true, rawA, rawB, "en");
    const check = validateGeographicInput(pair[0], pair[1]);
    if (!check.valid) {
      clearSimpleInvalid({ message: check.error });
      return;
    }
    const [lat, lon] = pair;
    const detected = stateAt(lat, lon);
    const gridId = detectStateGrid(detected, lon) || (lon >= 106 ? "brso" : "rso");
    const v = forward(gridId, lat, lon, 0, getContext()).v;
    renderResult({
      mode: "gps",
      lat,
      lon,
      gridId,
      gridE: v[0],
      gridN: v[1],
      stateName: detected,
      extraWarn: check.warning ? { message: check.warning } : null
    });
  }

  function runPlanConvert(forceProceed = false) {
    const rawA = root.querySelector("#simpE")?.value || "";
    const rawB = root.querySelector("#simpN")?.value || "";
    if (!forceProceed) {
      const preCheck = detectCoordinateMismatch({ mode: "plan", rawA, rawB, selectedState });
      if (preCheck) {
        clearSimpleInvalid(preCheck);
        return;
      }
    }
    const eVal = parseFloat(rawA);
    const nVal = parseFloat(rawB);
    if (!Number.isFinite(eVal) || !Number.isFinite(nVal)) {
      clearSimpleInvalid({ message: "Please enter numeric East (E) and North (N) values from your plan." });
      return;
    }
    const gridId = detectStateGrid(selectedState) || "cas_selangor";
    let lat, lon;
    try {
      [lat, lon] = inverse(gridId, eVal, nVal, 0, getContext());
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) throw new Error("bad");
    } catch (_) {
      clearSimpleInvalid({ message: "These numbers could not be converted using the selected state grid. Check the state and order of E / N." });
      return;
    }
    const actualState = stateAt(lat, lon);
    const postWarn = detectCoordinateMismatch({
      mode: "plan",
      rawA: forceProceed ? "999999" : rawA, // skip gps_in_plan re-trigger when user explicitly chose override
      rawB: forceProceed ? "999999" : rawB,
      selectedState,
      actualState,
      lat,
      lon
    });
    // Don't falsely trigger hugeForCassini from the dummy sentinel above
    const finalWarn = forceProceed && postWarn?.code === "magnitude_or_outside_my" && Math.hypot(eVal, nVal) <= 350000
      ? (lat < 0.5 || lat > 8.0 || lon < 98.0 || lon > 120.0 ? postWarn : null)
      : postWarn;
    renderResult({
      mode: "plan",
      lat,
      lon,
      gridId,
      gridE: eVal,
      gridN: nVal,
      stateName: selectedState,
      extraWarn: finalWarn
    });
  }

  renderHome();

  return {
    setActive(isActive) {
      root.hidden = !isActive;
    },
    handleMapPick(lat, lon) {
      if (step === "plan") {
        const st = stateAt(lat, lon);
        if (st && MALAYSIA_STATES.includes(st)) {
          selectedState = st;
          const sel = root.querySelector("#simpState");
          if (sel) sel.value = st;
          showWarn({ message: `Auto-detected state from map click: ${st}. Now enter E and N from your plan.` });
        }
        return true;
      }
      if (step === "gps") {
        const latEl = root.querySelector("#simpLat");
        const lonEl = root.querySelector("#simpLon");
        if (latEl && lonEl) {
          latEl.value = lat.toFixed(6);
          lonEl.value = lon.toFixed(6);
          runGpsConvert();
        }
        return true;
      }
      return false;
    },
    getLastGeo() {
      return lastGeo;
    }
  };
}
