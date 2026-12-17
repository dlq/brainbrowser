// SPDX-License-Identifier: AGPL-3.0-or-later
const assert = require("node:assert/strict");
const { mkdirSync, mkdtempSync, writeFileSync } = require("node:fs");
const { join } = require("node:path");
const { pathToFileURL } = require("node:url");
const { LocalDirectorySource } = require("./host/sources/localDirectory.js");
const { loadLogicalInheritance } = require("./host/sources/logicalInheritance.js");

// Limit the extension-host reader to entries created by this trial.
const observations = new WeakMap();
exports.load = async function(entry, signal) {
  const record = observations.get(entry);
  assert.ok(record, "Expected a synthetic image entry");
  try {
    record.result = await loadLogicalInheritance(new LocalDirectorySource(), entry, signal);
    return record.result;
  } catch (error) {
    // ImageView catches read failures. Surface them to the test as well so
    // an unexpected failure cannot satisfy a header fallback assertion.
    record.error = error;
    throw error;
  }
};

exports.fixture = function(mode, name) {
  assert.match(mode, /^[a-z]+$/);
  assert.equal(name, "sub-01_task-" + mode + "_bold.nii" + (mode === "gzip" ? ".gz" : ""));
  // Each dataset is a sibling of the disposable extension, outside every
  // webview resource root. Explorer walks the actual root-to-file inventory.
  const root = mkdtempSync(join(__dirname, "..", "dataset-"));
  const folder = join(root, "sub-01", "func");
  mkdirSync(folder, { recursive: true });
  const path = join(folder, name);
  const entry = Object.freeze({
    datasetUri: pathToFileURL(root).href, uri: pathToFileURL(path).href,
    relativePath: "sub-01/func/" + name, name, kind: "file"
  });
  const record = {};
  observations.set(entry, record);
  const json = (file, data) => writeFileSync(file, JSON.stringify(data));
  json(join(root, "dataset_description.json"), { Name: "Synthetic", BIDSVersion: "1.10.0" });
  json(join(root, "task-other_bold.json"), { RepetitionTime: 99 });
  const parent = join(root, "task-" + mode + "_bold.json");
  const leaf = join(folder, "sub-01_task-" + mode + "_bold.json");
  const starts = [0, 1, 2.5, 3.25, 4.75, 6.75, 7.5, 9.25];
  if (mode !== "missing") {
    json(parent, { RepetitionTime: 2.5 });
    // Deliberately conflicting timing tests Explorer's explicit precedence.
    json(leaf, mode === "gzip" ? { VolumeTiming: starts } : { RepetitionTime: 1.25 });
    if (mode === "ambiguous") json(join(folder, "sub-01_bold.json"), { RepetitionTime: 4 });
  }

  function verify() {
    if (record.error) throw record.error;
    const result = record.result;
    if (!result) return false;
    assert.equal(result.coverage, "complete");
    assert.equal(result.status, mode === "ambiguous" ? "unresolved" : "resolved");
    if (mode === "ambiguous") {
      assert.deepEqual(result.issues, ["Ambiguous JSON metadata at sub-01/func"]);
      assert.equal(result.sources.length, 3);
      assert.deepEqual(result.fields, []);
    } else if (mode === "missing") {
      assert.deepEqual(result.sources, []);
      assert.deepEqual(result.fields, []);
    } else {
      assert.deepEqual(result.sources.map(source => source.entry.uri),
        [parent, leaf].map(file => pathToFileURL(file).href));
      const tr = result.fields.find(field => field.key === "RepetitionTime");
      assert.deepEqual(tr.history.map(field => JSON.parse(field.valueText)),
        mode === "gzip" ? [2.5] : [2.5, 1.25]);
    }
    return true;
  }

  const fallback = mode === "missing" || mode === "ambiguous";
  const axis = fallback ? "NIfTI header" : mode === "gzip" ? "JSON frame times" : "JSON RepetitionTime";
  const times = mode === "gzip" ? starts : Array.from({ length: 8 }, (_, i) => (fallback ? 2 : 1.25) * i);
  return { entry, path, axis, times, verify };
};
