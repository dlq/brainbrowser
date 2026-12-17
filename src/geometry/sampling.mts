// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Matrix } from "./affine.mjs";
import type { Location, Point } from "./voxel-geometry.mjs";

// A host can reuse the same three numbers for every location it reports.
// Copy before another host call, including when capturing a portable record.
export function copyPoint(input: unknown): Point {
  if (!Array.isArray(input) || input.length !== 3) throw new TypeError("Expected three finite coordinates");
  const point: Point = [input[0], input[1], input[2]];
  if (!point.every(Number.isFinite)) throw new TypeError("Expected three finite coordinates");
  return Object.freeze(point);
}

/** Snapshot only public coordinates before a host can reuse its scratch arrays. */
export function copyLocation({ storedVoxel, nearestStoredVoxel, rasVoxel, worldMM }: Location): Location {
  return Object.freeze({
    storedVoxel: copyPoint(storedVoxel),
    nearestStoredVoxel: nearestStoredVoxel && copyPoint(nearestStoredVoxel),
    rasVoxel: rasVoxel && copyPoint(rasVoxel),
    worldMM: worldMM && copyPoint(worldMM)
  });
}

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
