// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

export async function checkGeometryExamples(dir) {
  const readme = readFileSync(join(dir, "node_modules/@brainbrowser/geometry/README.md"), "utf8");
  const blocks = [...readme.matchAll(/^```js\n([\s\S]*?)\n```$/gm)].map(match => match[1]);
  assert.equal(blocks.length, 4);

  // Supply the host inputs once. The four examples share image and selection.
  const file = join(dir, "geometry-examples.mjs");
  writeFileSync(file, `
import { createScalarImage } from "@brainbrowser/geometry";
const source = { id: "phantom", revision: "1" };
const dimensions = [4, 4, 4];
const volume = {
  type: "nifti", data: Int16Array.from({ length: 128 }, (_, i) => i),
  header: { time: { space_length: 2 }, nifti: {
    dimensions, xyztUnits: 10, qform: { code: 0, qfac: 1 },
    sform: { code: 1, matrix: [[1,0,0,0], [0,1,0,0], [0,0,1,0]] }
  } }
};
const reflected = offset => createScalarImage({
  dimensions, frames: 1, read: i => i + offset,
  affineMM: [[-1,0,0,3], [0,1,0,0], [0,0,1,0]]
});
const otherImage = reflected(100), labels = reflected(10);
const pixels = [];
const console = { log: value => pixels.push(value) };
${blocks.join("\n")}
export { point, location, signal, verified, result, label, report, pixels };
`);
  const { point, location, signal, verified, result, label, report, pixels } = await import(pathToFileURL(file));
  assert.deepEqual(point.storedVoxel, [17, 30, 8]);
  assert.deepEqual(point.worldMM, [-107, -16, -12]);
  // (1,2,3) is flat index 57, or 58 in the reflected target. Frames are 64 voxels apart.
  assert.deepEqual(location.worldMM, [1, 2, 3]);
  assert.deepEqual(signal, [57, 121]);
  assert.equal(verified.value, 57);
  assert.deepEqual([result.linked, result.a.value, result.b.value, result.differenceReason],
    [true, 57, 158, "units-unconfirmed"]);
  assert.equal(label, 68);
  assert.deepEqual(report.samples, [{ frame: 0, value: 57 }, { frame: 1, value: 121 }]);
  assert.deepEqual(pixels, [57]);
  console.log("All four installed geometry README examples passed");
}
