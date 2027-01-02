import { describe, it } from "node:test";
import assert from "node:assert/strict";

import {
  listProjects,
  saveProject,
  loadProject,
  deleteProject,
  addWaitlistEmail,
  listWaitlistEmails,
  exportWaitlistJSON
} from "../js/core/storage.js";

function makeMemoryStorage() {
  const map = new Map();
  return {
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) { map.set(k, String(v)); },
    removeItem(k) { map.delete(k); }
  };
}

describe("local projects & pro waitlist storage", () => {
  it("saves, loads, updates, and deletes local projects", () => {
    const store = makeMemoryStorage();
    assert.deepEqual(listProjects(store), []);

    const saved = saveProject({
      name: "Paloh Lot 514",
      convert: { src: "geo", dst: "cas_johor", a: "2.177", b: "103.210", h: "45" },
      bulk: { bsrc: "geo", bdst: "rso", rows: [["P1", "3.139", "101.6869", "0"]] }
    }, store);

    assert.equal(listProjects(store).length, 1);
    const loaded = loadProject(saved.id, store);
    assert.equal(loaded.name, "Paloh Lot 514");
    assert.equal(loaded.bulk.rows.length, 1);

    deleteProject(saved.id, store);
    assert.equal(listProjects(store).length, 0);
  });

  it("validates, stores, deduplicates, and exports Pro waitlist emails", () => {
    const store = makeMemoryStorage();
    assert.throws(() => addWaitlistEmail("not-an-email", {}, store));

    const r1 = addWaitlistEmail("Surveyor@Example.com.my", {}, store);
    assert.equal(r1.added, true);
    assert.equal(r1.entry.email, "surveyor@example.com.my");

    const r2 = addWaitlistEmail("surveyor@example.com.my", {}, store);
    assert.equal(r2.added, false);
    assert.equal(listWaitlistEmails(store).length, 1);

    const json = JSON.parse(exportWaitlistJSON(store));
    assert.equal(json.length, 1);
    assert.equal(json[0].email, "surveyor@example.com.my");
  });
});
