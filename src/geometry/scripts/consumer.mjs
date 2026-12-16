// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { createVoxelGeometry, selectNiftiAffine } from "@brainbrowser/geometry";
import { validateAffine } from "@brainbrowser/geometry/affine";

const matrix = [[0, -2.5, 0, -32], [2, 0, 0, -50], [0, 0, 3, -36]];
assert.equal(validateAffine(matrix).valid, true);
const transform = selectNiftiAffine({ xyztUnits: 10, sform: { code: 1, matrix } });
const geometry = createVoxelGeometry([32, 40, 24], transform);
const point = geometry.locate({ space: "rasVoxel", xyz: [9, 17, 8] });
assert.deepEqual(point.storedVoxel, [17, 30, 8]);
assert.deepEqual(point.worldMM, [-107, -16, -12]);
assert.deepEqual(geometry.locate({ space: "worldMM", xyz: point.worldMM }).nearestStoredVoxel, [17, 30, 8]);
