// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Matrix } from "./affine.mjs";

export type Point = readonly [number, number, number];
export interface Position {
  space: "storedVoxel" | "rasVoxel" | "worldMM";
  xyz: Point;
}
export interface Location {
  readonly storedVoxel: Point;
  readonly rasVoxel: Point | null;
  readonly worldMM: Point | null;
  /** Null when the nearest sample lies outside the image. */
  readonly nearestStoredVoxel: Point | null;
}
export interface VoxelGeometry {
  readonly dimensions: Point;
  readonly rasDimensions: Point | null;
  readonly diagnostics: readonly string[];
  locate(position: Position): Location;
}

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
// Keep the offset separate along axes with the same physical origin.
// Adding even a modest scanner origin can erase the last bit of a voxel.
export interface Projection {
  readonly origin: Point;
  readonly basis?: { rows: readonly (readonly number[])[]; position: readonly number[] };
  readonly correction?: Point;
  readonly displacement?: Point;
  readonly grid?: { affine: Matrix; nearest: Point; worldMM: Point };
}
export const projectionContext = Symbol.for("brainbrowser.geometry.projectionContext.v1");
export interface ProjectionContext {
  projection?: Projection;
}
export type RegisteredPosition = Position & {
  readonly [registrationContext]?: RegistrationContext;
  readonly [projectionContext]?: ProjectionContext;
};
export interface RegistrationContext {
  readonly point: Point;
  readonly from: "a" | "b";
  readonly matrix: Matrix;
  readonly inverse: Matrix;
}

// Surface and volume probes must classify a missing transform identically.
// Preserve any registration context on a mapped position. A new projection
// belongs only to the source end of a link.
export function probeLocation(volume: VoxelGeometry, position: Position | null, link?: ProjectionContext) {
  if (!position?.xyz || position.xyz.length !== 3 || !Array.from(position.xyz).every(Number.isFinite)) {
    return "invalid-position";
  }
  try {
    const request: RegisteredPosition = link
      ? { space: position.space, xyz: position.xyz, [projectionContext]: link }
      : position;
    return copyLocation(volume.locate(request));
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    return position.space === "worldMM" ? "missing-world" : "invalid-position";
  }
}

const radius = 1e-10;

export function nearHalf(value: number) {
  return Math.abs(value - (Math.floor(value) + 0.5)) <= radius;
}

// Scaling one column by a power of two introduces no product or sum
// roundoff. With mixed columns or decimal products, preserve the existing
// world tie instead of treating an arithmetic residual as a cursor move.
function exactOffset(row: readonly number[], position: readonly number[]) {
  let result = 0;
  for (let i = 0; i < 3; i++) {
    if (!row[i] || !position[i]) continue;
    const magnitude = Math.abs(position[i]);
    if (result !== 0 || 2 ** Math.round(Math.log2(magnitude)) !== magnitude) return null;
    result = row[i] * position[i];
  }
  return result;
}

function sharedAxes({ origin }: Projection, affine: Matrix, registration?: RegistrationContext) {
  if (!registration) return origin.map((v, i) => v === affine[i][3]);
  const { matrix, from } = registration;
  // Only translations preserve the three world axes independently.
  if (!matrix.every((row, i) => row.every((v, j) => j === 3 || v === Number(i === j)))) return;
  return origin.map((v, i) => {
    const target = affine[i][3],
      shift = matrix[i][3];
    return from === "a" ? v + shift === target : target + shift === v;
  });
}

// Subtract in the original cursor space. The mapped position may already
// have rounded an adjacent point onto the boundary.
function registeredResidual({ point, matrix, inverse, from }: RegistrationContext, projected: Point) {
  const reverse = from === "b";
  // For A-to-B there is no exact inverse boundary. Use a nearby binary32
  // point only if its forward map reproduces the target boundary exactly.
  const boundary = reverse
    ? project(matrix, projected)
    : point.map(v => (Math.abs(v - Math.fround(v)) <= radius ? Math.fround(v) : v));
  if (!reverse && project(matrix, boundary).some((v, i) => v !== projected[i])) return;
  return {
    residual: point.map((v, i) => v - boundary[i]),
    toSource: reverse ? matrix : inverse,
    toTarget: reverse ? inverse : matrix
  };
}

// Only for nearest sampling. On oblique grids the inverse can lose a few
// ulps on several axes together. Project a nearby boundary using the same
// evaluation order as locate(), including any other near centres or ties.
export function recoverHalfTies(
  stored: Point,
  world: Point,
  affine: Matrix,
  inverse: Matrix,
  registration?: RegistrationContext,
  projection?: Projection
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
  const boundaryVoxel = reference.map((value, i) => value ?? stored[i]);
  const projected = project(affine, boundaryVoxel);
  const shared = projection && sharedAxes(projection, affine, registration);
  const mapped = registration && !shared?.every(Boolean) ? registeredResidual(registration, projected) : undefined;
  const residual = mapped?.residual ?? projected.map((v, i) => world[i] - v);
  const grid = projection?.grid;
  let local: (number | null)[] | undefined;
  let matching: boolean[] | undefined;
  if (projection && shared) {
    const { basis, correction, displacement } = projection;
    if (grid)
      matching = shared.map(
        (aligned, i) => aligned && !displacement?.[i] && grid.affine[i].every((v, j) => j === 3 || v === affine[i][j])
      );
    local = shared.map((aligned, i) => {
      if (!aligned) return null;
      const source = basis ? exactOffset(basis.rows[i], basis.position) : 0;
      const target = exactOffset(affine[i], boundaryVoxel);
      if (source === null || target === null) return null;
      return source + (displacement?.[i] ?? 0) - target + (correction?.[i] ?? 0);
    });
  }
  function sample(i: number) {
    // Reuse the original rounded cursor (including reflected RAS input)
    // when every world component needed for this voxel axis matches.
    if (grid && matching?.every((same, j) => same || inverse[i][j] === 0)) return grid.nearest[i];
    const value = stored[i];
    if (!nearHalf(value)) return value;
    // A different slice origin need not affect an in-plane label. For a
    // shear or rotation, use local offsets only as a complete set. Mixing
    // them with rounded world differences can change the sign of the sum.
    const differences = local?.every((v, j) => v !== null || inverse[i][j] === 0) ? local : residual;
    // Project the small displacement separately. Adding it back to the
    // half index could erase the distinction between adjacent world points.
    let delta = 0,
      magnitude = 0;
    for (let j = 0; j < 3; j++) {
      const difference = differences[j];
      if (difference === 0 || difference === null) continue;
      const coefficient = mapped ? product(inverse, mapped.toTarget, i, j) : inverse[i][j];
      if (coefficient === 0) continue;
      // A freely varying companion coordinate can itself carry inverse
      // roundoff. Only a known grid reference can establish the side.
      if (
        reference.some((v, k) => v === null && (mapped ? product(mapped.toSource, affine, j, k) : affine[j][k]) !== 0)
      )
        return value;
      const part = coefficient * difference;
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
  const a = left[r][0] * right[0][column],
    b = left[r][1] * right[1][column],
    c = left[r][2] * right[2][column];
  const sum = a + b + c;
  return Math.abs(sum) <= 4 * Number.EPSILON * (Math.abs(a) + Math.abs(b) + Math.abs(c)) ? 0 : sum;
}
