// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { diffusionTable, rotateDiffusion, rotateDiffusionByFrame } from "../../build/geometry/index.mjs";

if (process.argv.length !== 3) throw new Error("Pass the reference directory from absolute.py and diffusion.py");
const read = name => readFileSync(join(process.argv[2], name), "utf8");
const rotations = JSON.parse(read("absolute.json"));
const input = JSON.parse(read("diffusion.json"));
const output = read("space-ACPC_desc-preproc_dwi.bvec");
assert.equal(createHash("sha256").update(output).digest("hex"),
  "feaee2679cfcc5da6a12d9ddf45a1bd8c0af917a24b4dc37874f5a7996d9750a");
const axes = output.trim().split("\n").map(row => row.trim().split(/\s+/).map(Number));
assert.equal(rotations.length, 2);
assert.equal(input.weights[0], 0, "Registration needs a b=0 reference");
const table = diffusionTable(72, input.source.map((gradient, frame) =>
  ({ frame, gradient, bValue: input.weights[frame] })), "source-LAS");
const corrected = rotateDiffusionByFrame(table, {
  sourceSpace: "source-LAS", targetSpace: "corrected-LAS",
  rotations: input.rotations.map((rotation, sourceFrame) => ({ rotation, sourceFrame }))
});
const lps = diffusionTable(72, corrected.map(({ gradient: [x, y, z], frame, bValue }) =>
  ({ frame, bValue, gradient: [x, -y, z] })), "corrected-LPS");

function maxDegrees(rotation) {
  const rows = rotateDiffusion(lps, rotation, "ACPC-LPS").filter(row => row.bValue > 0);
  assert.equal(rows.length, 64);
  return Math.max(...rows.map(({ frame, gradient }) => {
    const reference = axes.map(axis => axis[frame]);
    const dot = gradient.reduce((sum, value, i) => sum + value * reference[i], 0);
    const cosine = dot / (Math.hypot(...reference) * Math.hypot(...gradient));
    return Math.acos(Math.max(-1, Math.min(1, cosine))) * 180 / Math.PI;
  }));
}

for (const rotation of rotations) {
  const error = maxDegrees(rotation);
  const reversed = maxDegrees(rotation.map((_, i) => rotation.map(row => row[i])));
  assert.ok(error < 2, "Image-derived ACPC direction error exceeds two degrees");
  assert.ok(reversed > 10, "Reversing the registration should break ACPC agreement");
  console.log(JSON.stringify({ directions: 64, maxErrorDegrees: error, reversedDegrees: reversed }));
}
