// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { diffusionTable, reorderDiffusion, rotateDiffusionByFrame } from "../../build/geometry/index.mjs";

if (process.argv.length !== 3) throw new Error("Pass the reference directory from diffusion.py");
const { weights, source, rotations, expected, products, scanner, volumes } = JSON.parse(
  readFileSync(join(process.argv[2], "diffusion.json"), "utf8"));
const sourceSpace = "confounds";
const table = diffusionTable(72, source.map((gradient, frame) => ({
  frame, gradient, bValue: weights[frame]
})), sourceSpace);
// 13 and 72 are coprime. Keep image order, motion table order and
// acquisition order distinct so a positional join cannot pass by accident.
const order = table.map((_, i) => (13 * i + 7) % 72);
const shuffled = reorderDiffusion(table, order);

// The original image has LAS axes. This axial Siemens scan reports LPS.
// This basis change is a reflection, separate from the proper rotations.
const toLPS = ([x, y, z]) => [x, -y, z];
assert.deepEqual(scanner.map(row => row.frame), [1, 2, 3]);
const scannerError = Math.max(...scanner.flatMap(({ frame, gradient }) => {
  const row = shuffled.find(item => item.sourceFrame === frame);
  return toLPS(row.gradient).map((x, axis) => Math.abs(x - gradient[axis]));
}));
assert.ok(scannerError < 1e-6, "Signed input gradients differ from Siemens headers");

function correct(shift) {
  return rotateDiffusionByFrame(shuffled, {
    sourceSpace, targetSpace: "motion-corrected",
    rotations: rotations.map((_, sourceFrame) => ({
      sourceFrame, rotation: rotations[(sourceFrame + shift) % table.length]
    })).reverse()
  });
}

const result = correct(0);
let maxComponentError = 0;
for (const [index, row] of result.entries()) {
  const id = order[index];
  assert.equal(row.frame, index);
  assert.equal(row.sourceFrame, id);
  assert.equal(row.bValue, weights[id]);
  assert.equal(row.space, "motion-corrected");
  assert.equal(row.gradient.length, 3);
  if (!row.bValue) assert.ok(row.gradient.every(x => x === 0));
  row.gradient.forEach((x, axis) => {
    maxComponentError = Math.max(maxComponentError, Math.abs(x - expected[id][axis]));
  });
}
assert.ok(maxComponentError < 1e-12, "Direction differs from SciPy");

function differences(frames) {
  const active = frames.filter(row => row.bValue > 0);
  assert.equal(active.length, 64);
  const errors = [];
  for (const [i, a] of active.entries()) {
    for (const b of active.slice(i + 1)) {
      const dot = a.gradient.reduce((sum, x, axis) => sum + x * b.gradient[axis], 0);
      errors.push(Math.abs(dot - products[a.sourceFrame][b.sourceFrame]));
    }
  }
  assert.equal(errors.length, 2016);
  return { max: Math.max(...errors), mean: errors.reduce((sum, x) => sum + x, 0) / errors.length };
}
const corrected = differences(result);
const uncorrected = differences(shuffled);
const shifted = differences(correct(1));
const tolerance = 5e-5;
assert.ok(corrected.max < tolerance, "Pairwise directions disagree with QSIPrep");
assert.ok(Math.min(uncorrected.max, shifted.max) > 10 * tolerance, "Motion controls lost sensitivity");

// A common rigid rotation into ACPC preserves signed triple products.
// An extra reflection of any one axis negates all of them.
const directions = result.filter(row => row.bValue > 0)
  .sort((a, b) => a.sourceFrame - b.sourceFrame).map(row => toLPS(row.gradient));
let triples = 0, maxVolumeError = 0, reflected = 0;
for (let i = 0; i < directions.length; ++i) {
  const [a, b, c] = directions[i];
  for (let j = i + 1; j < directions.length; ++j) {
    const [d, e, f] = directions[j];
    for (let k = j + 1; k < directions.length; ++k) {
      const [x, y, z] = directions[k];
      const volume = (b*f - c*e)*x + (c*d - a*f)*y + (a*e - b*d)*z;
      const target = volumes[triples++];
      maxVolumeError = Math.max(maxVolumeError, Math.abs(volume - target));
      reflected = Math.max(reflected, Math.abs(-volume - target));
    }
  }
}
assert.equal(triples, 41664);
assert.equal(volumes.length, triples);
assert.ok(maxVolumeError < tolerance, "Signed gradient volumes disagree with QSIPrep");
assert.ok(reflected > 1.5, "Handedness control lost sensitivity");
console.log(JSON.stringify({ frames: 72, baselines: 8, pairs: 2016, maxComponentError,
  corrected, uncorrected, shifted, scannerError, triples, maxVolumeError, reflected }));
