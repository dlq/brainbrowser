// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { diffusionTable, reorderDiffusion, rotateDiffusionByFrame } from "../../build/geometry/index.mjs";

if (process.argv.length !== 3) throw new Error("Pass the reference directory from diffusion.py");
const { weights, source, rotations, expected, products } = JSON.parse(
  readFileSync(join(process.argv[2], "diffusion.json"), "utf8"));
const sourceSpace = "confounds";
const table = diffusionTable(72, source.map((gradient, frame) => ({
  frame, gradient, bValue: weights[frame]
})), sourceSpace);
// 13 and 72 are coprime. Keep image order, motion table order and
// acquisition order distinct so a positional join cannot pass by accident.
const order = table.map((_, i) => (13 * i + 7) % 72);
const shuffled = reorderDiffusion(table, order);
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
console.log(JSON.stringify({ frames: 72, baselines: 8, pairs: 2016, maxComponentError,
  corrected, uncorrected, shifted }));
