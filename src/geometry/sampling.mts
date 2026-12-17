// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Matrix } from "./affine.mjs";
import type { Point } from "./voxel-geometry.mjs";

// A translated grid can lose many voxel ulps when mapping world back to
// stored coordinates. For nearest sampling only, recover a half tie if its
// forward projection exactly reproduces every affected world coordinate.
// The search radius bounds the correction. Proximity alone is insufficient.
export function recoverHalfTies(stored: Point, world: Point, affine: Matrix): Point {
  let result = stored;
  for (let axis = 0; axis < 3; ++axis) {
    const value = stored[axis];
    const half = Math.floor(value) + .5;
    if (!(half > value && half - value <= 1e-10)) continue;
    const x = axis === 0 ? half : result[0];
    const y = axis === 1 ? half : result[1];
    const z = axis === 2 ? half : result[2];
    // Roundoff on an independent axis cannot disprove the tie.
    if (affine.every((row, i) => row[axis] === 0 ||
        row[0] * x + row[1] * y + row[2] * z + row[3] === world[i])) {
      result = [x, y, z];
    }
  }
  return result;
}
