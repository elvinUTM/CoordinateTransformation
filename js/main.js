// Application bootstrap: populates system dropdowns, restores URL hash state,
// wires tabs, and coordinates map, single converter, bulk table, and validator modules.

import { buildSelectOptionsHTML, REGISTRY } from "./data/systems.js";
import { stateAt, gridForState } from "./data/states.js";
import { forward } from "./core/converter.js";
import { loadGeoid, getGeoidN } from "./core/geoid.js?v=8";
import { createMapView } from "./ui/map-view.js?v=22";
import { createMap3D } from "./ui/map-3d.js?v=19";
import { initSingleConverter } from "./ui/single-convert.js?v=21";
import { initBulkTable } from "./ui/bulk-table.js?v=19";
import { initTraverseTool } from "./ui/traverse-line.js?v=10";
import { initSolarPanel } from "./ui/solar-panel.js?v=18";
import { initLotTools } from "./ui/lot-tools.js?v=20";
import { initProModal } from "./ui/pro-modal.js?v=19";
import { initProjectsUI } from "./ui/projects-ui.js?v=19";
import { initSimpleMode } from "./ui/simple-mode.js?v=22";
import { initGlossaryTooltips } from "./ui/glossary-ui.js?v=21";

function readHashState() {
  const hash = window.location.hash.replace(/^#/, "");
  const params = new URLSearchParams(hash);
  const lat = parseFloat(params.get("lat"));
  const lon = parseFloat(params.get("lon"));
  const h = parseFloat(params.get("h"));
  const zoom = parseInt(params.get("zoom"), 10);
  return {
    lat: Number.isFinite(lat) ? lat : null,
    lon: Number.isFinite(lon) ? lon : null,
    h: Number.isFinite(h) ? h : 0,
    src: params.get("src") || null,
    dst: params.get("dst") || null,
    gfmt: params.get("gfmt") || null,
    base: params.get("base") || "osm",
    zoom: Number.isFinite(zoom) ? zoom : 6
  };
}

function writeHashState(state) {
  const params = new URLSearchParams();
  if (Number.isFinite(state.lat)) params.set("lat", state.lat.toFixed(7));
  if (Number.isFinite(state.lon)) params.set("lon", state.lon.toFixed(7));
  if (Number.isFinite(state.h)) params.set("h", state.h.toFixed(3));
  if (state.src) params.set("src", state.src);
  if (state.dst) params.set("dst", state.dst);
  if (state.gfmt) params.set("gfmt", state.gfmt);
  if (state.base) params.set("base", state.base);
  if (Number.isFinite(state.zoom)) params.set("zoom", String(state.zoom));
  window.history.replaceState(null, "", `#${params.toString()}`);
}

function loadPrefs() {
  try {
    return JSON.parse(localStorage.getItem("mytransform_prefs") || "{}");
  } catch (_) {
    return {};
  }
}

function savePrefs(prefs) {
  try {
    localStorage.setItem("mytransform_prefs", JSON.stringify(prefs));
  } catch (_) {}
}

document.addEventListener("DOMContentLoaded", () => {
  const el = (id) => document.getElementById(id);

  // 1. Populate all CRS <select> elements
  const optionsHtml = buildSelectOptionsHTML();
  ["src", "dst", "bsrc", "bdst", "tsrc"].forEach((id) => {
    const sel = el(id);
    if (sel) sel.innerHTML = optionsHtml;
  });

  const prefs = loadPrefs();
  el("src").value = prefs.src && REGISTRY[prefs.src] ? prefs.src : "geo";
  el("bsrc").value = "geo";
  el("dst").value = prefs.dst && REGISTRY[prefs.dst] ? prefs.dst : "rso";
  el("bdst").value = "rso";
  el("tsrc").value = "cas_selangor";
  if (prefs.gfmt) el("gfmt").value = prefs.gfmt;
  if (prefs.axord && el("axord")) el("axord").value = prefs.axord;

  const hashNoticeEl = el("hashNotice");
  const hashNoticeTextEl = el("hashNoticeText");
  el("hashNoticeClose")?.addEventListener("click", () => {
    if (hashNoticeEl) hashNoticeEl.hidden = true;
  });

  function showHashNotice(msg) {
    if (!hashNoticeEl || !hashNoticeTextEl) return;
    hashNoticeTextEl.textContent = msg;
    hashNoticeEl.hidden = false;
  }

  // 2. Restore URL hash state if present (overrides saved prefs)
  const initial = readHashState();
  const badHashParams = [];
  if (initial.src) {
    if (REGISTRY[initial.src]) el("src").value = initial.src;
    else {
      el("src").value = "geo";
      badHashParams.push(`src="${initial.src}"`);
    }
  }
  if (initial.dst) {
    if (REGISTRY[initial.dst]) el("dst").value = initial.dst;
    else {
      el("dst").value = "rso";
      badHashParams.push(`dst="${initial.dst}"`);
    }
  }
  if (badHashParams.length) {
    showHashNotice(`Unrecognized URL parameter (${badHashParams.join(", ")}) — reverted to default CRS.`);
  }
  if (initial.gfmt && ["dd", "dms", "ddm"].includes(initial.gfmt)) el("gfmt").value = initial.gfmt;
  if (initial.lat != null && initial.lon != null) {
    el("src").value = "geo";
    el("a").value = initial.lat.toFixed(7);
    el("b").value = initial.lon.toFixed(7);
    el("h").value = String(initial.h);
  }

  ["src", "dst", "gfmt", "axord"].forEach((id) => {
    el(id)?.addEventListener("change", () => {
      savePrefs({
        src: el("src").value,
        dst: el("dst").value,
        gfmt: el("gfmt").value,
        axord: el("axord")?.value || "en"
      });
    });
  });

  const getContext = () => ({
    epoch: "2000",
    custom: [
      +el("c1").value,
      +el("c2").value,
      +el("c3").value || 0,
      +el("c4").value || 0
    ]
  });

  const urlState = {
    lat: initial.lat ?? 3.139,
    lon: initial.lon ?? 101.6869,
    h: initial.h ?? 0,
    src: el("src").value,
    dst: el("dst").value,
    gfmt: el("gfmt").value,
    base: initial.base,
    zoom: initial.zoom
  };

  let singleConv = null;
  let travTool = null;
  let lotTools = null;
  let simpleMode = null;
  let uiMode = "simple";
  let is3D = false;

  function updateMapReadout(lat, lon, h = null) {
    const ro = el("mapReadout");
    if (!ro) return;
    const st = stateAt(lat, lon);
    const gridId = gridForState(st, lon) || "rso";
    const g = forward(gridId, lat, lon, 0, getContext()).v;
    const label = REGISTRY[gridId]?.name.replace(" (GDM2000)", "").replace("GDM2000 / ", "") || gridId;
    const ne = el("axord")?.value === "ne";
    const coordStr = ne ? `N ${g[1].toFixed(3)}  E ${g[0].toFixed(3)}` : `E ${g[0].toFixed(3)}  N ${g[1].toFixed(3)}`;
    const hVal = h != null && Number.isFinite(h) ? h : (parseFloat(el("h")?.value) || 0);
    const geoidN = getGeoidN(lat, lon);
    const nStr = geoidN != null ? ` · N ${geoidN >= 0 ? "+" : ""}${geoidN.toFixed(2)} m` : "";
    ro.innerHTML = `<b>WGS 84:</b> ${lat.toFixed(7)}, ${lon.toFixed(7)}<br><b>${label}:</b> ${coordStr}<br><b>Height:</b> ${hVal.toFixed(3)} m${nStr}`;
    ro.hidden = false;
  }

  const map3D = createMap3D({
    containerId: "map3d",
    onPickGeo: (lat, lon, fit) => {
      singleConv?.setGeo(lat, lon, fit);
      updateMapReadout(lat, lon);
    },
    onSightlinePick: (lat, lon) => travTool?.handleMapPick(lat, lon),
    onMeasurePick: (lat, lon) => lotTools?.handleMapPick(lat, lon)
  });

  const mapView2D = createMapView({
    initialBase: initial.base,
    initialZoom: initial.zoom,
    onPickGeo: (lat, lon, fit) => {
      if (uiMode === "simple" && simpleMode?.handleMapPick(lat, lon)) {
        updateMapReadout(lat, lon);
        return;
      }
      singleConv?.setGeo(lat, lon, fit);
      updateMapReadout(lat, lon);
    },
    onSightlinePick: (lat, lon) => travTool?.handleMapPick(lat, lon),
    onMeasurePick: (lat, lon) => lotTools?.handleMapPick(lat, lon),
    onViewChange: ({ zoom, base }) => {
      urlState.zoom = zoom;
      urlState.base = base;
      writeHashState(urlState);
    }
  });

  // Unified proxy so single-convert, bulk-table, and traverse-line update both 2D and 3D seamlessly
  const mapView = {
    pin(g) { mapView2D.pin(g); map3D.pin(g); },
    clearPin() { mapView2D.clearPin(); },
    fit(g, z) { mapView2D.fit(g, z); map3D.fit(g); },
    setBase(b) { mapView2D.setBase(b); map3D.setBase(b); },
    getBase() { return mapView2D.getBase(); },
    getZoom() { return mapView2D.getZoom(); },
    setZoom(z) { mapView2D.setZoom(z); },
    bulkClear() { mapView2D.bulkClear(); },
    bulkAdd(g, l) { mapView2D.bulkAdd(g, l); },
    bulkFit() { mapView2D.bulkFit(); },
    setTraverse(s, fit) { mapView2D.setTraverse(s, fit); map3D.setTraverse(s); },
    clearTraverse() { mapView2D.clearTraverse(); map3D.clearTraverse(); },
    setSightline(p1, p2) { mapView2D.setSightline(p1, p2); map3D.setSightline(p1, p2); },
    clearSightline() { mapView2D.clearSightline(); map3D.clearSightline(); },
    setDrawMode(en) { mapView2D.setDrawMode(en); map3D.setDrawMode(en); },
    setMeasureMode(en) { mapView2D.setMeasureMode(en); map3D.setMeasureMode(en); },
    setMeasureGeometry(pts, mode) { mapView2D.setMeasureGeometry(pts, mode); },
    setSunRay(o, t, lbl) { mapView2D.setSunRay(o, t, lbl); map3D.setSunRay(o, t); },
    clearSunRay() { mapView2D.clearSunRay(); map3D.clearSunRay(); },
    loadKML(txt, color) { return mapView2D.loadKML(txt, color); },
    clearKML() { mapView2D.clearKML(); },
    setFeatures(gj) { mapView2D.setFeatures(gj); map3D.setFeatures(gj); },
    clearFeatures() { mapView2D.clearFeatures(); map3D.clearFeatures(); },
    setExtractPreview(p, opts) { mapView2D.setExtractPreview(p, opts); },
    clearExtractPreview() { mapView2D.clearExtractPreview(); },
    getMetersPerPixel() { return mapView2D.getMetersPerPixel(); },
    setDigitized(f, d) { mapView2D.setDigitized(f, d); map3D.setDigitized(f, d); },
    clearDigitized() { mapView2D.clearDigitized(); map3D.clearDigitized(); },
    updateSize() { mapView2D.updateSize(); map3D.resize(); }
  };

  el("base")?.addEventListener("change", () => {
    map3D.setBase(el("base").value);
  });

  const map3dBtn = el("map3dBtn");
  const bldWrap = el("bldWrap");
  const bldChk = el("bldChk");
  bldChk?.addEventListener("change", () => {
    map3D.setBuildings(bldChk.checked);
  });

  map3dBtn?.addEventListener("click", async () => {
    is3D = !is3D;
    const div2d = el("map");
    const div3d = el("map3d");
    if (is3D) {
      map3dBtn.textContent = "Loading 3D...";
      div2d.hidden = true;
      div3d.hidden = false;
      try {
        await map3D.show({
          lat: urlState.lat,
          lon: urlState.lon,
          zoom: mapView2D.getZoom(),
          base: el("base")?.value || "sat",
          buildings: bldChk ? bldChk.checked : true
        });
        map3dBtn.textContent = "2D Map";
        map3dBtn.classList.remove("g");
        if (bldWrap) bldWrap.hidden = false;
      } catch (err) {
        is3D = false;
        div3d.hidden = true;
        div2d.hidden = false;
        map3dBtn.textContent = "3D Terrain";
        if (bldWrap) bldWrap.hidden = true;
        const msg = el("mapmsg");
        if (msg) {
          msg.textContent = err.message || "3D Terrain unavailable offline.";
          msg.hidden = false;
        }
      }
    } else {
      div3d.hidden = true;
      div2d.hidden = false;
      map3dBtn.textContent = "3D Terrain";
      map3dBtn.classList.add("g");
      if (bldWrap) bldWrap.hidden = true;
      requestAnimationFrame(() => mapView2D.updateSize());
    }
  });

  singleConv = initSingleConverter({
    mapView,
    getContext,
    onStateSync: (s) => {
      Object.assign(urlState, s, { zoom: mapView.getZoom(), base: mapView.getBase() });
      writeHashState(urlState);
      updateMapReadout(s.lat, s.lon, s.h);
      lotTools?.refreshExtractPreview?.(false);
    },
    onInvalidState: () => {
      mapView.clearPin();
      const ro = el("mapReadout");
      if (ro) {
        ro.innerHTML = `<span class="w">Invalid input — no active point.</span>`;
        ro.hidden = false;
      }
    }
  });

  const bulkTable = initBulkTable({ mapView, getContext });
  travTool = initTraverseTool({ mapView, getContext });
  const solarPanel = initSolarPanel({
    mapView,
    getContext,
    getActiveGeo: () => [urlState.lat, urlState.lon, urlState.h]
  });
  lotTools = initLotTools({
    mapView,
    getContext,
    getCurrentGeo: () => [urlState.lat, urlState.lon, urlState.h]
  });
  initProModal();
  initProjectsUI({ singleConv, bulkTable });
  initGlossaryTooltips();

  function applyUiMode(mode, { persist = true, targetTab = null, highlightImport = false } = {}) {
    uiMode = mode === "pro" ? "pro" : "simple";
    const isSimple = uiMode === "simple";
    document.body.classList.toggle("simple-mode", isSimple);
    el("appRoot")?.classList.toggle("simple-mode", isSimple);
    const proWs = el("proWorkspace");
    if (proWs) proWs.hidden = isSimple;
    simpleMode?.setActive(isSimple);
    document.querySelectorAll("#modeSwitch button").forEach((b) => {
      b.classList.toggle("on", b.dataset.mode === uiMode);
    });
    if (persist) {
      try { localStorage.setItem("mytransform_ui_mode", uiMode); } catch (_) {}
    }
    if (!isSimple && targetTab) {
      document.querySelectorAll("#tabs button").forEach((b) => b.classList.toggle("on", b.dataset.p === targetTab));
      document.querySelectorAll(".pane").forEach((p) => p.classList.toggle("on", p.id === `p-${targetTab}`));
      if (targetTab === "solar") solarPanel.refresh();
      if (highlightImport && targetTab === "bulk") {
        const bulkCard = el("p-bulk")?.querySelector(".card");
        if (bulkCard) {
          bulkCard.classList.add("highlight-pulse");
          setTimeout(() => bulkCard.classList.remove("highlight-pulse"), 2200);
        }
      }
    }
    requestAnimationFrame(() => mapView.updateSize());
  }

  simpleMode = initSimpleMode({
    mapView,
    getContext,
    onSwitchToPro: (tab, opts) => applyUiMode("pro", { targetTab: tab || "conv", highlightImport: Boolean(opts?.highlightImport) }),
    onSyncGeo: (lat, lon, h) => {
      urlState.lat = lat;
      urlState.lon = lon;
      urlState.h = h || 0;
      updateMapReadout(lat, lon, h || 0);
    },
    onInvalidState: () => {
      mapView.clearPin();
      const ro = el("mapReadout");
      if (ro) {
        ro.innerHTML = `<span class="w">Invalid input — no active point.</span>`;
        ro.hidden = false;
      }
    }
  });

  document.querySelectorAll("#modeSwitch button").forEach((btn) => {
    btn.addEventListener("click", () => applyUiMode(btn.dataset.mode));
  });

  // Respect share hash state on initial load; otherwise default to saved preference or "simple"
  const hasShareHash = window.location.hash.length > 1 &&
    (initial.lat != null || initial.lon != null || initial.src != null || initial.dst != null);
  let savedMode = null;
  try { savedMode = localStorage.getItem("mytransform_ui_mode"); } catch (_) {}
  applyUiMode(hasShareHash ? "pro" : (savedMode || "simple"), { persist: false });

  // Live URL hash synchronization (hashchange)
  window.addEventListener("hashchange", () => {
    const next = readHashState();
    const bad = [];
    if (next.src) {
      if (REGISTRY[next.src]) el("src").value = next.src;
      else {
        el("src").value = "geo";
        bad.push(`src="${next.src}"`);
      }
    }
    if (next.dst) {
      if (REGISTRY[next.dst]) el("dst").value = next.dst;
      else {
        el("dst").value = "rso";
        bad.push(`dst="${next.dst}"`);
      }
    }
    if (bad.length) {
      showHashNotice(`Unrecognized URL parameter (${bad.join(", ")}) — reverted to default CRS.`);
    }
    if (next.gfmt && ["dd", "dms", "ddm"].includes(next.gfmt)) el("gfmt").value = next.gfmt;
    if (next.base) mapView.setBase(next.base);
    if (next.lat != null && next.lon != null) {
      if (uiMode === "simple") applyUiMode("pro", { persist: false });
      singleConv.setGeo(next.lat, next.lon, false, next.h);
      if (Number.isFinite(next.zoom)) {
        mapView.setZoom(next.zoom);
        urlState.zoom = next.zoom;
      }
    } else {
      singleConv.syncLabels();
      singleConv.update(false);
      if (Number.isFinite(next.zoom)) {
        mapView.setZoom(next.zoom);
        urlState.zoom = next.zoom;
      }
    }
  });

  // Load offline WMGEOID04 geoid grid and refresh readout when ready
  loadGeoid("vendor/wmgeoid04.sgf").then((g) => {
    if (g) singleConv?.update(false);
  });

  // Tabs
  document.querySelectorAll("#tabs button").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("#tabs button").forEach((b) => b.classList.remove("on"));
      document.querySelectorAll(".pane").forEach((p) => p.classList.remove("on"));
      btn.classList.add("on");
      el(`p-${btn.dataset.p}`).classList.add("on");
      if (btn.dataset.p === "solar") solarPanel.refresh();
    });
  });

  // Network badge
  const updateNet = () => {
    el("net").textContent = navigator.onLine ? "maps online" : "offline: maths only";
  };
  updateNet();
  window.addEventListener("online", updateNet);
  window.addEventListener("offline", updateNet);

  // Map hide / expand controls
  const appRoot = el("appRoot");
  const mapVisBtn = el("mapVisBtn");
  const mapExpBtn = el("mapExpBtn");
  let mapMode = prefs.mapMode || "normal"; // "normal" | "hidden" | "expanded"

  function applyMapMode(mode) {
    mapMode = mode;
    appRoot.classList.toggle("map-hidden", mode === "hidden");
    appRoot.classList.toggle("map-expanded", mode === "expanded");
    mapVisBtn.textContent = mode === "hidden" ? "Show map" : "Hide map";
    mapExpBtn.textContent = mode === "expanded" ? "Show panel" : "Expand map";
    savePrefs({ ...loadPrefs(), mapMode: mode });
    if (mode !== "hidden") {
      requestAnimationFrame(() => mapView.updateSize());
    }
  }

  mapVisBtn.addEventListener("click", () => {
    applyMapMode(mapMode === "hidden" ? "normal" : "hidden");
  });

  mapExpBtn.addEventListener("click", () => {
    applyMapMode(mapMode === "expanded" ? "normal" : "expanded");
  });

  if (mapMode !== "normal") applyMapMode(mapMode);

  // Initial conversion (only auto-run Pro convert when in Pro mode or share hash present)
  if (uiMode === "pro") {
    singleConv.update(initial.lat != null && initial.lon != null);
    if (initial.lat != null && initial.lon != null && Number.isFinite(initial.zoom)) {
      setTimeout(() => mapView.setZoom(initial.zoom), 350);
    }
  }
});
