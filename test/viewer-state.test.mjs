// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import test from "node:test";
import { createNiftiGeometry } from "../build/geometry/nifti-volume.mjs";
import { captureFinding, verifyFinding } from "../build/geometry/finding.mjs";
import {
  captureViewerState, parseViewerState, restoreViewerState
} from "../build/geometry/viewer-state.mjs";

const source = { id: "scan-1", revision: "rev:2" };
const position = { space: "storedVoxel", xyz: [2, 3, 1] };
const permuted = [[0, -3, 0, 10], [2, 0, 0, 20], [0, 0, 4, 30]];
const reflected = [[-2, 0, 0, 10], [0, 3, 0, 20], [0, 0, 4, 30]];
const json = value => JSON.parse(JSON.stringify(value));

function fixture({ frames = 2, dimensions = [4, 5, 3], xyztUnits = 10,
  sform = { code: 1, matrix: permuted }, qform = { code: 1, matrix: reflected, qfac: -1 }
} = {}, preference = "auto") {
  const length = dimensions.reduce((count, size) => count * size, frames);
  return createNiftiGeometry({
    type: "nifti", data: Int16Array.from({ length }, (_, i) => i),
    header: { time: { space_length: frames }, nifti: { dimensions, xyztUnits, sform, qform } }
  }, preference);
}

test("stored, RAS and physical selections snap to the same permuted voxel centre", () => {
  const image = fixture();
  const state = captureViewerState(image, { source, position });
  assert.deepEqual(state, {
    kind: "brainbrowser.viewer-state", version: 1, source,
    grid: {
      dimensions: [4, 5, 3], frames: 2, form: "sform", code: 1, units: "mm",
      affine: [...permuted, [0, 0, 0, 1]]
    },
    storedVoxel: [2, 3, 1], worldMM: [1, 24, 34], frame: 0,
    display: { layout: "three", convention: "neurological", window: null, zoom: 1 }
  });
  for (const selection of [
    { space: "rasVoxel", xyz: [1, 2, 1] },
    { space: "worldMM", xyz: [1.3, 24.2, 34.4] },
    { space: "storedVoxel", xyz: [1.5, 2.5, 1] }
  ]) {
    assert.deepEqual(captureViewerState(image, { source, position: selection }), state);
  }
  const other = captureViewerState(fixture({}, "qform"), { source, position });
  assert.equal(other.grid.form, "qform");
  assert.deepEqual(other.storedVoxel, state.storedVoxel);
  assert.deepEqual(other.worldMM, [6, 29, 34]);
});

test("display choices are isolated from sampling and JSON snapshots are deeply immutable", () => {
  const image = fixture();
  const selection = {
    source: { ...source }, position: json(position), frame: 1,
    display: { layout: "coronal", convention: "radiological", zoom: 2, window: [-5, 120] }
  };
  const state = captureViewerState(image, selection);
  const decoded = json(state);
  const parsed = parseViewerState(decoded);
  const restored = restoreViewerState(fixture(), source, decoded);
  const defaults = captureViewerState(image, { source, position, frame: 1 });
  assert.deepEqual(state, { ...defaults, display: selection.display });
  assert.equal(image.sample({ space: "worldMM", xyz: restored.worldMM }, restored.frame), 94);

  selection.source.revision = "changed";
  selection.display.window[0] = 12;
  selection.position.xyz[0] = 0;
  decoded.grid.affine[0][3] = 0;
  decoded.display.zoom = 99;
  for (const record of [state, parsed, restored]) {
    assert.deepEqual(record, state);
    assert.deepEqual(record.source, source);
    assert.deepEqual(record.display.window, [-5, 120]);
    assert.equal(record.display.zoom, 2);
    assert.deepEqual(record.storedVoxel, [2, 3, 1]);
    for (const part of [record, record.source, record.grid, record.grid.dimensions, record.grid.affine,
      ...record.grid.affine, record.storedVoxel, record.worldMM, record.display, record.display.window]) {
      assert.ok(Object.isFrozen(part));
    }
  }
});

test("a host reusing cursor and grid buffers cannot move a saved observation", () => {
  const image = fixture();
  const dimensions = [...image.dimensions];
  const affine = json(image.transform.affine);
  const stored = [], world = [];
  const host = {
    ...image, dimensions, transform: { ...image.transform, affine },
    locate(position) {
      const result = image.locate(position);
      Object.assign(stored, result.nearestStoredVoxel);
      Object.assign(world, result.worldMM);
      return { ...result, nearestStoredVoxel: stored, worldMM: world };
    }
  };
  const state = captureViewerState(host, { source, position, frame: 1 });
  host.locate({ space: "storedVoxel", xyz: [3, 3, 1] });
  const finding = captureFinding(host, source, state);
  assert.equal(finding.value, 94);
  assert.deepEqual(state.storedVoxel, [2, 3, 1]);
  assert.deepEqual(state.worldMM, [1, 24, 34]);

  dimensions[0] = 7;
  affine[0][3] = 70;
  assert.deepEqual(state.grid.dimensions, [4, 5, 3]);
  assert.equal(state.grid.affine[0][3], 10);
  for (const part of [state.storedVoxel, state.worldMM, state.grid.dimensions,
    state.grid.affine, ...state.grid.affine]) assert.ok(Object.isFrozen(part));
  assert.throws(() => restoreViewerState(host, source, state), /geometry/);
  assert.deepEqual(verifyFinding(fixture(), source, json(finding)), finding);
});

test("capture rejects a host world position inconsistent with its declared grid", () => {
  const image = fixture();
  const host = { ...image, locate(p) { return { ...image.locate(p), worldMM: [1, 24, 35] }; } };
  assert.throws(() => captureViewerState(host, { source, position }), /world/i);
});

test("replay checks the live voxel centre before sampling a host with matching grid metadata", () => {
  const image = fixture();
  const state = captureViewerState(image, { source, position });
  const finding = captureFinding(image, source, state);
  const withLocation = fields => ({
    ...image,
    locate(p) { return { ...image.locate(p), ...fields }; },
    sample() { assert.fail("sampled before validating the live centre"); }
  });
  for (const changed of [
    { worldMM: [1, 24, 35] }, { worldMM: null }, { worldMM: [NaN, 24, 34] },
    { nearestStoredVoxel: null }, { nearestStoredVoxel: [3, 3, 1] }, { storedVoxel: [2.25, 3, 1] }
  ]) {
    const host = withLocation(changed);
    assert.throws(() => restoreViewerState(host, source, state), /world|coordinates|voxel/i);
    assert.throws(() => verifyFinding(host, source, finding), /world|coordinates|voxel/i);
  }
  const withinTolerance = withLocation({ worldMM: [1 + 1e-7, 24, 34] });
  assert.deepEqual(restoreViewerState(withinTolerance, source, state), state);
});

test("restore requires the same source revision, grid and transform selection", () => {
  const image = fixture();
  const saved = json(captureViewerState(image, { source, position }));
  for (const other of [{ ...source, id: "scan-2" }, { ...source, revision: "rev:3" }]) {
    assert.throws(() => restoreViewerState(image, other, saved), /source or revision/i);
  }
  for (const changed of [
    fixture({ frames: 3 }), fixture({ dimensions: [5, 4, 3] }), fixture({ xyztUnits: 9 }),
    fixture({ sform: { code: 2, matrix: permuted } }),
    fixture({ sform: { code: 1, matrix: reflected } }),
    // Even equal matrices cannot silently change the selected form.
    fixture({ qform: { code: 1, matrix: permuted, qfac: 1 } }, "qform")
  ]) {
    assert.throws(() => restoreViewerState(changed, source, saved), /geometry|transform/i);
  }
});

test("without spatial units or a valid form, restore retains indices and never invents mm", () => {
  const noForm = fixture({ sform: { code: 0 }, qform: { code: 0, qfac: 1 } });
  const noUnits = fixture({ xyztUnits: 8 });
  for (const image of [noForm, noUnits]) {
    const state = captureViewerState(image, { source, position });
    assert.equal(state.worldMM, null);
    assert.deepEqual(state.storedVoxel, position.xyz);
    assert.deepEqual(restoreViewerState(image, source, json(state)), state);
    const invented = { ...image, locate(p) { return { ...image.locate(p), worldMM: [1, 24, 34] }; } };
    assert.throws(() => restoreViewerState(invented, source, state), /world/i);
    assert.throws(() => parseViewerState({ ...state, worldMM: [0, 0, 0] }), /world/i);
    assert.throws(() => captureViewerState(image, {
      source, position: { space: "worldMM", xyz: [1, 24, 34] }
    }), /unavailable/);
  }
  assert.throws(() => captureViewerState(noForm, {
    source, position: { space: "rasVoxel", xyz: [1, 2, 1] }
  }), /unavailable/);
});

test("capture and parsing reject invalid frames, display ranges and source tokens", () => {
  const image = fixture();
  const state = captureViewerState(image, { source, position });
  for (const frame of [-1, 2, 0.5, Infinity, NaN, "1"]) {
    assert.throws(() => captureViewerState(image, { source, position, frame }), RangeError);
    assert.throws(() => parseViewerState({ ...state, frame }), RangeError);
  }
  for (const display of [
    { zoom: 0 }, { zoom: Infinity }, { convention: "auto" }, { layout: "3d" },
    { window: [0] }, { window: [4, 4] }, { window: [5, 1] }, { window: [NaN, 1] }
  ]) {
    assert.throws(() => captureViewerState(image, { source, position, display }), RangeError);
    assert.throws(() => parseViewerState({ ...state, display: { ...state.display, ...display } }), RangeError);
  }
  for (const change of [{ id: "/tmp/scan.nii" }, { revision: "" }, { id: "a".repeat(129) }]) {
    const invalid = { ...source, ...change };
    assert.throws(() => captureViewerState(image, { source: invalid, position }), TypeError);
    assert.throws(() => parseViewerState({ ...state, source: invalid }), TypeError);
  }
});

test("reject malformed snapshots and inconsistent world or grid metadata", () => {
  const image = fixture();
  const state = captureViewerState(image, { source, position });
  const { grid, ...missing } = state;
  for (const invalid of [
    null, [], missing, { ...state, kind: "other" }, { ...state, version: 2 },
    { ...state, data: [] }, { ...state, source: { ...source, path: "private" } },
    { ...state, display: { ...state.display, camera: {} } },
    { ...state, storedVoxel: [2.1, 3, 1] }, { ...state, storedVoxel: [2, 3, 3] },
    { ...state, worldMM: [1, 24, Infinity] }, { ...state, worldMM: null },
    { ...state, worldMM: [1, 24, 35] },
    ...[{ extra: 0 }, { frames: 0 }, { dimensions: [1, 2] }, { dimensions: [4, 5, 0] },
      { form: "other" }, { code: 6 }, { units: "cm" }, { affine: null },
      { affine: [permuted[0], permuted[0], permuted[2]] }
    ].map(change => ({ ...state, grid: { ...grid, ...change } }))
  ]) {
    assert.throws(() => parseViewerState(invalid));
    assert.throws(() => restoreViewerState(image, source, invalid));
  }
  for (const xyz of [[NaN, 2, 1], [4, 3, 1], [1, 2]]) {
    assert.throws(() => captureViewerState(image, { source, position: { space: "storedVoxel", xyz } }));
  }
  for (const display of [null, [], false, 123]) {
    assert.throws(() => captureViewerState(image, { source, position, display }));
  }
});
