// SPDX-License-Identifier: AGPL-3.0-or-later
import test from "node:test";
import assert from "node:assert/strict";
import { createNiftiGeometry, measureVoxel } from "../build/geometry/index.mjs";
import { headlessReport } from "./report.mjs";

test("measure the known NIfTI from bytes in Node without a renderer", async () => {
  assert.deepEqual(await headlessReport(), {
    storedVoxel: [1, 2, 3], worldMM: [12, 26, 42], form: "sform", diagnostics: [],
    samples: [{ frame: 0, value: 321 }, { frame: 3, value: 3321 }]
  });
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
