// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import fixture from "./nifti1-fixture.cjs";

const [name, version] = process.argv.slice(2);
const manifest = JSON.parse(readFileSync("node_modules/" + name + "/package.json", "utf8"));
assert.equal(manifest.name, name);
assert.equal(manifest.version, version);
const entries = Object.keys(manifest.exports);
for (const key of entries) {
  const entry = name + key.slice(1);
  assert(Object.keys(await import(entry)).length, "Empty entry point " + entry);
}

const bytes = new Uint8Array(fixture([5, 7, 4], [2, 3, 4], 4,
  [[-2, 0, 0, 10], [0, 3, 0, 20], [0, 0, 4, 30]], (i, j, k, t) => 1000 * t + 100 * k + 10 * j + i));
const viewer = name === "@brainbrowser/viewer";
const geometry = await import(viewer ? "@brainbrowser/viewer/geometry" : "@brainbrowser/geometry");
let image;
if (viewer) {
  const { readScalarImage } = await import("@brainbrowser/viewer");
  image = await readScalarImage(gzipSync(bytes));
} else {
  image = await geometry.loadProgressiveNifti({
    size: bytes.length, async read(offset, length) { return bytes.slice(offset, offset + length); }
  }, { signal: new AbortController().signal, chunkBytes: 352, maxBytes: 4096, maxPreviewBytes: 0 });
}

// X increases leftward in storage, so RAS index 1 selects stored column 3.
const report = geometry.measureVoxel(image, { space: "rasVoxel", xyz: [1, 2, 3] }, [0, 1, 2, 3]);
assert.deepEqual(report.storedVoxel, [3, 2, 3]);
assert.deepEqual(report.worldMM, [4, 26, 42]);
assert.deepEqual(report.samples, [323, 1323, 2323, 3323].map((value, frame) => ({ frame, value })));
console.log(name, version, entries.length, "offline imports and reflected voxel trace passed");
