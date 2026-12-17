// SPDX-License-Identifier: AGPL-3.0-or-later
import test from "node:test";
import assert from "node:assert/strict";
import { createNiftiGeometry, createScalarImage, measureVoxel } from "../build/geometry/index.mjs";
import { headlessReport } from "./report.mjs";

test("measure the known NIfTI from bytes in Node without a renderer", async () => {
  assert.deepEqual(await headlessReport(), {
    storedVoxel: [1, 2, 3], worldMM: [12, 26, 42], form: "sform", diagnostics: [],
    samples: [{ frame: 0, value: 321 }, { frame: 3, value: 3321 }]
  });
});

test("measure the same voxel in every frame even when the decoder reuses its location buffers", () => {
  const image = createScalarImage({
    dimensions: [3, 1, 1], frames: 2,
    affineMM: [[2, 0, 0, 10], [0, 1, 0, 0], [0, 0, 1, 0]],
    read: index => index
  });
  const stored = [], world = [];
  const host = {
    ...image,
    locate(position) {
      const result = image.locate(position);
      Object.assign(stored, result.nearestStoredVoxel);
      Object.assign(world, result.worldMM);
      return { ...result, nearestStoredVoxel: stored, worldMM: world };
    },
    sample(position, frame) {
      const value = image.sample(position, frame);
      this.locate({ space: "storedVoxel", xyz: [2, 0, 0] });
      return value;
    }
  };
  const report = measureVoxel(host, { space: "storedVoxel", xyz: [1, 0, 0] }, [0, 1]);
  host.locate({ space: "storedVoxel", xyz: [0, 0, 0] });
  assert.deepEqual(report.samples, [{ frame: 0, value: 1 }, { frame: 1, value: 4 }]);
  assert.deepEqual(report.storedVoxel, [1, 0, 0]);
  assert.deepEqual(report.worldMM, [12, 0, 0]);
  assert.ok(Object.isFrozen(report.storedVoxel) && Object.isFrozen(report.worldMM));
});

test("report snapped centres, missing samples and unavailable coordinates explicitly", () => {
  const image = createNiftiGeometry({
    type: "nifti", data: [5, NaN, 6, 0],
    header: { time: { space_length: 2 }, nifti: {
      dimensions: [2, 1, 1], xyztUnits: 2, qform: { code: 0, qfac: 1 }, sform: { code: 0 }
    } }
  });
  const position = { space: "storedVoxel", xyz: [.5, 0, 0] };
  const report = measureVoxel(image, position, [1, 0]);
  assert.deepEqual(report.storedVoxel, [1, 0, 0]);
  assert.equal(report.worldMM, null);
  assert.equal(report.form, null);
  assert.ok(report.diagnostics.includes("missing-affine"));
  assert.ok(report.diagnostics.includes("no-valid-selection"));
  assert.deepEqual(report.samples, [{ frame: 1, value: 0 }, { frame: 0, value: null }]);
  for (const frames of [[], [-1], [2], [undefined]]) {
    assert.throws(() => measureVoxel(image, position, frames), RangeError);
  }
  assert.throws(() => measureVoxel(image, { ...position, xyz: [2, 0, 0] }, [0]), RangeError);
});
