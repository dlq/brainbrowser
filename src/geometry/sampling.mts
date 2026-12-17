// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Matrix } from "./affine.mjs";
import type { Location, Point, Position } from "./voxel-geometry.mjs";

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

// Keep the original world cursor during affine registration. A symbol
// lets separately installed geometry and viewer modules share this context
// through locate(position) without interpreting extra JSON fields as input.
export const registrationContext = Symbol.for("brainbrowser.geometry.registrationContext.v1");
export type RegisteredPosition = Position & { readonly [registrationContext]?: RegistrationContext };
export interface RegistrationContext {
  readonly point: Point;
  readonly from: "a" | "b";
  readonly matrix: Matrix;
  readonly inverse: Matrix;
}

const radius = 1e-10;

export function nearHalf(value: number) {
  return Math.abs(value - (Math.floor(value) + .5)) <= radius;
}

// Only for nearest sampling. On oblique grids the inverse can lose a few
// ulps on several axes together. Project a nearby boundary using the same
// evaluation order as locate(), including any other near centres or ties.
export function recoverHalfTies(
  stored: Point, world: Point, affine: Matrix, inverse: Matrix, registration?: RegistrationContext
): Point {
  if (!stored.some(nearHalf)) return stored;
  const reference = stored.map(value => {
    const grid = Math.round(2 * value) / 2;
    if (Math.abs(grid - value) <= radius) return grid;
    // Differing grid spacings can put a companion axis at e.g. 7.25.
    // Use a nearby binary32 fraction only as a reference for subtraction.
    const fraction = Math.fround(value);
    return Math.abs(fraction - value) <= radius ? fraction : null;
  });
  const projected = project(affine, reference.map((value, i) => value ?? stored[i]));
  let residual = projected.map((v, i) => world[i] - v);
  let toSource: Matrix | undefined, toTarget: Matrix | undefined;
  // Subtract in the original cursor space before applying the two linear
  // transforms. Otherwise the mapped point can already have lost a bit.
  if (registration) {
    const { point, matrix, inverse: back, from } = registration;
    if (from === "b") {
      const boundary = project(matrix, projected);
      residual = point.map((v, i) => v - boundary[i]);
      toSource = matrix;
      toTarget = back;
    } else {
      // An inverse estimate of the source boundary introduces its own
      // roundoff. Use a nearby binary32 point only if its forward map
      // reproduces the target boundary exactly.
      const boundary = point.map(v => Math.abs(v - Math.fround(v)) <= radius ? Math.fround(v) : v);
      if (project(matrix, boundary).every((v, i) => v === projected[i])) {
        residual = point.map((v, i) => v - boundary[i]);
        toSource = back;
        toTarget = matrix;
      }
    }
  }
  function sample(i: number) {
    const value = stored[i];
    if (!nearHalf(value)) return value;
    // Project the small displacement separately. Adding it back to the
    // half index could erase the distinction between adjacent world points.
    let delta = 0, magnitude = 0;
    for (let j = 0; j < 3; j++) {
      if (residual[j] === 0) continue;
      const coefficient = toTarget ? product(inverse, toTarget, i, j) : inverse[i][j];
      if (coefficient === 0) continue;
      // A freely varying companion coordinate can itself carry inverse
      // roundoff. Only a known grid reference can establish the side.
      if (reference.some((v, k) => v === null &&
          (toSource ? product(toSource, affine, j, k) : affine[j][k]) !== 0)) return value;
      const part = coefficient * residual[j];
      delta += part;
      magnitude += Math.abs(part);
    }
    // Bound cancellation in the dot product by the displacement alone.
    return Math.floor(value) + (delta < -4 * Number.EPSILON * magnitude ? 0 : 1);
  }
  return [sample(0), sample(1), sample(2)];
}

export function project(matrix: Matrix, [x, y, z]: readonly number[], translate = true): Point {
  function component(i: number) {
    const [a, b, c, t] = matrix[i];
    return a * x + b * y + c * z + (translate ? t : 0);
  }
  return [component(0), component(1), component(2)];
}

// Two oblique rotations can cancel exactly. A rounding residual in a zero
// coefficient must not turn a move along one axis into a move on another.
function product(left: Matrix, right: Matrix, r: number, column: number) {
  const a = left[r][0] * right[0][column], b = left[r][1] * right[1][column], c = left[r][2] * right[2][column];
  const sum = a + b + c;
  return Math.abs(sum) <= 4 * Number.EPSILON * (Math.abs(a) + Math.abs(b) + Math.abs(c)) ? 0 : sum;
}
