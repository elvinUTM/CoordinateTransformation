import { describe, it } from "node:test";
import assert from "node:assert/strict";

import {
  DIGITIZER_LAYERS,
  computeFeatureMetrics,
  buildOffsetCorridor,
  exportDigitizedGeoJSON,
  exportDigitizedCSV,
  exportDigitizedDXF
} from "../js/core/digitizer.js";
import { forward } from "../js/core/converter.js";

const SAMPLE_FEATURES = [
  {
    id: "F1",
    layer: "PONDS",
    name: "Estate Pond 1",
    type: "Polygon",
    coords: [
      { lat: 2.1770, lon: 103.2100 },
      { lat: 2.1770, lon: 103.2110 },
      { lat: 2.1780, lon: 103.2110 },
      { lat: 2.1780, lon: 103.2100 }
    ]
  },
  {
    id: "F2",
    layer: "TRACKS_SAND",
    name: "Sand Track A",
    type: "LineString",
    bufferM: 10,
    coords: [
      { lat: 2.1760, lon: 103.2090 },
      { lat: 2.1760, lon: 103.2100 }
    ]
  },
  {
    id: "F3",
    layer: "FEATURES",
    name: "Culvert C1",
    type: "Point",
    coords: [{ lat: 2.1765, lon: 103.2105 }]
  }
];

describe("interactive map digitizer core", () => {
  it("computes geodesic area, length, and Johor Cassini metrics for Polygon, Line, and Point", () => {
    const polyM = computeFeatureMetrics(SAMPLE_FEATURES[0], "cas_johor", forward, { epoch: "2000" });
    assert(polyM.areaM2 > 12000 && polyM.areaM2 < 12600);
    assert(polyM.areaAcres > 2.9 && polyM.areaAcres < 3.2);
    assert(polyM.perimeterM > 440 && polyM.perimeterM < 450);

    const lineM = computeFeatureMetrics(SAMPLE_FEATURES[1], "cas_johor", forward, { epoch: "2000" });
    assert(lineM.lengthM > 110 && lineM.lengthM < 112);
    assert(lineM.rowAreaM2 > 2200 && lineM.rowAreaM2 < 2240);
    assert(lineM.summaryText.includes("ROW "));

    const ptM = computeFeatureMetrics(SAMPLE_FEATURES[2], "cas_johor", forward, { epoch: "2000" });
    assert(Number.isFinite(ptM.refE) && Number.isFinite(ptM.refN));
  });

  it("builds parallel offset corridor buffer polygon", () => {
    const buf = buildOffsetCorridor([[0, 0], [100, 0]], 20);
    assert.equal(buf.length, 4);
    assert.deepEqual(buf[0], [0, 20]);
    assert.deepEqual(buf[3], [0, -20]);
  });

  it("exports valid GeoJSON, Excel CSV schedule, and strict AutoCAD R12 DXF with labels & buffers", () => {
    const gj = JSON.parse(exportDigitizedGeoJSON(SAMPLE_FEATURES, "cas_johor", forward, { epoch: "2000" }));
    assert.equal(gj.type, "FeatureCollection");
    assert.equal(gj.features.length, 3);
    assert.equal(gj.features[0].geometry.type, "Polygon");
    assert.equal(gj.features[0].geometry.coordinates[0].length, 5); // closed ring

    const csv = exportDigitizedCSV(SAMPLE_FEATURES, "cas_johor", forward, { epoch: "2000" });
    assert(csv.includes("Estate Pond 1"));
    assert(csv.includes("Sand Track A"));
    assert(csv.includes("Culvert C1"));
    assert(csv.includes("cas_johor"));

    const dxf = exportDigitizedDXF(SAMPLE_FEATURES, forward, "cas_johor", { epoch: "2000" });
    assert(dxf.includes("$ACADVER\n1\nAC1009"));
    assert(!dxf.includes("LWPOLYLINE"));
    assert(!dxf.includes("\n90\n"));
    assert(dxf.includes("\nPONDS\n"));
    assert(dxf.includes("\nTRACKS_SAND\n"));
    assert(dxf.includes("\nBUFFER\n"));
    assert(dxf.includes("\nLABELS\n"));
    assert(dxf.includes("\nPOINT\n"));
    assert(dxf.includes("Estate Pond 1"));
    assert(dxf.includes("EOF"));
    assert(Object.keys(DIGITIZER_LAYERS).length >= 7);
  });

  it("handles edge cases: empty coords, CSV quoting, unknown layer fallback, and merged extraFeatures", () => {
    assert.equal(computeFeatureMetrics({ id: "E0", type: "Point", coords: [] }, "cas_johor", forward), null);
    assert.deepEqual(buildOffsetCorridor([[0, 0]], 10), []);

    const tricky = [
      { id: "F9", layer: "UNKNOWN_CUSTOM", name: 'Pond "A", North', type: "Point", coords: [{ lat: 2.177, lon: 103.21 }] }
    ];
    const csv = exportDigitizedCSV(tricky, "cas_johor", forward, { epoch: "2000" });
    assert(csv.includes('"Pond ""A"", North"'));

    const dxf = exportDigitizedDXF(tricky, forward, "cas_johor", { epoch: "2000" });
    assert(dxf.includes("\nPOINT\n8\nFEATURES\n"));

    const gj = JSON.parse(exportDigitizedGeoJSON(tricky, "cas_johor", forward, { epoch: "2000" }, [{ type: "Feature", properties: { kind: "contour" }, geometry: { type: "LineString", coordinates: [[103.2, 2.17], [103.21, 2.17]] } }]));
    assert.equal(gj.features.length, 2);
  });
});
