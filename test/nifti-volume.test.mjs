// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import test from "node:test";
import { createNiftiGeometry } from "../build/geometry/nifti-volume.mjs";

function image() {
  return {
    type: "nifti", data: new Int16Array([0, 1, 2, 3, 4, 5]),
    header: {
      nifti: {
        dimensions: [2, 3, 1], xyztUnits: 0,
        sform: { code: 0 }, qform: { code: 0, qfac: 1 }
      }
    }
  };
}

test("a single frame retains its original buffer and distinguishes zero from out of bounds", () => {
  const volume = image();
  const geometry = createNiftiGeometry(volume);
  const sample = xyz => geometry.sample({ space: "storedVoxel", xyz });
  assert.equal(geometry.frames, 1);
  assert.equal(sample([0, 0, 0]), 0);
  assert.equal(sample([2, 0, 0]), null);
  volume.data[5] = -10;
  assert.equal(sample([1, 2, 0]), -10);
});

test("reject incompatible volumes, incomplete buffers and invalid frame counts", () => {
  assert.throws(() => createNiftiGeometry({ type: "minc" }), TypeError);
  assert.throws(() => createNiftiGeometry({ type: "nifti", header: {} }), TypeError);
  for (const frames of [0, 1.5, 2, Number.MAX_SAFE_INTEGER]) {
    const volume = image();
    volume.header.time = { space_length: frames };
    assert.throws(() => createNiftiGeometry(volume), RangeError);
  }
});
