// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import {
  captureFinding, captureViewerState, createSurfaceReview, createNiftiGeometry, createVoxelGeometry,
  parseFinding, selectNiftiAffine, verifyFinding
} from "@brainbrowser/geometry";
import { validateAffine } from "@brainbrowser/geometry/affine";
import { loadProgressiveNifti } from "@brainbrowser/geometry/progressive";
import { diffusionTable, reorderDiffusion, rotateDiffusionByFrame } from "@brainbrowser/geometry";

const matrix = [[0, -2.5, 0, -32], [2, 0, 0, -50], [0, 0, 3, -36]];
assert.equal(validateAffine(matrix).valid, true);
const transform = selectNiftiAffine({ xyztUnits: 10, sform: { code: 1, matrix } });
const geometry = createVoxelGeometry([32, 40, 24], transform);
const point = geometry.locate({ space: "rasVoxel", xyz: [9, 17, 8] });
assert.deepEqual(point.storedVoxel, [17, 30, 8]);
assert.deepEqual(point.worldMM, [-107, -16, -12]);
assert.deepEqual(geometry.locate({ space: "worldMM", xyz: point.worldMM }).nearestStoredVoxel, [17, 30, 8]);

const image = createNiftiGeometry({
  type: "nifti", data: new Int16Array([7, 9]),
  header: { nifti: {
    dimensions: [2, 1, 1], xyztUnits: 10, sform: { code: 1, matrix }, qform: { code: 0, qfac: 1 }
  } }
});
const source = { id: "example", revision: "1" };
const state = captureViewerState(image, { source, position: { space: "storedVoxel", xyz: [1, 0, 0] } });
const finding = parseFinding(JSON.parse(JSON.stringify(captureFinding(image, source, state))));
assert.equal(finding.value, 9);
assert.throws(() => verifyFinding(image, { ...source, revision: "2" }, finding), /revision/);

const review = createSurfaceReview({ vertices: [-32, -48, -36] }, image, {
  mesh: { id: "left", revision: "1" }, volume: source, registration: "same-world", maxDistanceMM: 0
});
const cortical = review.verifyFinding(JSON.parse(JSON.stringify(review.captureFinding({ vertex: 0 }))));
assert.deepEqual(cortical.volume, finding);

// Two single-voxel frames delivered as exact byte ranges.
const bytes = new Uint8Array(356);
const header = new DataView(bytes.buffer);
header.setInt32(0, 348, true);
[4, 1, 1, 1, 2, 1, 1, 1].forEach((size, i) => header.setInt16(40 + 2 * i, size, true));
header.setInt16(70, 4, true);
header.setInt16(72, 16, true);
header.setFloat32(108, 352, true);
bytes[123] = 2;
header.setInt16(254, 1, true);
for (const offset of [280, 300, 320]) header.setFloat32(offset, 1, true);
bytes.set([110, 43, 49, 0], 344);
header.setInt16(352, 7, true);
header.setInt16(354, 9, true);
const first = { space: "storedVoxel", xyz: [0, 0, 0] };
let preview;
const loaded = await loadProgressiveNifti({
  size: bytes.length, async read(start, count) { return bytes.slice(start, start + count); }
}, {
  signal: new AbortController().signal, maxBytes: 1024, maxPreviewBytes: 354, chunkBytes: 64,
  onPreview(image) { preview = image.sample(first); }
});
assert.equal(preview, 7);
const gradients = diffusionTable(loaded.frames, [
  { frame: 0, bValue: 0, gradient: [0, 0, 0] },
  { frame: 1, bValue: 1000, gradient: [1, 0, 0] }
], "scanner");
assert.equal(loaded.sample(first, reorderDiffusion(gradients, [1, 0])[0].sourceFrame), 9);
const moved = rotateDiffusionByFrame(reorderDiffusion(gradients, [1, 0]), {
  sourceSpace: "scanner", targetSpace: "reference", rotations: [
    { sourceFrame: 0, rotation: [[1, 0, 0], [0, 1, 0], [0, 0, 1]] },
    { sourceFrame: 1, rotation: [[0, 0, 1], [1, 0, 0], [0, 1, 0]] }
  ]
});
assert.deepEqual(moved[0].gradient, [0, 1, 0]);
