// SPDX-License-Identifier: AGPL-3.0-or-later
import { validateAffine, type Matrix, type MatrixInput } from "./affine.mjs";
import { checkedRegistration, type Registration } from "./comparison.mjs";
import { recoverHalfTies } from "./sampling.mjs";
import { nearestTransformed, type Point, type Position } from "./voxel-geometry.mjs";

/** File-format independent. The affine maps stored centres to world millimetres. */
export interface ResliceVolume {
  readonly dimensions: Point;
  readonly frames: number;
  readonly transform: { readonly affineMM: MatrixInput | null };
  sample(position: Position, frame: number): number | null;
}

/** Target-world millimetres. Origin is the centre of pixel (0, 0). */
export interface ReslicePlane {
  readonly origin: Point;
  /** Displacement to the next pixel across a row. */
  readonly column: Point;
  /** Displacement to the next row. */
  readonly row: Point;
  readonly width: number;
  readonly height: number;
}

export interface ResliceOptions {
  /** Maps the target plane's world to the sampled image's world. */
  readonly registration: Registration;
  /** Target side. Defaults to A (A-to-B). */
  readonly from?: "a" | "b";
  readonly frame: number;
  readonly interpolation: "nearest" | "linear";
}

export interface ResliceResult {
  readonly width: number;
  readonly height: number;
  /** Row-major values, NaN at unavailable pixels. */
  readonly data: Float64Array;
  /** One for finite samples, zero for missing support or nonfinite data. */
  readonly valid: Uint8Array;
}

function checkPlane({ origin, column, row, width, height }: ReslicePlane) {
  // Two output arrays use 9 bytes per pixel. Bound allocations to 36 MiB.
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) ||
      width <= 0 || height <= 0 || width * height > 2048 * 2048) {
    throw new RangeError("Expected positive integer dimensions and at most 4194304 pixels");
  }
  for (const point of [origin, column, row]) {
    if (!point || point.length !== 3 || !Array.from(point).every(Number.isFinite)) {
      throw new RangeError("Plane origin and steps must be finite triplets");
    }
  }
  const unit = (v: Point) => {
    const length = Math.hypot(...v);
    return v.map(x => x / length);
  };
  const [a, b, c] = unit(column);
  const [x, y, z] = unit(row);
  const area = Math.hypot(b * z - c * y, c * x - a * z, a * y - b * x);
  if (!(area > 1e-12)) throw new RangeError("Plane steps must be nonzero and independent");
}

// Apply translation to points only. Pixel steps transform as vectors.
function project(matrix: Matrix, point: Point, translate: boolean): Point {
  const [x, y, z] = point;
  function component(r: number) {
    const [a, b, c, t] = matrix[r];
    return a * x + b * y + c * z + (translate ? t : 0);
  }
  return [component(0), component(1), component(2)];
}

function unproject(matrix: Matrix, inverse: Matrix, point: Point) {
  // Subtract the origin before inversion, as in createVoxelGeometry.
  return project(inverse, [point[0] - matrix[0][3], point[1] - matrix[1][3], point[2] - matrix[2][3]], false);
}

type Basis = Pick<ReslicePlane, "origin" | "column" | "row"> & { depth?: Point };

// Transform the origin once and apply only the linear parts to steps. Adding a
// large world origin to each voxel separately can move half ties across cells.
function storedBasis(image: ResliceVolume, basis: Basis, { registration, from = "a", interpolation }: ResliceOptions) {
  const transform = validateAffine(image.transform?.affineMM);
  if (!transform.valid) throw new RangeError("Image world coordinates unavailable");
  const { inverse: inverseMM, matrix: affineMM } = transform;
  function toStored(world: Point) {
    const stored = unproject(affineMM, inverseMM, world);
    return interpolation === "nearest" ? recoverHalfTies(stored, world, affineMM) : stored;
  }
  let { origin, column, row, depth = [0,0,0] } = basis;
  if (from !== "a" && from !== "b") throw new RangeError("Expected target side a or b");
  const mapping = checkedRegistration(registration);
  if (!mapping) throw new RangeError("Expected explicit target-to-image registration");
  if (mapping !== "same-world") {
    if ("deformation" in mapping) {
      const field = from === "a" ? mapping.aToB : mapping.bToA;
      if (!field) throw new RangeError("Missing registration direction");
      // Nonlinear pullbacks must transform every target pixel independently.
      return { origin, column, row, depth, warp(point: Point) {
        const xyz = field.map(point);
        return xyz && toStored(xyz);
      } };
    }
    const matrix = from === "a" ? mapping.matrix : mapping.inverse;
    origin = from === "a" ? project(matrix, origin, true) : unproject(mapping.matrix, matrix, origin);
    column = project(matrix, column, false);
    row = project(matrix, row, false);
    depth = project(matrix, depth, false);
  }
  return {
    origin: toStored(origin),
    column: project(inverseMM, column, false),
    row: project(inverseMM, row, false),
    depth: project(inverseMM, depth, false)
  };
}

// Suppress roundoff at exact voxel centres. This also prevents a zero-weight
// NaN neighbour from invalidating a finite centre after affine composition.
function centre(value: number) {
  const nearest = Math.round(value);
  return Math.abs(value - nearest) <= 1e-10 ? nearest : value;
}

function storedSampler(image: ResliceVolume, options: ResliceOptions) {
  const { frame, interpolation } = options;
  if (image.dimensions?.length !== 3 ||
      !Array.from(image.dimensions).every(n => Number.isSafeInteger(n) && n > 0)) {
    throw new RangeError("Expected three positive image dimensions");
  }
  if (!Number.isSafeInteger(image.frames) || !Number.isSafeInteger(frame) || frame < 0 || frame >= image.frames) {
    throw new RangeError("Invalid zero-based reslice frame");
  }
  if (interpolation !== "nearest" && interpolation !== "linear") {
    throw new RangeError("Expected nearest or linear interpolation");
  }
  const [nx, ny, nz] = image.dimensions;

  function read(i: number, j: number, k: number) {
    if (!(i >= 0 && i < nx && j >= 0 && j < ny && k >= 0 && k < nz)) return NaN;
    return image.sample({ space: "storedVoxel", xyz: [i, j, k] }, frame) ?? NaN;
  }

  function nearest(x: number, y: number, z: number) {
    return read(nearestTransformed(x), nearestTransformed(y), nearestTransformed(z));
  }

  function linear(x: number, y: number, z: number) {
    if (!(x >= 0 && x <= nx - 1 && y >= 0 && y <= ny - 1 && z >= 0 && z <= nz - 1)) return NaN;
    const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z);
    const dx = x - i, dy = y - j, dz = z - k;
    function line(j: number, k: number) {
      const first = read(i, j, k);
      return dx === 0 ? first : first * (1 - dx) + read(i + 1, j, k) * dx;
    }
    function slice(k: number) {
      const first = line(j, k);
      return dy === 0 ? first : first * (1 - dy) + line(j + 1, k) * dy;
    }
    const first = slice(k);
    return dz === 0 ? first : first * (1 - dz) + slice(k + 1) * dz;
  }

  return interpolation === "nearest" ? nearest :
    (x: number, y: number, z: number) => linear(centre(x), centre(y), centre(z));
}

/** Sample an image at stored voxel centres on a different registered grid.
 * Missing support returns null. No full target plane or volume is allocated. */
export function createGridSampler(target: Pick<ResliceVolume, "dimensions" | "transform">,
  image: ResliceVolume, options: ResliceOptions) {
  const sample = storedSampler(image, options);
  const grid = validateAffine(target.transform?.affineMM);
  if (!grid.valid) throw new RangeError("Target world coordinates unavailable");
  const [nx, ny, nz] = target.dimensions;
  if (target.dimensions.length !== 3 || ![nx, ny, nz].every(n => Number.isSafeInteger(n) && n > 0)) {
    throw new RangeError("Expected three positive target dimensions");
  }
  const m = grid.matrix;
  const axis = (i: number): Point => [m[0][i], m[1][i], m[2][i]];
  const { origin, column, row, depth, warp } = storedBasis(image, {
    origin: axis(3), column: axis(0), row: axis(1), depth: axis(2)
  }, options);
  // Common for native segmentations. Keep exact centres exact, avoid
  // computing another affine and nearest neighbours at every voxel.
  const aligned = options.registration === "same-world" &&
    target.dimensions.every((v, i) => v === image.dimensions[i]) &&
    m.slice(0, 3).every((axis, r) => axis.every((v, c) => v === image.transform.affineMM![r][c]));
  function supported(p: Point) {
    return p?.length === 3 && Number.isInteger(p[0]) && Number.isInteger(p[1]) && Number.isInteger(p[2]) &&
      p[0] >= 0 && p[0] < nx && p[1] >= 0 && p[1] < ny && p[2] >= 0 && p[2] < nz;
  }
  const frame = options.frame;
  if (aligned) return (point: Point): number | null => {
    if (!supported(point)) return null;
    const value = image.sample({ space: "storedVoxel", xyz: point }, frame);
    return Number.isFinite(value) ? value : null;
  };
  return (point: Point): number | null => {
    if (!supported(point)) return null;
    const x = point[0], y = point[1], z = point[2];
    const i = origin[0] + z * depth[0] + y * row[0] + x * column[0];
    const j = origin[1] + z * depth[1] + y * row[1] + x * column[1];
    const k = origin[2] + z * depth[2] + y * row[2] + x * column[2];
    const stored = warp?.([i, j, k]);
    const value = warp ? (stored ? sample(...stored) : null) : sample(i, j, k);
    return Number.isFinite(value) ? value : null;
  };
}

/** Sample one bounded plane. No extrapolation, padding or value normalization. */
export function reslice(image: ResliceVolume, plane: ReslicePlane, options: ResliceOptions): ResliceResult {
  checkPlane(plane);
  const sample = storedSampler(image, options);
  const { origin, column, row, warp } = storedBasis(image, plane, options);
  const { width, height } = plane;
  const data = new Float64Array(width * height);
  const valid = new Uint8Array(data.length);
  for (let v = 0, index = 0; v < height; v++) {
    const x0 = origin[0] + v * row[0];
    const y0 = origin[1] + v * row[1];
    const z0 = origin[2] + v * row[2];
    for (let u = 0; u < width; u++, index++) {
      let x = x0 + u * column[0], y = y0 + u * column[1], z = z0 + u * column[2];
      if (warp) {
        const point = warp([x, y, z]);
        if (!point) {
          data[index] = NaN;
          continue;
        }
        [x, y, z] = point;
      }
      const value = sample(x, y, z);
      valid[index] = Number.isFinite(value) ? 1 : 0;
      data[index] = valid[index] ? value : NaN;
    }
  }
  return { width, height, data, valid };
}
