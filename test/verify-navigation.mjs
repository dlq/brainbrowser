// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { selectNiftiAffine } from "../build/geometry/nifti-affine.mjs";
import { createVoxelGeometry } from "../build/geometry/voxel-geometry.mjs";

const dimensions = [32, 40, 24];
const cases = [
  ["positive", [2, 0, 0, 2.5], [9, 17, 8], [-14, -7.5, -12], 99],
  ["reflected", [-2, 0, 0, 2.5], [22, 17, 8], [-76, -7.5, -12], 112],
  ["permuted", [0, -2.5, 2, 0], [17, 30, 8], [-107, -16, -12], 133]
];

// Runs on the same browser page as the legacy NIfTI assertions.
function sample({ dimensions, matrix, stored }) {
  const bytes = niftiFixture(dimensions, [2, 2.5, 3], 8, matrix,
    (i, j, k, t) => 20 + i + 2 * j + 3 * k + 4 * t);
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("NIfTI loader timed out")), 3000);
    BrainBrowser.VolumeViewer.volume_loaders.nifti1({ nii_source: bytes }, volume => {
      clearTimeout(timer);
      // The legacy NIfTI loader takes file axes in slowest-to-fastest order.
      const [i, j, k] = stored;
      const { x, y, z } = volume.voxelToWorld(k, j, i);
      volume.setWorldCoords(x, y, z);
      volume.current_time = 3;
      resolve({
        world: [x, y, z],
        voxel: volume.getVoxelCoords(),
        signal: Array.from({ length: 8 }, (_, t) => volume.getIntensityValue(k, j, i, t)),
        cursor: volume.getIntensityValue()
      });
    });
  });
}

export async function verifyNavigation(page) {
  for (const [name, [a, b, c, d], stored, mm, value] of cases) {
    const matrix = [[a, b, 0, -32], [c, d, 0, -50], [0, 0, 3, -36]];
    const selection = selectNiftiAffine({ sform: { code: 1, matrix }, xyztUnits: 10 });
    const geometry = createVoxelGeometry(dimensions, selection);
    const position = geometry.locate({ space: "rasVoxel", xyz: [9, 17, 8] });
    assert.deepEqual(position.nearestStoredVoxel, stored);
    assert.deepEqual(position.worldMM, mm);
    const result = await page.evaluate(sample, { dimensions, matrix, stored: position.nearestStoredVoxel });
    assert.deepEqual(result.world, mm);
    assert.deepEqual(result.voxel, { i: stored[2], j: stored[1], k: stored[0] });
    assert.deepEqual(result.signal, Array.from({ length: 8 }, (_, t) => value + 4 * (t - 3)));
    assert.equal(result.cursor, value);
    console.log(name, "frame 3 value", result.cursor);
  }
}
