// SPDX-License-Identifier: AGPL-3.0-or-later
import { validateAffine, type Matrix, type MatrixInput } from "./affine.mjs";
import type { Registration } from "./comparison.mjs";
import type { Point, Position } from "./voxel-geometry.mjs";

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
  /** A is the target plane's world, B is the sampled image's world. */
  readonly registration: Registration;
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

function storedPlane(image: ResliceVolume, plane: ReslicePlane, registration: Registration) {
  const transform = validateAffine(image.transform?.affineMM);
  if (!transform.valid) throw new RangeError("Image world coordinates unavailable");
  const { inverse: inverseMM, matrix: affineMM } = transform;
  let { origin, column, row } = plane;
  if (registration !== "same-world") {
    const checked = validateAffine(registration?.aToB);
    if (!checked.valid) throw new RangeError("Expected explicit target-to-image registration");
    origin = project(checked.matrix, origin, true);
    column = project(checked.matrix, column, false);
    row = project(checked.matrix, row, false);
  }
  // Subtract the image origin before inversion, as in createVoxelGeometry.
  const delta: Point = [origin[0] - affineMM[0][3], origin[1] - affineMM[1][3], origin[2] - affineMM[2][3]];
  return {
    origin: project(inverseMM, delta, false),
    column: project(inverseMM, column, false),
    row: project(inverseMM, row, false)
  };
}

// Suppress roundoff at exact voxel centres. This also prevents a zero-weight
// NaN neighbour from invalidating a finite centre after affine composition.
function centre(value: number) {
  const nearest = Math.round(value);
  return Math.abs(value - nearest) <= 1e-10 ? nearest : value;
}

/** Sample one bounded plane. No extrapolation, padding or value normalization. */
export function reslice(image: ResliceVolume, plane: ReslicePlane, options: ResliceOptions): ResliceResult {
  checkPlane(plane);
  const { frame, interpolation, registration } = options;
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
  const { origin, column, row } = storedPlane(image, plane, registration);
  const [nx, ny, nz] = image.dimensions;
  const { width, height } = plane;
  const data = new Float64Array(width * height);
  const valid = new Uint8Array(data.length);

  function read(i: number, j: number, k: number) {
    if (!(i >= 0 && i < nx && j >= 0 && j < ny && k >= 0 && k < nz)) return NaN;
    return image.sample({ space: "storedVoxel", xyz: [i, j, k] }, frame) ?? NaN;
  }

  function nearest(x: number, y: number, z: number) {
    if (!(x >= -0.5 && x < nx - 0.5 && y >= -0.5 && y < ny - 0.5 && z >= -0.5 && z < nz - 0.5)) {
      return NaN;
    }
    return read(Math.round(x), Math.round(y), Math.round(z));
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

  for (let v = 0, index = 0; v < height; v++) {
    const x0 = origin[0] + v * row[0];
    const y0 = origin[1] + v * row[1];
    const z0 = origin[2] + v * row[2];
    for (let u = 0; u < width; u++, index++) {
      const x = x0 + u * column[0], y = y0 + u * column[1], z = z0 + u * column[2];
      const value = interpolation === "nearest"
        ? nearest(x, y, z)
        : linear(centre(x), centre(y), centre(z));
      valid[index] = Number.isFinite(value) ? 1 : 0;
      data[index] = valid[index] ? value : NaN;
    }
  }
  return { width, height, data, valid };
}
