import { describe, it } from "node:test";
import assert from "node:assert/strict";

import {
  buildElevationGridCoords,
  fetchElevationGrid,
  generateContours,
  buildTerrainMeshTriangles
} from "../js/core/terrain.js";

describe("terrain & contour generator", () => {
  it("builds clamped elevation grid coordinates and fetches via DI", async () => {
    const bounds = { south: 3.15, west: 101.70, north: 3.16, east: 101.71 };
    const coords = buildElevationGridCoords(bounds, 5, 5);
    assert.equal(coords.cols, 5);
    assert.equal(coords.rows, 5);
    assert.equal(coords.lats[0], 3.15);
    assert.equal(coords.lats[4], 3.16);

    const grid = await fetchElevationGrid(bounds, {
      cols: 5,
      rows: 5,
      fetchImpl: async (url) => {
        const latParam = new URL(url).searchParams.get("latitude").split(",");
        return {
          ok: true,
          json: async () => ({ elevation: latParam.map((_, i) => 40 + i) })
        };
      }
    });
    assert.equal(grid.z.length, 5);
    assert.equal(grid.z[0].length, 5);
    assert.equal(grid.minZ, 40);
    assert.equal(grid.maxZ, 64);
  });

  it("generates stitched minor and major contours using Marching Squares", () => {
    // 5x5 sloped hill: z increases linearly with row from 10 m to 30 m
    const lats = [3.150, 3.152, 3.154, 3.156, 3.158];
    const lons = [101.700, 101.702, 101.704, 101.706, 101.708];
    const z = lats.map((_, j) => lons.map(() => 10 + j * 5));
    const grid = { cols: 5, rows: 5, lats, lons, z, minZ: 10, maxZ: 30 };

    const fc = generateContours(grid, 2, 5);
    assert.equal(fc.type, "FeatureCollection");
    assert(fc.features.length >= 8, `Expected >= 8 stitched contours, got ${fc.features.length}`);
    // Each stitched contour across 4 columns should have 5 vertices
    const mid = fc.features.find((f) => f.properties.elevation === 20);
    assert(mid, "Expected 20m major contour");
    assert.equal(mid.properties.major, true);
    assert.equal(mid.geometry.coordinates.length, 5);

    const minor = fc.features.find((f) => f.properties.elevation === 14);
    assert(minor, "Expected 14m minor contour");
    assert.equal(minor.properties.major, false);
  });

  it("builds 3D terrain mesh triangles (2 per grid cell)", () => {
    const lats = [3.15, 3.16, 3.17];
    const lons = [101.70, 101.71, 101.72];
    const z = [
      [10, 12, 14],
      [15, 17, 19],
      [20, 22, 24]
    ];
    const tris = buildTerrainMeshTriangles({ cols: 3, rows: 3, lats, lons, z });
    assert.equal(tris.length, 8); // 2x2 cells * 2 triangles
    assert.equal(tris[0].length, 3);
    assert.deepEqual(tris[0][0], [101.70, 3.15, 10]);
  });

  it("retries once on HTTP 429 and returns empty contours for flat terrain", async () => {
    const bounds = { south: 3.15, west: 101.70, north: 3.16, east: 101.71 };
    let calls = 0;
    const grid = await fetchElevationGrid(bounds, {
      cols: 3,
      rows: 3,
      retryDelayMs: 1,
      fetchImpl: async () => {
        calls++;
        if (calls === 1) return { ok: false, status: 429 };
        return { ok: true, status: 200, json: async () => ({ elevation: Array(9).fill(50) }) };
      }
    });
    assert.equal(calls, 2);
    assert.equal(grid.minZ, 50);
    assert.equal(grid.maxZ, 50);
    const flatContours = generateContours(grid, 2, 5);
    assert.equal(flatContours.features.length, 0);
  });

  it("categorizes timeout, network, and HTTP errors in fetchElevationGrid", async () => {
    const bounds = { south: 3.15, west: 101.70, north: 3.16, east: 101.71 };
    await assert.rejects(
      () => fetchElevationGrid(bounds, {
        cols: 3,
        rows: 3,
        timeoutMs: 15,
        fetchImpl: (_url, init) => new Promise((_, reject) => {
          init.signal?.addEventListener("abort", () => {
            const err = new Error("Aborted");
            err.name = "AbortError";
            reject(err);
          });
        })
      }),
      (err) => err.category === "timeout" && /timed out/.test(err.message)
    );

    await assert.rejects(
      () => fetchElevationGrid(bounds, {
        cols: 3,
        rows: 3,
        fetchImpl: async () => { throw new Error("ECONNREFUSED"); }
      }),
      (err) => err.category === "network" && /network error/i.test(err.message)
    );

    await assert.rejects(
      () => fetchElevationGrid(bounds, {
        cols: 3,
        rows: 3,
        fetchImpl: async () => ({ ok: false, status: 503 })
      }),
      (err) => err.category === "http" && /503/.test(err.message)
    );
  });
});
