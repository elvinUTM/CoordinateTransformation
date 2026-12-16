// Application bootstrap: populates system dropdowns, restores URL hash state,
// wires tabs, and coordinates map, single converter, bulk table, and validator modules.

import { buildSelectOptionsHTML, REGISTRY } from "./data/systems.js";
import { stateAt, gridForState } from "./data/states.js";
import { forward } from "./core/converter.js";
import { createMapView } from "./ui/map-view.js";
import { initSingleConverter } from "./ui/single-convert.js";
import { initBulkTable } from "./ui/bulk-table.js";
import { initTraverseTool } from "./ui/traverse-line.js";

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

  // 2. Restore URL hash state if present (overrides saved prefs)
  const initial = readHashState();
  if (initial.src && REGISTRY[initial.src]) el("src").value = initial.src;
  if (initial.dst && REGISTRY[initial.dst]) el("dst").value = initial.dst;
  if (initial.gfmt) el("gfmt").value = initial.gfmt;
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

  function updateMapReadout(lat, lon) {
    const ro = el("mapReadout");
    if (!ro) return;
    const st = stateAt(lat, lon);
    const gridId = gridForState(st, lon) || "rso";
    const g = forward(gridId, lat, lon, 0, getContext()).v;
    const label = REGISTRY[gridId]?.name.replace("GDM2000 / ", "") || gridId;
    const ne = el("axord")?.value === "ne";
    const coordStr = ne ? `N ${g[1].toFixed(3)}  E ${g[0].toFixed(3)}` : `E ${g[0].toFixed(3)}  N ${g[1].toFixed(3)}`;
    ro.innerHTML = `<b>WGS 84:</b> ${lat.toFixed(7)}, ${lon.toFixed(7)}<br><b>${label}:</b> ${coordStr}`;
    ro.hidden = false;
  }

  const mapView = createMapView({
    initialBase: initial.base,
    initialZoom: initial.zoom,
    onPickGeo: (lat, lon, fit) => {
      singleConv?.setGeo(lat, lon, fit);
      updateMapReadout(lat, lon);
    },
    onSightlinePick: (lat, lon) => travTool?.handleMapPick(lat, lon),
    onViewChange: ({ zoom, base }) => {
      urlState.zoom = zoom;
      urlState.base = base;
      writeHashState(urlState);
    }
  });

  singleConv = initSingleConverter({
    mapView,
    getContext,
    onStateSync: (s) => {
      Object.assign(urlState, s, { zoom: mapView.getZoom(), base: mapView.getBase() });
      writeHashState(urlState);
      updateMapReadout(s.lat, s.lon);
    }
  });

  initBulkTable({ mapView, getContext });
  travTool = initTraverseTool({ mapView, getContext });

  // Tabs
  document.querySelectorAll("#tabs button").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("#tabs button").forEach((b) => b.classList.remove("on"));
      document.querySelectorAll(".pane").forEach((p) => p.classList.remove("on"));
      btn.classList.add("on");
      el(`p-${btn.dataset.p}`).classList.add("on");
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

  // Initial conversion
  singleConv.update(initial.lat != null && initial.lon != null);
});
