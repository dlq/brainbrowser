// SPDX-License-Identifier: AGPL-3.0-or-later
import { validateAffine, type Matrix, type MatrixInput } from "./affine.mjs";
import { sourceRef, type SourceRef } from "./viewer-state.mjs";
import type { Point } from "./voxel-geometry.mjs";

export interface DisplacementFieldInput {
  readonly dimensions: Point;
  /** Grid node indices to input world millimetres. */
  readonly affineMM: MatrixInput;
  /** Interleaved world dx, dy, dz in millimetres. The i index varies fastest. */
  readonly vectorsMM: Float32Array | Float64Array;
  /** Optional per-node mask, 1 for valid and 0 for missing. */
  readonly valid?: Uint8Array;
}

export interface DisplacementField {
  readonly dimensions: Point;
  readonly affineMM: Matrix;
  /** Input world point plus its interpolated displacement, or null if unsupported. */
  map(worldMM: Point): Point | null;
}

export type DeformationRegistration = {
  /** Opaque identity of the complete directed mapping supplied by the host. */
  readonly deformation: SourceRef;
} & (
  | { readonly aToB: DisplacementField; readonly bToA?: DisplacementField }
  | { readonly aToB?: DisplacementField; readonly bToA: DisplacementField }
);

const fields = new WeakMap<DisplacementField, (point: Point) => Point | null>();

// Nearest sampling needs the vector before addition to the world point.
export function displacement(field: DisplacementField, point: Point) {
  return fields.get(field)?.(point) ?? null;
}

export function displacedPoint(point: Point, offset: Point | null): Point | null {
  if (!offset) return null;
  const result: Point = [point[0] + offset[0], point[1] + offset[1], point[2] + offset[2]];
  return result.every(Number.isFinite) ? result : null;
}

/** Take one immutable snapshot. No nearest-node fallback or field extrapolation. */
export function createDisplacementField(input: DisplacementFieldInput): DisplacementField {
  const { dimensions, affineMM, vectorsMM, valid } = input;
  if (!dimensions || dimensions.length !== 3 || !Array.from(dimensions).every(n => Number.isSafeInteger(n) && n > 0)) {
    throw new RangeError("Expected three positive displacement grid dimensions");
  }
  const [nx, ny, nz] = dimensions;
  const count = nx * ny * nz;
  if (
    !Number.isSafeInteger(3 * count) ||
    !(vectorsMM instanceof Float32Array || vectorsMM instanceof Float64Array) ||
    vectorsMM.length !== 3 * count
  ) {
    throw new RangeError("Expected three floating-point displacements per grid node");
  }
  if (valid !== undefined && (!(valid instanceof Uint8Array) || valid.length !== count)) {
    throw new RangeError("Expected a validity byte per grid node");
  }
  const transform = validateAffine(affineMM);
  if (!transform.valid) throw new RangeError("Expected invertible displacement grid affine in mm");
  const { matrix, inverse } = transform;
  const vectors = vectorsMM instanceof Float32Array ? new Float32Array(vectorsMM) : new Float64Array(vectorsMM);
  const mask = valid && new Uint8Array(valid);
  if (mask?.some(v => v > 1)) throw new RangeError("Expected binary displacement mask");
  for (let i = 0; i < vectors.length; i++) {
    if (!Number.isFinite(vectors[i])) throw new RangeError("Expected finite displacement vectors");
  }

  function interpolate(point: Point): Point | null {
    if (!point || point.length !== 3) return null;
    const [x, y, z] = point;
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return null;
    const rx = x - matrix[0][3],
      ry = y - matrix[1][3],
      rz = z - matrix[2][3];
    function index(r: number) {
      const row = inverse[r];
      const value = row[0] * rx + row[1] * ry + row[2] * rz;
      // Suppress inversion roundoff at exact nodes, including masked neighbours.
      const nearest = Math.round(value);
      return Math.abs(value - nearest) <= 1e-10 ? nearest : value;
    }
    const u = index(0),
      v = index(1),
      w = index(2);
    if (!(u >= 0 && u <= nx - 1 && v >= 0 && v <= ny - 1 && w >= 0 && w <= nz - 1)) return null;
    const i = Math.floor(u),
      j = Math.floor(v),
      k = Math.floor(w);
    const fx = u - i,
      fy = v - j,
      fz = w - k;
    let dx = 0,
      dy = 0,
      dz = 0;
    for (let c = 0; c <= (fz > 0 ? 1 : 0); c++) {
      for (let b = 0; b <= (fy > 0 ? 1 : 0); b++) {
        const weight = (c ? fz : 1 - fz) * (b ? fy : 1 - fy);
        for (let a = 0; a <= (fx > 0 ? 1 : 0); a++) {
          const node = i + a + nx * (j + b + ny * (k + c));
          if (mask && !mask[node]) return null;
          const factor = weight * (a ? fx : 1 - fx);
          dx += factor * vectors[3 * node];
          dy += factor * vectors[3 * node + 1];
          dz += factor * vectors[3 * node + 2];
        }
      }
    }
    return [dx, dy, dz];
  }

  const field = Object.freeze({
    dimensions: Object.freeze([nx, ny, nz] as const),
    affineMM: matrix,
    map: (point: Point) => displacedPoint(point, interpolate(point))
  });
  fields.set(field, interpolate);
  return field;
}

/** Only accept validated snapshots. Deserialized records cannot supply executable mappings. */
export function checkedDeformation(input: DeformationRegistration): DeformationRegistration | null {
  const { aToB, bToA } = input;
  if ((aToB !== undefined && !fields.has(aToB)) || (bToA !== undefined && !fields.has(bToA))) return null;
  try {
    const deformation = sourceRef(input.deformation);
    if (aToB) return Object.freeze({ deformation, aToB, bToA });
    return bToA ? Object.freeze({ deformation, bToA }) : null;
  } catch (error) {
    if (error instanceof TypeError) return null;
    throw error;
  }
}
