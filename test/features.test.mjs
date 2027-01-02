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
    assert.deepEqual(summarizeFeatures(fc), {
      buildings: 1,
      roads: 1,
      contours: 0,
      waterways: 0,
      railways: 0,
      power: 0,
      total: 2
    });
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

    await assert.rejects(
      () => fetchOsmFeatures(b, {
        timeoutMs: 15,
        fetchImpl: (_url, init) => new Promise((_, reject) => {
          init.signal?.addEventListener("abort", () => {
            const err = new Error("Aborted");
            err.name = "AbortError";
            reject(err);
          });
        })
      }),
      /timed out/
    );
  });

  it("exports valid GeoJSON and strict AutoCAD R12 DXF (no LWPOLYLINE / code 90) with contours & 3DFACE terrain", () => {
    const fc = parseOverpassToGeoJSON(SAMPLE_OVERPASS);
    fc.features.push({
      type: "Feature",
      properties: { kind: "contour", elevation: 50, major: true },
      geometry: { type: "LineString", coordinates: [[101.711, 3.1578], [101.712, 3.1578]] }
    });
    const gjText = exportFeaturesGeoJSON(fc, { target_crs: "rso" });
    const parsed = JSON.parse(gjText);
    assert.equal(parsed.features.length, 3);
    assert.equal(parsed.properties.target_crs, "rso");

    const tris = [
      [[101.711, 3.1578, 48], [101.712, 3.1578, 50], [101.712, 3.1588, 52]]
    ];
    const dxf = exportFeaturesDXF(fc, forward, "rso", { epoch: "2000" }, { terrainTriangles: tris });
    assert(dxf.includes("$ACADVER\n1\nAC1009"));
    assert(!dxf.includes("LWPOLYLINE"), "Must not emit R2000 LWPOLYLINE");
    assert(!dxf.includes("\n90\n"), "Must not emit group code 90");
    assert(dxf.includes("\nPOLYLINE\n"));
    assert(dxf.includes("\nVERTEX\n"));
    assert(dxf.includes("\nSEQEND\n"));
    assert(dxf.includes("\nBUILDINGS\n"));
    assert(dxf.includes("\nROADS\n"));
    assert(dxf.includes("\nCONTOUR_MAJOR\n"));
    assert(dxf.includes("\nCONTOUR_LABEL\n"));
    assert(dxf.includes("\nTEXT\n"));
    assert(dxf.includes("\n3DFACE\n"));
    assert(dxf.includes("\nTERRAIN\n"));
    assert(dxf.includes("EOF"));
  });

  it("separates unpaved tracks onto TRACKS_SAND and exports waterway, railway, and powerline layers", () => {
    const infra = parseOverpassToGeoJSON({
      elements: [
        { type: "way", id: 1, tags: { highway: "track" }, geometry: [{ lat: 2.17, lon: 103.21 }, { lat: 2.171, lon: 103.211 }] },
        { type: "way", id: 2, tags: { waterway: "stream" }, geometry: [{ lat: 2.17, lon: 103.21 }, { lat: 2.172, lon: 103.212 }] },
        { type: "way", id: 3, tags: { railway: "rail" }, geometry: [{ lat: 2.17, lon: 103.21 }, { lat: 2.173, lon: 103.213 }] },
        { type: "way", id: 4, tags: { power: "line" }, geometry: [{ lat: 2.17, lon: 103.21 }, { lat: 2.174, lon: 103.214 }] }
      ]
    });
    const counts = summarizeFeatures(infra);
    assert.deepEqual(counts, { buildings: 0, roads: 1, contours: 0, waterways: 1, railways: 1, power: 1, total: 4 });

    const dxf = exportFeaturesDXF(infra, forward, "cas_johor", { epoch: "2000" });
    assert(dxf.includes("\nTRACKS_SAND\n"));
    assert(dxf.includes("\nWATERWAY\n"));
    assert(dxf.includes("\nRAILWAY\n"));
    assert(dxf.includes("\nPOWERLINE\n"));
  });
});
