// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import test from "node:test";
import { checkerboard, compareLandmarks, differencePlane, segmentationBoundaries } from "../build/geometry/qc.mjs";
import { createDisplacementField } from "../build/geometry/deformation.mjs";

test("registration residuals pair continuous landmarks by ID in either direction", () => {
  const a = [{ id: "p", worldMM: [1.25, -2, 0] }, { id: "q", worldMM: [0, 1, 2] }];
  const b = [{ id: "q", worldMM: [4, 7, 1] }, { id: "p", worldMM: [4.5, 4, 0.25] }];
  const registration = { aToB: [[0, -2, 0, 3], [0, 0, 1, 4], [1, 0, 0, 1]] };
  const report = compareLandmarks(a, b, { from: "a", registration });
  assert.equal(report.measured, 2);
  assert.deepEqual(report.results.map(row => row.id), ["p", "q"]);
  assert.deepEqual(report.results[0].mappedMM, [7, 4, 2.25]);
  assert.deepEqual(report.results[0].residualMM, [2.5, 0, 2]);
  assert.equal(report.results[1].distanceMM, Math.hypot(3, 1));
  assert.equal(report.maxMM, Math.hypot(2.5, 2));
  assert.equal(report.meanMM, (Math.hypot(3, 1) + Math.hypot(2.5, 2)) / 2);
  const reversed = compareLandmarks(a, b, { from: "b", registration });
  assert.deepEqual(reversed.results[0].mappedMM, [-0.75, -0.75, 0]);
  assert.deepEqual(reversed.results[0].residualMM, [-2, 1.25, 0]);
  const same = compareLandmarks(a, a, { from: "a", registration: "same-world" });
  a[0].worldMM[0] = 50;
  assert.deepEqual(same.results[0].mappedMM, [1.25, -2, 0]);
  assert.ok(Object.isFrozen(same.results[0].mappedMM));
  assert.equal(same.meanMM, 0);
});

test("unmatched or unsupported landmarks remain visible and never count as zero errors", () => {
  const a = [{ id: "x", worldMM: [0, 0, 0] }, { id: "y", worldMM: [3, 0, 0] },
    { id: "left", worldMM: [0, 0, 0] }];
  const b = [a[1], a[0], { id: "right", worldMM: [0, 0, 0] }];
  const registration = {
    deformation: { id: "warp", revision: "1" },
    aToB: createDisplacementField({
      dimensions: [1, 1, 1], affineMM: [[1,0,0,0], [0,1,0,0], [0,0,1,0]],
      vectorsMM: Float32Array.of(3, 4, 0)
    })
  };
  const report = compareLandmarks(a, b, { from: "a", registration });
  assert.deepEqual(report.results.map(r => r.reason), [null, "outside-deformation", "missing-b", "missing-a"]);
  assert.deepEqual([report.measured, report.meanMM, report.maxMM], [1, 5, 5]);
  const other = compareLandmarks(a, b, { from: "b", registration });
  assert.deepEqual([other.measured, other.meanMM, other.maxMM], [0, null, null]);
  assert.equal(other.results[0].reason, "missing-direction");
  assert.ok(other.results.every(r => r.distanceMM === null));
});

test("ambiguous, invalid and overflowing landmark inputs fail explicitly", () => {
  const options = { registration: "same-world", from: "b" };
  const point = { id: "x", worldMM: [0, 0, 0] };
  for (const input of [[point, point], [{ ...point, id: " " }],
    [{ ...point, worldMM: [1, 2] }], [{ ...point, worldMM: [0, -Infinity, 1] }]]) {
    assert.throws(() => compareLandmarks([], input, options), RangeError);
  }
  assert.throws(() => compareLandmarks([], [], { ...options, registration: null }), RangeError);
  assert.throws(() => compareLandmarks([], [], { ...options, from: "?" }), RangeError);
  const huge = value => [{ ...point, worldMM: [value, 0, 0] }];
  const report = compareLandmarks(huge(Number.MAX_VALUE), huge(-Number.MAX_VALUE), options);
  assert.equal(report.results[0].reason, "nonfinite-distance");
  assert.equal(report.meanMM, null);
});

function plane(width, values, mask = values.map(() => 1)) {
  return {
    width, height: values.length / width,
    data: Float64Array.from(values), valid: Uint8Array.from(mask)
  };
}

test("checkerboard starts with A and clips partial tiles on both axes", () => {
  const a = plane(5, Array.from({ length: 15 }, (_, i) => i));
  const b = plane(5, Array.from(a.data, value => 100 + value));
  const result = checkerboard(a, b, 2);
  assert.deepEqual(result, plane(5, [
      0,   1, 102, 103,   4,
      5,   6, 107, 108,   9,
    110, 111,  12,  13, 114
  ]));
  result.data[0] = -20;
  result.valid[2] = 0;
  assert.equal(a.data[0], 0);
  assert.equal(b.valid[2], 1);
  assert.deepEqual(checkerboard(a, b, 10), a);
});

test("checkerboard masks missing and nonfinite selected samples without filling from the other image", () => {
  const a = plane(2, [0, 2, 3, Infinity]);
  const b = plane(2, [4, 5, 6, 7], [0, 0, 1, 1]);
  assert.deepEqual(checkerboard(a, b, 1), plane(2, [0, NaN, 6, NaN], [1, 0, 1, 0]));
});

test("difference is signed B minus A in confirmed common units, only on finite overlap", () => {
  const a = plane(4, [10, 4, 0, 1, 2, 3, NaN, Number.MAX_VALUE], [1, 1, 1, 0, 1, 1, 1, 1]);
  const b = plane(4, [3, 4, 6, 2, 4, -Infinity, 8, -Number.MAX_VALUE], [1, 1, 1, 1, 0, 1, 1, 1]);
  const overlap = [1, 1, 1, 0, 0, 0, 0, 0];
  const missing = Array(5).fill(NaN);
  const confirmed = { commonUnits: true };
  assert.deepEqual(differencePlane(a, b, confirmed), plane(4, [-7, 0, 6, ...missing], overlap));
  assert.deepEqual(differencePlane(b, a, confirmed), plane(4, [7, 0, -6, ...missing], overlap));
  for (const options of [undefined, null, {}, { commonUnits: false }, { commonUnits: "yes" }]) {
    assert.throws(() => differencePlane(a, b, options), /units/);
  }
});

test("the inner boundary marks both touching labels but excludes background and diagonal contacts", () => {
  const labels = plane(5, [
    0, 1, 1, 2, 2,
    1, 1, 1, 2, 2,
    1, 1, 1, 2, 0
  ]);
  assert.deepEqual([...segmentationBoundaries(labels)], [
    0, 1, 1, 1, 0,
    1, 0, 1, 1, 1,
    0, 0, 1, 1, 0
  ]);
});

test("image edges and missing neighbours do not introduce spurious contours", () => {
  assert.deepEqual([...segmentationBoundaries(plane(1, [7]))], [0]);
  const hole = plane(3, [7, NaN, 7], [1, 0, 1]);
  assert.deepEqual([...segmentationBoundaries(hole)], [0, 0, 0]);
  assert.deepEqual([...segmentationBoundaries(plane(1, [0, 42, 0]))], [0, 1, 0]);
});

test("invalid dimensions, buffers, tile sizes and noncategorical labels are rejected", () => {
  const a = plane(2, [1, 2, 3, 4]);
  const wrongShape = { ...a, width: 1, height: 4 };
  assert.throws(() => checkerboard(a, wrongShape, 1), RangeError);
  assert.throws(() => differencePlane(a, wrongShape, { commonUnits: true }), RangeError);
  for (const invalid of [
    null, { ...a, width: 0 }, { ...a, width: 0.5, height: 8 }, { ...a, height: 3 },
    { ...a, data: [1, 2, 3, 4] }, { ...a, valid: new Uint8Array(3) }, plane(1, [1], [2])
  ]) {
    assert.throws(() => segmentationBoundaries(invalid));
  }
  for (const tile of [0, -1, 1.5, NaN, Infinity]) {
    assert.throws(() => checkerboard(a, a, tile), RangeError);
  }
  for (const label of [-1, 0.5, Infinity, NaN, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => segmentationBoundaries(plane(1, [label])), RangeError);
  }
});
