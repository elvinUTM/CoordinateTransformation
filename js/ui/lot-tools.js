// Lot & Map Tools module (offline-first alternative to JUPEM MyLOT):
// - Measure Distance (multi-segment GRS80 Vincenty length & bearing)
// - Measure Area & Perimeter (m², ft², acres, hectares) + boundary bearings & corner coordinates
// - Client-side KML overlay loader (with color picker and zoom-to-fit)

import { vincentyInverse, formatAzimuthDMS, polygonAreaM2 } from "../core/geodesy.js?v=12";
export { polygonAreaM2 };
import { forward } from "../core/converter.js";
import { stateAt, gridForState } from "../data/states.js";
import { buildSelectOptionsHTML } from "../data/systems.js";
import {
  boundsAroundPoint,
  fetchOsmFeatures,
  summarizeFeatures,
  exportFeaturesGeoJSON,
  exportFeaturesDXF
} from "../core/features.js?v=16";
import {
  fetchElevationGrid,
  generateContours,
  buildTerrainMeshTriangles
} from "../core/terrain.js?v=16";

export function initLotTools({ mapView, getContext, getCurrentGeo }) {
  const el = (id) => document.getElementById(id);
  const modeDistBtn = el("mDistBtn");
  const modeAreaBtn = el("mAreaBtn");
  const clrMeasBtn = el("mClrBtn");
  const measOutEl = el("measOut");
  const kmlFileEl = el("kmlFile");
  const kmlBtn = el("kmlBtn");
  const kmlClrBtn = el("kmlClrBtn");
  const kmlColorEl = el("kmlColor");
  const kmlStatusEl = el("kmlStatus");

  let mode = null; // null | "dist" | "area"
  let pts = [];

  function setMode(next) {
    mode = mode === next ? null : next;
    pts = [];
    mapView.setMeasureMode(Boolean(mode));
    mapView.setMeasureGeometry([], mode);
    modeDistBtn?.classList.toggle("g", mode !== "dist");
    modeAreaBtn?.classList.toggle("g", mode !== "area");
    if (mode === "dist") {
      measOutEl.innerHTML = '<span class="note">Click 2 or more points on the map to measure distance.</span>';
    } else if (mode === "area") {
      measOutEl.innerHTML = '<span class="note">Click 3 or more points on the map to measure lot area, perimeter &amp; bearings.</span>';
    } else {
      measOutEl.innerHTML = "";
    }
  }

  function renderMeasurement() {
    if (!pts.length) return;
    mapView.setMeasureGeometry(pts, mode);

    if (mode === "dist") {
      let total = 0;
      const segs = [];
      for (let i = 0; i + 1 < pts.length; i++) {
        const g = vincentyInverse(pts[i].lat, pts[i].lon, pts[i + 1].lat, pts[i + 1].lon);
        total += g.distance;
        segs.push(`P${i + 1}→P${i + 2}: ${g.distance.toFixed(3)} m (${formatAzimuthDMS(g.fwdAzimuth)})`);
      }
      measOutEl.innerHTML = `
        <div class="kv">
          <span>Points</span><span>${pts.length}</span>
          <span>Total distance</span><span class="mono"><b>${total.toFixed(3)} m</b> (${(total * 3.28084).toFixed(2)} ft)</span>
          ${total >= 1000 ? `<span>Kilometres</span><span class="mono">${(total / 1000).toFixed(4)} km</span>` : ""}
        </div>
        ${segs.length ? `<pre style="margin-top:6px;font-size:11.5px">${segs.join("\n")}</pre>` : ""}
      `;
      return;
    }

    if (mode === "area") {
      let perim = 0;
      const edges = [];
      if (pts.length >= 2) {
        const n = pts.length >= 3 ? pts.length : pts.length - 1;
        for (let i = 0; i < n; i++) {
          const j = (i + 1) % pts.length;
          const g = vincentyInverse(pts[i].lat, pts[i].lon, pts[j].lat, pts[j].lon);
          perim += g.distance;
          edges.push(`C${i + 1}→C${j + 1}: ${g.distance.toFixed(3)} m · ${formatAzimuthDMS(g.fwdAzimuth)}`);
        }
      }
      const area = polygonAreaM2(pts);
      const gridId = gridForState(stateAt(pts[0].lat, pts[0].lon), pts[0].lon) || "rso";
      const ctx = getContext();
      const corners = pts.map((p, i) => {
        const g = forward(gridId, p.lat, p.lon, 0, ctx).v;
        return `C${i + 1}: E ${g[0].toFixed(3)}, N ${g[1].toFixed(3)}`;
      });

      measOutEl.innerHTML = `
        <div class="kv">
          <span>Corners</span><span>${pts.length}</span>
          <span>Perimeter</span><span class="mono">${perim.toFixed(3)} m (${(perim * 3.28084).toFixed(2)} ft)</span>
          ${pts.length >= 3 ? `
            <span>Area (m²)</span><span class="mono"><b>${area.toFixed(2)} m²</b></span>
            <span>Area (ft²)</span><span class="mono">${(area * 10.7639104).toFixed(2)} ft²</span>
            <span>Acres / Hectares</span><span class="mono">${(area / 4046.8564224).toFixed(4)} ac · ${(area / 10000).toFixed(4)} ha</span>
          ` : ""}
        </div>
        ${edges.length ? `<pre style="margin-top:6px;font-size:11.5px">${edges.join("\n")}\n\n${corners.join("\n")}</pre>` : ""}
      `;
    }
  }

  modeDistBtn?.addEventListener("click", () => setMode("dist"));
  modeAreaBtn?.addEventListener("click", () => setMode("area"));
  clrMeasBtn?.addEventListener("click", () => {
    mode = null;
    pts = [];
    mapView.setMeasureMode(false);
    mapView.setMeasureGeometry([], null);
    modeDistBtn?.classList.add("g");
    modeAreaBtn?.classList.add("g");
    measOutEl.innerHTML = "";
  });

  kmlBtn?.addEventListener("click", () => kmlFileEl?.click());
  kmlFileEl?.addEventListener("change", () => {
    const f = kmlFileEl.files?.[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const count = mapView.loadKML(String(reader.result || ""), kmlColorEl?.value || "#2563eb");
        if (kmlStatusEl) kmlStatusEl.textContent = `Loaded ${f.name} (${count} feature(s)).`;
      } catch (err) {
        if (kmlStatusEl) kmlStatusEl.textContent = `Could not parse KML: ${err.message}`;
      }
    };
    reader.readAsText(f);
    kmlFileEl.value = "";
  });

  kmlClrBtn?.addEventListener("click", () => {
    mapView.clearKML();
    if (kmlStatusEl) kmlStatusEl.textContent = "";
  });

  // --- Extract GIS & Terrain (OSM Overpass + DEM Contours & 3D Terrain -> GeoJSON / AutoCAD R12 DXF) ---
  const featRadiusEl = el("featRadius");
  const featContourIntEl = el("featContourInt");
  const featCrsEl = el("featCrs");
  const featBldEl = el("featBld");
  const featRoadEl = el("featRoad");
  const featContourEl = el("featContour");
  const featTerrainEl = el("featTerrain");
  const featFetchBtn = el("featFetchBtn");
  const featGeoJsonBtn = el("featGeoJsonBtn");
  const featDxfBtn = el("featDxfBtn");
  const featClrBtn = el("featClrBtn");
  const featStatusEl = el("featStatus");

  let extractedGeoJSON = null;
  let extractedTerrainTriangles = [];

  if (featCrsEl) {
    featCrsEl.innerHTML = buildSelectOptionsHTML();
    featCrsEl.value = "rso";
  }

  function downloadText(filename, content, mime) {
    const blob = new Blob([content], { type: mime });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1500);
  }

  featFetchBtn?.addEventListener("click", async () => {
    const g = getCurrentGeo?.();
    if (!g) return;
    const radiusM = Number(featRadiusEl?.value) || 200;
    const contourInt = Number(featContourIntEl?.value) || 2;
    const buildings = Boolean(featBldEl?.checked);
    const roads = Boolean(featRoadEl?.checked);
    const wantContours = Boolean(featContourEl?.checked);
    const wantTerrain = Boolean(featTerrainEl?.checked);
    if (!buildings && !roads && !wantContours && !wantTerrain) {
      if (featStatusEl) featStatusEl.innerHTML = '<span class="w">Select at least one layer (Buildings, Roads, Contours, or 3D Terrain).</span>';
      return;
    }
    const autoGrid = gridForState(stateAt(g[0], g[1]), g[1]);
    if (autoGrid && featCrsEl && featCrsEl.value === "rso") {
      featCrsEl.value = autoGrid;
    }
    featFetchBtn.disabled = true;
    featFetchBtn.textContent = "Fetching...";
    if (featStatusEl) featStatusEl.textContent = `Fetching GIS & terrain (${radiusM} m radius)...`;
    try {
      const bounds = boundsAroundPoint(g[0], g[1], radiusM);
      const osmPromise = buildings || roads
        ? fetchOsmFeatures(bounds, { buildings, roads })
        : Promise.resolve({ type: "FeatureCollection", features: [] });
      const elevPromise = wantContours || wantTerrain
        ? fetchElevationGrid(bounds, { cols: 15, rows: 15 })
        : Promise.resolve(null);

      const [osmFc, elevGrid] = await Promise.all([osmPromise, elevPromise]);
      const contourFc = wantContours && elevGrid
        ? generateContours(elevGrid, contourInt, 5)
        : { type: "FeatureCollection", features: [] };

      extractedGeoJSON = {
        type: "FeatureCollection",
        features: [...osmFc.features, ...contourFc.features]
      };
      extractedTerrainTriangles = wantTerrain && elevGrid
        ? buildTerrainMeshTriangles(elevGrid)
        : [];

      const counts = summarizeFeatures(extractedGeoJSON);
      const hasAny = counts.total > 0 || extractedTerrainTriangles.length > 0;
      mapView.setFeatures(extractedGeoJSON);
      if (featGeoJsonBtn) featGeoJsonBtn.disabled = counts.total === 0;
      if (featDxfBtn) featDxfBtn.disabled = !hasAny;

      if (featStatusEl) {
        const parts = [];
        if (buildings) parts.push(`${counts.buildings} building(s)`);
        if (roads) parts.push(`${counts.roads} road(s)`);
        if (wantContours) parts.push(`${counts.contours} contour(s) @ ${contourInt}m`);
        if (wantTerrain) parts.push(`${extractedTerrainTriangles.length} 3DFACE terrain mesh`);
        const elevRange = elevGrid ? ` · Elev ${elevGrid.minZ.toFixed(1)}–${elevGrid.maxZ.toFixed(1)} m` : "";
        featStatusEl.textContent = hasAny
          ? `Extracted ${parts.join(", ")}${elevRange}. Ready to export.`
          : "No features found in this radius. Try increasing the radius.";
      }
    } catch (err) {
      if (featStatusEl) featStatusEl.innerHTML = `<span class="w">${err.message}</span>`;
    } finally {
      featFetchBtn.disabled = false;
      featFetchBtn.textContent = "Fetch around pin";
    }
  });

  featGeoJsonBtn?.addEventListener("click", () => {
    if (!extractedGeoJSON) return;
    const text = exportFeaturesGeoJSON(extractedGeoJSON, {
      target_crs: featCrsEl?.value || "rso"
    });
    downloadText("gis-terrain-wgs84.geojson", text, "application/geo+json");
  });

  featDxfBtn?.addEventListener("click", () => {
    if (!extractedGeoJSON && !extractedTerrainTriangles.length) return;
    const crsId = featCrsEl?.value || "rso";
    const dxf = exportFeaturesDXF(
      extractedGeoJSON || { type: "FeatureCollection", features: [] },
      forward,
      crsId,
      getContext(),
      { terrainTriangles: extractedTerrainTriangles }
    );
    downloadText(`topo-gis-${crsId}.dxf`, dxf, "application/dxf");
  });

  featClrBtn?.addEventListener("click", () => {
    extractedGeoJSON = null;
    extractedTerrainTriangles = [];
    mapView.clearFeatures();
    if (featGeoJsonBtn) featGeoJsonBtn.disabled = true;
    if (featDxfBtn) featDxfBtn.disabled = true;
    if (featStatusEl) featStatusEl.textContent = "Cleared.";
  });

  return {
    handleMapPick(lat, lon) {
      if (!mode) return false;
      pts.push({ lat, lon });
      renderMeasurement();
      return true;
    },
    isMeasuring() {
      return Boolean(mode);
    }
  };
}
