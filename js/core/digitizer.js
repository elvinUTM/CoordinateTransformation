// Pure geomatic map digitizer core (zero DOM, 100% unit-testable):
// - Malaysian survey & due-diligence layer presets (ACI color + hex + default geometry)
// - Automatic GRS80 geodesic area (m², ft², acres, ha), perimeter, length, bearings & projected centroid
// - Parallel setback/ROW buffer polygon generator for utility/railway/drain polylines
// - Strict AutoCAD R12 DXF (AC1009), RFC 7946 GeoJSON, and Excel-ready CSV Feature Schedule exporters

import { vincentyInverse, polygonAreaM2, formatAzimuthDMS } from "./geodesy.js";

export const DIGITIZER_LAYERS = {
  LOT_BOUNDARY: { label: "Lot Boundary", geom: "Polygon", hex: "#dc2626", aci: 1 },
  PONDS:        { label: "Pond / Waterbody", geom: "Polygon", hex: "#2563eb", aci: 150 },
  BUILDINGS:    { label: "Building / Shed", geom: "Polygon", hex: "#0284c7", aci: 5 },
  TRACKS_SAND:  { label: "Sand / Estate Track", geom: "LineString", hex: "#ca8a04", aci: 2 },
  DRAINS:       { label: "Drain / Stream", geom: "LineString", hex: "#0891b2", aci: 4 },
  UTILITY:      { label: "Utility / Pipeline / Fence", geom: "LineString", hex: "#db2777", aci: 6 },
  FEATURES:     { label: "Point Feature (Culvert/Pole)", geom: "Point", hex: "#16a34a", aci: 3 }
};

/**
 * Compute geodesic and projected engineering metrics for a single digitized feature.
 * feature = { id, layer, name, type: "Polygon"|"LineString"|"Point", coords: [{lat, lon}, ...], bufferM?: number }
 */
export function computeFeatureMetrics(feature, crsId, forwardFn, ctx = {}) {
  const pts = Array.isArray(feature?.coords) ? feature.coords : [];
  if (!pts.length) return null;

  const projPts = pts.map((p) => {
    const res = forwardFn(crsId, p.lat, p.lon, 0, ctx);
    return res?.v || [NaN, NaN];
  });

  if (feature.type === "Point") {
    const p = pts[0];
    const [e, n] = projPts[0];
    return {
      type: "Point",
      vertexCount: 1,
      refLat: p.lat,
      refLon: p.lon,
      refE: e,
      refN: n,
      summaryText: `E ${e.toFixed(2)}, N ${n.toFixed(2)}`
    };
  }

  if (feature.type === "LineString") {
    let lengthM = 0;
    for (let i = 0; i + 1 < pts.length; i++) {
      lengthM += vincentyInverse(pts[i].lat, pts[i].lon, pts[i + 1].lat, pts[i + 1].lon).distance;
    }
    const midIdx = Math.floor(pts.length / 2);
    const firstBrg = pts.length >= 2
      ? vincentyInverse(pts[0].lat, pts[0].lon, pts[pts.length - 1].lat, pts[pts.length - 1].lon).fwdAzimuth
      : 0;
    const bufM = Number(feature.bufferM) > 0 ? Number(feature.bufferM) : 0;
    const rowAreaM2 = bufM > 0 ? lengthM * (bufM * 2) : 0;
    const rowAreaAcres = rowAreaM2 / 4046.8564224;
    const rowTag = bufM > 0 ? ` · ROW ${rowAreaM2.toFixed(0)} m² (${rowAreaAcres.toFixed(3)} ac)` : "";
    return {
      type: "LineString",
      vertexCount: pts.length,
      lengthM,
      lengthFt: lengthM * 3.280839895,
      rowAreaM2,
      rowAreaAcres,
      overallBearingDMS: formatAzimuthDMS(firstBrg),
      refLat: pts[midIdx].lat,
      refLon: pts[midIdx].lon,
      refE: projPts[midIdx][0],
      refN: projPts[midIdx][1],
      summaryText: `${lengthM.toFixed(1)} m (${formatAzimuthDMS(firstBrg)})${rowTag}`
    };
  }

  // Polygon
  let perimeterM = 0;
  for (let i = 0; i < pts.length; i++) {
    const j = (i + 1) % pts.length;
    perimeterM += vincentyInverse(pts[i].lat, pts[i].lon, pts[j].lat, pts[j].lon).distance;
  }
  const areaM2 = polygonAreaM2(pts);
  const areaFt2 = areaM2 * 10.7639104167;
  const areaAcres = areaM2 / 4046.8564224;
  const areaHa = areaM2 / 10000;
  const cLat = pts.reduce((s, p) => s + p.lat, 0) / pts.length;
  const cLon = pts.reduce((s, p) => s + p.lon, 0) / pts.length;
  const cProj = forwardFn(crsId, cLat, cLon, 0, ctx)?.v || [NaN, NaN];

  return {
    type: "Polygon",
    vertexCount: pts.length,
    areaM2,
    areaFt2,
    areaAcres,
    areaHa,
    perimeterM,
    refLat: cLat,
    refLon: cLon,
    refE: cProj[0],
    refN: cProj[1],
    summaryText: `${areaM2.toFixed(0)} m² (${areaAcres.toFixed(3)} ac) · perim ${perimeterM.toFixed(1)} m`
  };
}

/**
 * Build a closed parallel offset corridor polygon around projected [E, N] polyline vertices.
 */
export function buildOffsetCorridor(ptsEN, halfWidthM) {
  if (!Array.isArray(ptsEN) || ptsEN.length < 2 || !(halfWidthM > 0)) return [];
  const left = [];
  const right = [];
  for (let i = 0; i < ptsEN.length; i++) {
    let dx, dy;
    if (i === 0) {
      dx = ptsEN[1][0] - ptsEN[0][0];
      dy = ptsEN[1][1] - ptsEN[0][1];
    } else if (i === ptsEN.length - 1) {
      dx = ptsEN[i][0] - ptsEN[i - 1][0];
      dy = ptsEN[i][1] - ptsEN[i - 1][1];
    } else {
      dx = ptsEN[i + 1][0] - ptsEN[i - 1][0];
      dy = ptsEN[i + 1][1] - ptsEN[i - 1][1];
    }
    const len = Math.hypot(dx, dy);
    if (len < 1e-6) continue;
    const nx = -dy / len;
    const ny = dx / len;
    left.push([ptsEN[i][0] + nx * halfWidthM, ptsEN[i][1] + ny * halfWidthM]);
    right.push([ptsEN[i][0] - nx * halfWidthM, ptsEN[i][1] - ny * halfWidthM]);
  }
  return [...left, ...right.reverse()];
}

/**
 * Convert digitized features array to an RFC 7946 GeoJSON FeatureCollection with full geomatic metrics.
 */
export function exportDigitizedGeoJSON(features, crsId, forwardFn, ctx = {}, extraFeatures = []) {
  const outFeatures = [];
  for (const f of features || []) {
    const m = computeFeatureMetrics(f, crsId, forwardFn, ctx);
    if (!m) continue;
    let geometry;
    if (f.type === "Point") {
      geometry = { type: "Point", coordinates: [f.coords[0].lon, f.coords[0].lat] };
    } else if (f.type === "LineString") {
      geometry = { type: "LineString", coordinates: f.coords.map((p) => [p.lon, p.lat]) };
    } else {
      const ring = f.coords.map((p) => [p.lon, p.lat]);
      if (ring.length >= 3) ring.push(ring[0]);
      geometry = { type: "Polygon", coordinates: [ring] };
    }
    outFeatures.push({
      type: "Feature",
      properties: {
        id: f.id,
        layer: f.layer,
        name: f.name || f.id,
        crs: crsId,
        buffer_m: f.bufferM || 0,
        ...m
      },
      geometry
    });
  }

  return JSON.stringify(
    {
      type: "FeatureCollection",
      properties: {
        source: "MyTransform Pro Interactive Map Digitizer",
        target_crs: crsId,
        note: "Preliminary digitized features over satellite imagery; verify critical boundaries in the field."
      },
      features: [...outFeatures, ...(extraFeatures || [])]
    },
    null,
    2
  );
}

/**
 * Export Excel-ready CSV Feature Schedule / Quantity Take-Off for client reporting.
 */
export function exportDigitizedCSV(features, crsId, forwardFn, ctx = {}) {
  const header = [
    "ID", "Layer", "Type", "Label",
    "Area_m2", "Area_ft2", "Area_acres", "Area_ha",
    "Length_or_Perimeter_m", "Buffer_m",
    "Ref_Lat_WGS84", "Ref_Lon_WGS84", "Ref_E", "Ref_N", "CRS"
  ].join(",");

  const esc = (v) => {
    const s = String(v ?? "");
    return s.includes(",") || s.includes('"') ? `"${s.replace(/"/g, '""')}"` : s;
  };

  const rows = [header];
  for (const f of features || []) {
    const m = computeFeatureMetrics(f, crsId, forwardFn, ctx);
    if (!m) continue;
    rows.push([
      esc(f.id),
      esc(f.layer),
      esc(f.type),
      esc(f.name || f.id),
      m.areaM2 != null ? m.areaM2.toFixed(2) : "",
      m.areaFt2 != null ? m.areaFt2.toFixed(2) : "",
      m.areaAcres != null ? m.areaAcres.toFixed(4) : "",
      m.areaHa != null ? m.areaHa.toFixed(4) : "",
      m.perimeterM != null ? m.perimeterM.toFixed(3) : (m.lengthM != null ? m.lengthM.toFixed(3) : ""),
      f.bufferM > 0 ? f.bufferM : "",
      m.refLat.toFixed(7),
      m.refLon.toFixed(7),
      Number.isFinite(m.refE) ? m.refE.toFixed(3) : "",
      Number.isFinite(m.refN) ? m.refN.toFixed(3) : "",
      esc(crsId)
    ].join(","));
  }
  return rows.join("\n") + "\n";
}

/**
 * Serialize digitized features (with labels & optional line buffers) into strict AutoCAD R12 DXF (AC1009).
 */
export function exportDigitizedDXF(features, forwardFn, crsId, ctx = {}, opts = {}) {
  const labelHeight = Number(opts.labelHeight) || 3.0;
  const layerDefs = [
    ...Object.entries(DIGITIZER_LAYERS).map(([name, meta]) => [name, meta.aci]),
    ["BUFFER", 211],
    ["LABELS", 7]
  ];

  const lines = [
    "0", "SECTION", "2", "HEADER",
    "9", "$ACADVER", "1", "AC1009",
    "9", "$MEASUREMENT", "70", "1",
    "0", "ENDSEC",
    "0", "SECTION", "2", "TABLES",
    "0", "TABLE", "2", "LTYPE", "70", "1",
    "0", "LTYPE", "2", "CONTINUOUS", "70", "0", "3", "Solid line", "72", "65", "73", "0", "40", "0.0",
    "0", "ENDTAB",
    "0", "TABLE", "2", "LAYER", "70", String(layerDefs.length)
  ];

  for (const [name, aci] of layerDefs) {
    lines.push("0", "LAYER", "2", name, "70", "0", "62", String(aci), "6", "CONTINUOUS");
  }
  lines.push("0", "ENDTAB", "0", "ENDSEC", "0", "SECTION", "2", "ENTITIES");

  const emitPolyline = (layer, ptsEN, closed) => {
    if (ptsEN.length < 2) return;
    lines.push(
      "0", "POLYLINE", "8", layer, "66", "1",
      "10", "0.0", "20", "0.0", "30", "0.0",
      "70", closed ? "1" : "0"
    );
    for (const [e, n] of ptsEN) {
      lines.push("0", "VERTEX", "8", layer, "10", e.toFixed(3), "20", n.toFixed(3), "30", "0.0");
    }
    lines.push("0", "SEQEND", "8", layer);
  };

  for (const f of features || []) {
    const m = computeFeatureMetrics(f, crsId, forwardFn, ctx);
    if (!m) continue;
    const layer = DIGITIZER_LAYERS[f.layer] ? f.layer : "FEATURES";
    const ptsEN = f.coords
      .map((p) => forwardFn(crsId, p.lat, p.lon, 0, ctx)?.v)
      .filter((v) => v && Number.isFinite(v[0]) && Number.isFinite(v[1]));
    if (!ptsEN.length) continue;

    if (f.type === "Point") {
      lines.push(
        "0", "POINT", "8", layer,
        "10", ptsEN[0][0].toFixed(3),
        "20", ptsEN[0][1].toFixed(3),
        "30", "0.0"
      );
      lines.push(
        "0", "TEXT", "8", "LABELS",
        "10", (ptsEN[0][0] + 1.5).toFixed(3),
        "20", (ptsEN[0][1] + 1.5).toFixed(3),
        "30", "0.0",
        "40", labelHeight.toFixed(2),
        "1", f.name || f.id
      );
    } else if (f.type === "LineString") {
      emitPolyline(layer, ptsEN, false);
      if (f.bufferM > 0) {
        const corridor = buildOffsetCorridor(ptsEN, f.bufferM);
        if (corridor.length >= 4) emitPolyline("BUFFER", corridor, true);
      }
      lines.push(
        "0", "TEXT", "8", "LABELS",
        "10", m.refE.toFixed(3),
        "20", m.refN.toFixed(3),
        "30", "0.0",
        "40", labelHeight.toFixed(2),
        "1", `${f.name || f.id} (${m.lengthM.toFixed(1)}m)`
      );
    } else {
      emitPolyline(layer, ptsEN, true);
      lines.push(
        "0", "TEXT", "8", "LABELS",
        "10", m.refE.toFixed(3),
        "20", m.refN.toFixed(3),
        "30", "0.0",
        "40", labelHeight.toFixed(2),
        "1", `${f.name || f.id} (${m.areaAcres.toFixed(3)}ac / ${m.areaM2.toFixed(0)}m2)`
      );
    }
  }

  lines.push("0", "ENDSEC", "0", "EOF");
  return lines.join("\n") + "\n";
}
