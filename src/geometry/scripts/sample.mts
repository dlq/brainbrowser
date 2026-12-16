// SPDX-License-Identifier: AGPL-3.0-or-later
import { createNiftiGeometry, type NiftiVolume } from "@brainbrowser/geometry/nifti-volume";
import type { Position } from "@brainbrowser/geometry";

const data = new Int16Array(32 * 40 * 24 * 4);
// In the permuted image RAS (9,17,8) corresponds to stored (17,30,8).
for (let frame = 0; frame < 4; frame++) {
  data[frame * 30720 + 8 * 1280 + 30 * 32 + 17] = 20 + 17 + 2 * 30 + 3 * 8 + 4 * frame;
}
const volume: NiftiVolume = {
  type: "nifti", data,
  header: {
    time: { space_length: 4 },
    nifti: {
      dimensions: [32, 40, 24], xyztUnits: 10, qform: { code: 0, qfac: 1 },
      sform: { code: 1, matrix: [[0, -2.5, 0, -32], [2, 0, 0, -50], [0, 0, 3, -36]] }
    }
  }
};
const image = createNiftiGeometry(volume);
const ras: Position = { space: "rasVoxel", xyz: [9, 17, 8] };
const world: Position = { space: "worldMM", xyz: [-107, -16, -12] };
if (image.frames !== 4 || image.sample(ras) !== 121 || image.sample(world, 3) !== 133) {
  throw new Error("Unexpected voxel or frame from installed NIfTI bridge");
}
if (image.sample({ space: "storedVoxel", xyz: [32, 0, 0] }) !== null) {
  throw new Error("Expected null outside the image");
}
