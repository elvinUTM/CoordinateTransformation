import { describe, it } from "node:test";
import assert from "node:assert/strict";

import {
  boundsAroundPoint,
  buildOverpassQuery,
  parseOverpassToGeoJSON,
  fetchOsmFeatures,
  summarizeFeatures,
  exportFeaturesGeoJSON,
  exportFeaturesDXF
} from "../js/core/features.js";
import { forward } from "../js/core/converter.js";

const SAMPLE_OVERPASS = {
  elements: [
    {
      type: "way",
      id: 101,
      tags: { building: "commercial", name: "Menara Test", "building:levels": "12" },
      geometry: [
        { lat: 3.1578, lon: 101.7115 },
        { lat: 3.1578, lon: 101.7117 },
        { lat: 3.1580, lon: 101.7117 },
        { lat: 3.1580, lon: 101.7115 },
        { lat: 3.1578, lon: 101.7115 }
      ]
    },
    {
      type: "way",
      id: 202,
      tags: { highway: "primary", name: "Jalan Ampang" },
      geometry: [
        { lat: 3.1575, lon: 101.7110 },
        { lat: 3.1585, lon: 101.7120 }
      ]
    }
  ]
};

describe("GIS features (OSM Overpass extraction & export)", () => {
  it("computes clamped bounding box and builds Overpass QL query", () => {
    const b = boundsAroundPoint(3.1579, 101.7116, 200);
    assert(b.south < 3.1579 && b.north > 3.1579);
    assert(b.west < 101.7116 && b.east > 101.7116);

    const huge = boundsAroundPoint(3.1579, 101.7116, 50000);
    assert((huge.north - huge.south) * 111320 < 1700);

    const q = buildOverpassQuery(b, { buildings: true, roads: true });
    assert(q.includes('way["building"]'));
    assert(q.includes('way["highway"]'));
    assert.throws(() => buildOverpassQuery(b, { buildings: false, roads: false }));
  });

  it("parses Overpass JSON into GeoJSON and summarizes counts", () => {
    const fc = parseOverpassToGeoJSON(SAMPLE_OVERPASS);
    assert.equal(fc.type, "FeatureCollection");
    assert.equal(fc.features.length, 2);
    assert.equal(fc.features[0].geometry.type, "Polygon");
    assert.equal(fc.features[0].properties.name, "Menara Test");
    assert.equal(fc.features[1].geometry.type, "LineString");
    assert.deepEqual(summarizeFeatures(fc), { buildings: 1, roads: 1, total: 2 });
  });

  it("fetches features via injected fetchImpl and handles HTTP errors", async () => {
    const b = boundsAroundPoint(3.1579, 101.7116, 150);
    const fc = await fetchOsmFeatures(b, {
      buildings: true,
      fetchImpl: async () => ({ ok: true, json: async () => SAMPLE_OVERPASS })
    });
    assert.equal(fc.features.length, 2);

    await assert.rejects(
      () => fetchOsmFeatures(b, { fetchImpl: async () => ({ ok: false, status: 429 }) }),
      /429/
    );
  });

  it("exports valid GeoJSON and projected GDM2000 RSO DXF polylines", () => {
    const fc = parseOverpassToGeoJSON(SAMPLE_OVERPASS);
    const gjText = exportFeaturesGeoJSON(fc, { target_crs: "rso" });
    const parsed = JSON.parse(gjText);
    assert.equal(parsed.features.length, 2);
    assert.equal(parsed.properties.target_crs, "rso");

    const dxf = exportFeaturesDXF(fc, forward, "rso", { epoch: "2000" });
    assert(dxf.includes("LWPOLYLINE"));
    assert(dxf.includes("\nBUILDINGS\n"));
    assert(dxf.includes("\nROADS\n"));
    assert(dxf.includes("EOF"));
  });
});
