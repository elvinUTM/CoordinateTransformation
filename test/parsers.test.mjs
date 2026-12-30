import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { parseTabularRows, isDxfContent } from "../js/core/table-parser.js";
import { parseAngle, parseProjected, readInputPair, splitPastedPair, formatSurveyCardinal } from "../js/core/formatters.js";
import { buildDXF, parseDXF } from "../js/core/dxf.js";

describe("table-parser", () => {
  it("skips header row and parses CSV with ID + height", () => {
    const rows = parseTabularRows("id,e,n,h\nP1,100.5,200.5,12.3\nP2,101.0,201.0,12.5");
    assert.deepEqual(rows, [
      ["P1", "100.5", "200.5", "12.3"],
      ["P2", "101.0", "201.0", "12.5"]
    ]);
  });

  it("treats 3 numeric columns as XYZ and auto-generates IDs", () => {
    const rows = parseTabularRows("17315.029 -84220.573 70.564\n17308.416 -84222.869 70.558", "STN");
    assert.deepEqual(rows, [
      ["STN1", "17315.029", "-84220.573", "70.564"],
      ["STN2", "17308.416", "-84222.869", "70.558"]
    ]);
  });

  it("parses 2-column rows with default height 0", () => {
    const rows = parseTabularRows("3.139, 101.6869");
    assert.deepEqual(rows, [["P1", "3.139", "101.6869", "0"]]);
  });

  it("detects DXF by extension or content header", () => {
    assert.equal(isDxfContent("survey.DXF", ""), true);
    assert.equal(isDxfContent("points.txt", "0\nSECTION\n2\nENTITIES"), true);
    assert.equal(isDxfContent("points.csv", "id,x,y\n1,2,3"), false);
  });
});

describe("formatters & DXF", () => {
  it("parses DMS and projected cardinal prefixes regardless of axis order", () => {
    assert(Math.abs(parseAngle(`2°55'06.4359"N`) - 2.9184544167) < 1e-7);
    assert.equal(parseProjected("E. 17315.029"), 17315.029);
    assert.equal(parseProjected("S. 84220.573"), -84220.573);
    assert.deepEqual(readInputPair(false, "S. 84220.573", "E. 17315.029", "ne"), [17315.029, -84220.573]);
    assert.deepEqual(readInputPair(false, "S. 84220.573", "E. 17315.029", "en"), [17315.029, -84220.573]);
    assert.equal(formatSurveyCardinal([17315.029, -84220.573]).replace(/\s+/g, " "), "S. 84220.573 E. 17315.029");
    assert.deepEqual(splitPastedPair("3.139, 101.6869"), ["3.139", "101.6869"]);
  });

  it("round-trips DXF POINT export and import", () => {
    const dxf = buildDXF([{ id: "P1", v: [17315.029, -84220.573], hOut: 70.564 }], false);
    const parsed = parseDXF(dxf);
    assert.equal(parsed.length, 1);
    assert.equal(parsed[0][1], "17315.029");
    assert.equal(parsed[0][2], "-84220.573");
    assert.equal(parsed[0][3], "70.564");
  });
});
