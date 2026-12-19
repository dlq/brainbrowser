// SPDX-License-Identifier: AGPL-3.0-or-later
import { toMillimeters, validateAffine } from "./affine.mjs";
import type { Matrix, MatrixInput, SpatialUnits } from "./affine.mjs";
import { nearHalf, project, projectionContext, recoverHalfTies, registrationContext,
  type RegisteredPosition } from "./sampling.mjs";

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

const permutations = [
  [0, 1, 2], [0, 2, 1], [1, 0, 2],
  [1, 2, 0], [2, 0, 1], [2, 1, 0]
];

// Choose one stored axis per RAS axis. Score normalized columns so voxel
// spacing cannot change the assignment. Never guess between near ties.
function orientation(matrix: Matrix) {
  const lengths = [0, 1, 2].map(c => Math.hypot(matrix[0][c], matrix[1][c], matrix[2][c]));
  const candidates = permutations.map(axes => {
    const components = axes.map((c, r) => matrix[r][c] / lengths[c]);
    const score = components.reduce((sum, value) => sum + Math.abs(value), 0);
    return { axes, components, score };
  });
  candidates.sort((a, b) => b.score - a.score);
  const best = candidates[0];
  if (best.score - candidates[1].score <= 1e-6 ||
      best.components.some(value => Math.abs(value) <= 1e-6)) return null;
  return best.axes.map((axis, r) => ({ axis, reversed: best.components[r] < 0 }));
}

function triplet(values: readonly number[]): Point {
  if ((!Array.isArray(values) && !ArrayBuffer.isView(values)) || values.length !== 3) {
    throw new TypeError("Expected three coordinates");
  }
  const copy = Array.from(values);
  if (!copy.every(Number.isFinite)) throw new RangeError("Coordinates must be finite");
  return Object.freeze(copy) as Point;
}

/** Inverse transforms can put an exact half tie a few ulps below the boundary.
 * Only correct transformed samples. Never perturb an explicit stored index. */
export function nearestTransformed(value: number): number {
  const rounded = Math.round(value) + 0;
  const gap = rounded + 0.5 - value;
  const tolerance = Math.min(1e-10, 4 * Number.EPSILON * Math.max(1, Math.abs(value)));
  return gap > 0 && gap <= tolerance ? rounded + 1 : rounded;
}

// Accept a RAS-positive stored-to-world affine, including the raw affine
// and units returned by selectNiftiAffine. No volume data is reordered.
export function createVoxelGeometry(
  dimensions: Point,
  { affine = null, units = null }: { affine?: MatrixInput | null; units?: SpatialUnits | null } = {}
): VoxelGeometry {
  const size = triplet(dimensions);
  if (!size.every(n => Number.isSafeInteger(n) && n > 0)) {
    throw new RangeError("Dimensions must be positive safe integers");
  }

  const checked = validateAffine(affine);
  const mapping = checked.valid ? orientation(checked.matrix) : null;
  const world = checked.valid ? toMillimeters(checked.matrix, units) : null;
  const diagnostics = [];
  if (!checked.valid) diagnostics.push(affine === null ? "missing-affine" : checked.reason);
  else {
    if (!mapping) diagnostics.push("ambiguous-orientation");
    if (!world) diagnostics.push("unknown-units");
    else if (!world.valid) diagnostics.push("invalid-mm-transform");
  }

  function orient(value: number, { axis, reversed }: { axis: number; reversed: boolean }) {
    return reversed ? size[axis] - 1 - value : value;
  }

  function locate({ space, xyz, [registrationContext]: context, [projectionContext]: link }: RegisteredPosition): Location {
    const input = triplet(xyz);
    let stored: Point;
    let nearest: number[];
    let residual: number[] | undefined;
    switch (space) {
      case "storedVoxel":
        stored = input;
        nearest = stored.map(value => Math.round(value) + 0);
        break;
      case "rasVoxel": {
        if (!mapping) throw new RangeError("RAS voxel orientation unavailable");
        const point: number[] = [];
        const delta = [0, 0, 0];
        nearest = [];
        mapping.forEach((entry, r) => {
          const { axis, reversed } = entry;
          point[axis] = orient(input[r], entry);
          // Round in the stored direction before adding the integer offset.
          // Otherwise reflection can turn an adjacent value into a half tie.
          nearest[axis] = reversed ? size[axis] - 1 + Math.round(-input[r]) : Math.round(input[r]) + 0;
          if (reversed) delta[axis] = orient(point[axis], entry) - input[r];
        });
        if (delta.some(Boolean)) residual = delta;
        stored = triplet(point);
        break;
      }
      case "worldMM":
        if (!world?.valid) throw new RangeError("World coordinates unavailable");
        // Subtract the origin first to avoid cancellation at sampling boundaries.
        stored = triplet(project(world.inverse, input.map((v, i) => v - world.matrix[i][3]), false));
        nearest = recoverHalfTies(stored, input, world.matrix, world.inverse, context, link?.projection).map(nearestTransformed);
        break;
      default:
        throw new RangeError("Expected storedVoxel, rasVoxel or worldMM");
    }

    let worldMM: Point | null = null;
    if (space === "worldMM") worldMM = input;
    else if (world?.valid) {
      const mm = project(world.matrix, stored);
      // A linked scan receives the continuous cursor. Restore the fraction
      // lost during reflection after projecting the stored coordinates.
      if (residual) {
        const shift = project(world.matrix, residual, false);
        worldMM = triplet(mm.map((value, i) => value + shift[i]));
      } else worldMM = triplet(mm);
      if (link) {
        // A comparison can use the original offset even when its rounded
        // world coordinate is indistinguishable from an exact half tie.
        const reference = stored.map(v => nearHalf(v) ? Math.floor(v) + .5 : v);
        const delta = stored.map((v, i) => v - reference[i] + (residual?.[i] ?? 0));
        const m = world.matrix;
        link.projection = { origin: [m[0][3], m[1][3], m[2][3]], basis: { rows: m, position: reference },
          grid: { affine: m, nearest: triplet(nearest), worldMM },
          correction: delta.some(Boolean) ? project(m, delta, false) : undefined };
      }
    }
    const inside = nearest.every((value, i) => value >= 0 && value < size[i]);
    return Object.freeze({
      storedVoxel: stored,
      rasVoxel: space === "rasVoxel" ? input :
        mapping ? triplet(mapping.map(entry => orient(stored[entry.axis], entry))) : null,
      worldMM,
      nearestStoredVoxel: inside ? triplet(nearest) : null
    });
  }

  return Object.freeze({
    dimensions: size,
    rasDimensions: mapping ? triplet(mapping.map(({ axis }) => size[axis])) : null,
    diagnostics: Object.freeze(diagnostics),
    locate
  });
}
