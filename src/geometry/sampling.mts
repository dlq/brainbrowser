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

const radius = 1e-10;

export function nearHalf(value: number) {
  return Math.abs(value - (Math.floor(value) + .5)) <= radius;
}

// Only for nearest sampling. On oblique grids the inverse can lose a few
// ulps on several axes together. Project a nearby boundary using the same
// evaluation order as locate(), including any other near centres or ties.
export function recoverHalfTies(stored: Point, world: Point, affine: Matrix, inverse: Matrix): Point {
  if (!stored.some(nearHalf)) return stored;
  const reference = stored.map(value => {
    const grid = Math.round(2 * value) / 2;
    if (Math.abs(grid - value) <= radius) return grid;
    // Differing grid spacings can put a companion axis at e.g. 7.25.
    // Use a nearby binary32 fraction only as a reference for subtraction.
    const fraction = Math.fround(value);
    return Math.abs(fraction - value) <= radius ? fraction : null;
  });
  const [x, y, z] = reference.map((value, i) => value ?? stored[i]);
  const residual = [0, 1, 2].map(i => {
    const [a, b, c, t] = affine[i];
    return world[i] - (a * x + b * y + c * z + t);
  });
  function sample(i: number) {
    const value = stored[i];
    if (!nearHalf(value)) return value;
    // Project the small displacement separately. Adding it back to the
    // half index could erase the distinction between adjacent world points.
    let delta = 0, magnitude = 0;
    for (let j = 0; j < 3; j++) {
      if (inverse[i][j] === 0 || residual[j] === 0) continue;
      // A freely varying companion coordinate can itself carry inverse
      // roundoff. Only a known grid reference can establish the side.
      if (reference.some((v, k) => affine[j][k] !== 0 && v === null)) return value;
      const part = inverse[i][j] * residual[j];
      delta += part;
      magnitude += Math.abs(part);
    }
    // Bound cancellation in the dot product by the displacement alone.
    return Math.floor(value) + (delta < -4 * Number.EPSILON * magnitude ? 0 : 1);
  }
  return [sample(0), sample(1), sample(2)];
}
