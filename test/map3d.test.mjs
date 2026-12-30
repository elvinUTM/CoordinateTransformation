import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { buildMap3DStyle } from "../js/ui/map-3d.js";

describe("map-3d style builder", () => {
  it("builds style with AWS Terrarium DEM and OpenFreeMap 3D buildings visible by default", () => {
    const style = buildMap3DStyle("sat");
    assert.equal(style.version, 8);
    assert(style.sources.basemap.tiles[0].includes("World_Imagery"));
    assert.equal(style.sources.terrainDem.encoding, "terrarium");
    assert.equal(style.sources.openmaptiles.url, "https://tiles.openfreemap.org/planet");

    const bld = style.layers.find((l) => l.id === "3d-buildings");
    assert(bld);
    assert.equal(bld.type, "fill-extrusion");
    assert.equal(bld.layout.visibility, "visible");
    assert.equal(style.terrain.exaggeration, 1.35);
  });

  it("hides 3d-buildings when buildings option is false and switches basemap URL", () => {
    const style = buildMap3DStyle("osm", { buildings: false });
    assert(style.sources.basemap.tiles[0].includes("World_Street_Map"));
    const bld = style.layers.find((l) => l.id === "3d-buildings");
    assert.equal(bld.layout.visibility, "none");
  });
});
