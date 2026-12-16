// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import {
  captureFinding, captureViewerState, createNiftiGeometry, createVoxelGeometry,
  parseFinding, selectNiftiAffine, verifyFinding
} from "@brainbrowser/geometry";
import { validateAffine } from "@brainbrowser/geometry/affine";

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
