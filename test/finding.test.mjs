// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import test from "node:test";
import { createNiftiGeometry } from "../build/geometry/nifti-volume.mjs";
import { captureViewerState } from "../build/geometry/viewer-state.mjs";
import { captureFinding, parseFinding, verifyFinding } from "../build/geometry/finding.mjs";

const source = { id: "scan-1", revision: "rev-1" };
const position = { space: "rasVoxel", xyz: [1, 2, 1] };

function fixture(translation = 10) {
  const data = Float64Array.from({ length: 120 }, (_, i) => i);
  const image = createNiftiGeometry({
    type: "nifti", data,
    header: {
      time: { space_length: 2 },
      nifti: {
        dimensions: [4, 5, 3], xyztUnits: 10, qform: { code: 0, qfac: 1 },
        sform: { code: 1, matrix: [[0, -3, 0, translation], [2, 0, 0, 20], [0, 0, 4, 30]] }
      }
    }
  });
  const state = captureViewerState(image, { source, position, frame: 1 });
  return { image, data, state };
}

test("a finding reopens the same permuted voxel and frame without carrying image data", () => {
  const { image, data, state } = fixture();
  const original = data.slice();
  const saved = captureFinding(image, source, state, "Check <edge>\nSecond frame");
  assert.deepEqual(saved.state.storedVoxel, [2, 3, 1]);
  assert.deepEqual(saved.state.worldMM, [1, 24, 34]);
  // 60 samples per frame, 20 per slice, 4 per row.
  assert.deepEqual(saved, {
    kind: "brainbrowser.finding", version: 1, state, value: 94, note: "Check <edge>\nSecond frame"
  });
  const decoded = JSON.parse(JSON.stringify(saved));
  const parsed = parseFinding(decoded);
  const reopened = verifyFinding(image, source, decoded);
  decoded.state.storedVoxel[0] = 0;
  decoded.note = "edited";
  for (const record of [saved, parsed, reopened]) {
    assert.deepEqual(record, saved);
    assert.ok(Object.isFrozen(record));
    assert.ok(Object.isFrozen(record.state));
    assert.ok(Object.isFrozen(record.state.storedVoxel));
  }
  assert.deepEqual(data, original);
});

test("capture and verification require the same source revision and finite current sample", () => {
  const { image, data, state } = fixture();
  const saved = captureFinding(image, source, state);
  assert.equal(saved.note, "");
  for (const other of [{ ...source, revision: "rev-2" }, { ...source, id: "scan-2" }]) {
    assert.throws(() => captureFinding(image, other, state));
    assert.throws(() => verifyFinding(image, other, saved));
  }
  assert.throws(() => verifyFinding(image, source, { ...saved, value: 93 }), /value has changed/);
  assert.throws(() => verifyFinding(image, source, { ...saved, state: { ...state, frame: 0 } }));
  // A matching scalar alone is insufficient after a transform change.
  const moved = fixture(12).image;
  assert.equal(moved.sample(position, 1), saved.value);
  assert.throws(() => verifyFinding(moved, source, saved));
  data[94] = -3.25;
  assert.throws(() => verifyFinding(image, source, saved), /value has changed/);
  for (const invalid of [NaN, Infinity, -Infinity]) {
    data[94] = invalid;
    assert.throws(() => captureFinding(image, source, state), /finite/);
    assert.throws(() => verifyFinding(image, source, saved), /finite/);
  }
  data[94] = -0;
  const zero = captureFinding(image, source, state);
  assert.equal(zero.value, 0);
  assert.deepEqual(verifyFinding(image, source, JSON.parse(JSON.stringify(zero))), zero);
});

test("decoded findings reject malformed records and private extra fields without echoing them", () => {
  const { image, state } = fixture();
  const saved = captureFinding(image, source, state, "a".repeat(2048));
  const { note, ...missing } = saved;
  assert.equal(note.length, 2048);
  for (const invalid of [
    null, [], JSON.stringify(saved), missing, { ...saved, version: 2 }, { ...saved, kind: "other" },
    { ...saved, filename: "private-token" }, { ...saved, state: { ...state, pixels: [] } },
    { ...saved, state: null }, { ...saved, value: "94" }, { ...saved, value: null },
    { ...saved, value: NaN }, { ...saved, note: {} }, { ...saved, note: "private-token\0" },
    { ...saved, note: note + "b" }
  ]) {
    assert.throws(() => parseFinding(invalid), error => !error.message.includes("private-token"));
    assert.throws(() => verifyFinding(image, source, invalid));
  }
  assert.throws(() => captureFinding(image, source, state, note + "b"), /2048/);
});
