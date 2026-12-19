// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  diffusionTable, inspectContrasts, reorderDiffusion, rotateDiffusion, rotateDiffusionByFrame
} from "../build/geometry/acquisition.mjs";
import { createNiftiGeometry } from "../build/geometry/nifti-volume.mjs";

const identity = [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0]];
const cursor = { space: "storedVoxel", xyz: [1, 2, 0] };

function volume(matrix = identity) {
  return createNiftiGeometry({
    type: "nifti",
    data: Float32Array.from({ length: 4 * 3 * 2 }, (_, i) => i),
    header: {
      time: { space_length: 2 },
      nifti: {
        dimensions: [4, 3, 1], xyztUnits: 10,
        sform: { code: 1, matrix }, qform: { code: 0, qfac: 1 }
      }
    }
  });
}

test("shuffled pipeline variants retain their own mapping, frame, labels and acquisition parameters", () => {
  const reference = volume();
  const early = {
    id: "te1", label: "Raw", volume: reference, frame: 0, registration: "same-world",
    parameters: [{ name: "echo time", value: 12, unit: "ms" }]
  };
  const late = {
    id: "te2", label: "Corrected", frame: 1,
    volume: volume([[-1, 0, 0, 3], identity[1], identity[2]]),
    registration: { aToB: [[1, 0, 0, 1], identity[1], identity[2]] },
    parameters: [
      { name: "echo time", value: 25, unit: "ms" },
      { name: "flip angle", value: 20, unit: "deg" },
      { name: "inversion time", value: 1.5, unit: "s" }
    ]
  };
  const absent = { ...early, id: "te3", label: "Unavailable", volume: null };
  const input = [absent, late, early];
  const rows = inspectContrasts(reference, cursor, input);
  assert.deepEqual(rows.map(r => [r.id, r.label, r.frame, r.value, r.reason]), [
    ["te3", "Unavailable", 0, null, "missing-volume"],
    ["te2", "Corrected", 1, 21, null],
    ["te1", "Raw", 0, 9, null]
  ]);
  assert.deepEqual(rows[1].location.worldMM, [2, 2, 0]);
  assert.deepEqual(rows[1].parameters, late.parameters);
  assert.deepEqual(inspectContrasts(reference, cursor, input.reverse()), [...rows].reverse());
  late.parameters[0].value = 42;
  assert.equal(rows[1].parameters[0].value, 25);
});

test("contrast failures keep their row and bad metadata cannot silently relabel samples", () => {
  const reference = volume();
  const entry = { id: "a", label: "A", volume: reference, frame: 0, registration: null };
  const rows = inspectContrasts(reference, cursor, [
    entry,
    { ...entry, id: "b", registration: "same-world", frame: 2 },
    { ...entry, id: "c", registration: { aToB: [[1, 0, 0, 5], identity[1], identity[2]] } }
  ]);
  assert.deepEqual(rows.map(r => r.reason), ["missing-registration", "invalid-frame", "out-of-bounds"]);
  assert.ok(rows.every(r => r.value === null));
  assert.throws(() => inspectContrasts(reference, cursor, [entry, entry]), /duplicate/i);
  const parameters = [{ name: "echo time", value: NaN, unit: "ms" }];
  assert.throws(() => inspectContrasts(reference, cursor, [{ ...entry, parameters }]), /finite/i);
});

const rows = [
  { frame: 2, bValue: 2000, gradient: [0, 1, 0] },
  { frame: 0, bValue: 0, gradient: [0, 0, 0] },
  { frame: 1, bValue: 1000, gradient: [1, 0, 0] }
];

test("gradient rotation and reordering preserve the original diffusion frame, b-value and baseline", () => {
  const original = diffusionTable(3, rows, "scanner");
  const reordered = reorderDiffusion(original, [2, 0, 1]);
  const rotated = rotateDiffusion(reordered, [[0, -1, 0], [1, 0, 0], [0, 0, 1]], "corrected");
  assert.deepEqual(rotated, [
    { frame: 0, sourceFrame: 2, bValue: 2000, gradient: [-1, 0, 0], space: "corrected" },
    { frame: 1, sourceFrame: 0, bValue: 0, gradient: [0, 0, 0], space: "corrected" },
    { frame: 2, sourceFrame: 1, bValue: 1000, gradient: [0, 1, 0], space: "corrected" }
  ]);
  assert.deepEqual(reorderDiffusion(reordered, [1, 2, 0]), original);
  assert.deepEqual(original[1].gradient, [1, 0, 0]);
  assert.equal(original[1].space, "scanner");
  assert.ok(Object.isFrozen(rotated[0].gradient));
});

test("accepted gradient and rotation roundoff cannot invalidate the next frame operation", () => {
  const original = diffusionTable(2, [
    { frame: 0, bValue: 0, gradient: [0, 0, 0] },
    { frame: 1, bValue: 1000, gradient: [1.0000999, 0, 0] }
  ], "scanner");
  const rounded = [[1.0000004, 0, 0], [0, 1, 0], [0, 0, 1]];
  const rotated = rotateDiffusion(original, rounded, "corrected");
  const reordered = reorderDiffusion(rotated, [1, 0]);
  assert.deepEqual(reordered[0].gradient, [1, 0, 0]);
  assert.equal(reordered[0].bValue, 1000);
  assert.deepEqual(reordered[1].gradient, [0, 0, 0]);
  assert.deepEqual(rotateDiffusion(rotated, rounded, "corrected"), rotated);
});

test("SciPy motion rotations follow acquisition IDs through multiple permutations", () => {
  const ref = JSON.parse(readFileSync(new URL("./registration/motion.json", import.meta.url)));
  const weights = [0, 700, 1000, 0, 2000];
  const table = diffusionTable(5, ref.map(({ gradient }, frame) => ({
    frame, bValue: weights[frame], gradient
  })).reverse(), "scanner");
  const shuffled = reorderDiffusion(reorderDiffusion(table, [3, 0, 2, 4, 1]), [3, 0, 2, 1, 4]);
  const motion = {
    sourceSpace: "scanner", targetSpace: "reference",
    rotations: [2, 4, 1, 3, 0].map(sourceFrame => ({ sourceFrame, rotation: ref[sourceFrame].rotation }))
  };
  const result = rotateDiffusionByFrame(shuffled, motion);
  assert.deepEqual(result.map(row => row.sourceFrame), [4, 3, 2, 0, 1]);
  result.forEach(({ gradient, frame, sourceFrame, bValue, space }, index) => {
    assert.equal(frame, index);
    assert.equal(bValue, weights[sourceFrame]);
    assert.equal(space, "reference");
    assert.ok(gradient.every((value, i) => Math.abs(value - ref[sourceFrame].expected[i]) < 1e-12));
    assert.ok(Object.isFrozen(gradient) && Object.isFrozen(result[index]));
    assert.deepEqual(shuffled[index].gradient, ref[sourceFrame].gradient);
  });
  assert.throws(() => rotateDiffusionByFrame(result, motion), /space/);
});

test("frame-specific rotations require a complete unambiguous motion table, including baselines", () => {
  const table = diffusionTable(3, rows, "scanner");
  const unit = identity.map(row => row.slice(0, 3));
  const valid = [0, 1, 2].map(sourceFrame => ({ sourceFrame, rotation: unit }));
  const apply = rotations => rotateDiffusionByFrame(table, {
    sourceSpace: "scanner", targetSpace: "reference", rotations
  });
  assert.deepEqual(apply(valid), rotateDiffusion(table, unit, "reference"));
  assert.throws(() => apply(valid.slice(1)), /one rotation/);
  for (const sourceFrame of [-1, 1, 3, 0.1, undefined]) {
    assert.throws(() => apply([{ ...valid[0], sourceFrame }, ...valid.slice(1)]), /index/);
  }
  for (const rotation of [undefined, [], identity, [[-1, 0, 0], ...unit.slice(1)],
    [[1, 0.1, 0], ...unit.slice(1)], [unit[0], unit[1], [0, NaN, 1]]]) {
    assert.throws(() => apply([{ sourceFrame: 0, rotation }, ...valid.slice(1)]));
  }
});

test("diffusion metadata rejects incomplete or ambiguous frame associations and non-rotations", () => {
  const table = diffusionTable(3, rows, "scanner");
  assert.throws(() => diffusionTable(4, rows, "scanner"), RangeError);
  assert.throws(() => diffusionTable(3, rows, ""), TypeError);
  assert.throws(() => reorderDiffusion([], []), RangeError);
  for (const changes of [
    { frame: 1 }, { frame: 3 }, { bValue: -1 }, { bValue: 0 }, { space: "other" },
    { gradient: [0, NaN, 1] }, { gradient: [0, 0, 0] }, { gradient: [0, 2, 0] }
  ]) {
    assert.throws(() => diffusionTable(3, [{ ...rows[0], ...changes }, ...rows.slice(1)], "scanner"));
  }
  for (const invalid of [[1, 0], [1, 1, 0], [0, 2, 3], [0, 1, 1.5]]) {
    assert.throws(() => reorderDiffusion(table, invalid), RangeError);
  }
  for (const changes of [{ sourceFrame: 1 }, { space: "other" }, { gradient: [0, 1, 0] }]) {
    const damaged = [{ ...table[0], ...changes }, ...table.slice(1)];
    assert.throws(() => reorderDiffusion(damaged, [0, 1, 2]), RangeError);
  }
  for (const row of [[-1, 0, 0], [2, 0, 0], [1, 0.1, 0], [0, 0, NaN]]) {
    assert.throws(() => rotateDiffusion(table, [row, [0, 1, 0], [0, 0, 1]], "target"));
  }
});
