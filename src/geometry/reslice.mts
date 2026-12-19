// SPDX-License-Identifier: AGPL-3.0-or-later
import { validateAffine, type Matrix, type MatrixInput } from "./affine.mjs";
import { checkedRegistration, registeredPosition, mapRegisteredPoint, type Registration } from "./comparison.mjs";
import {
  nearHalf,
  recoverHalfTies,
  registrationContext,
  type Projection,
  type RegistrationContext
} from "./sampling.mjs";
import { identicalGrid, nativeFrame } from "./scalar-image.mjs";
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
  if (
    !Number.isSafeInteger(width) ||
    !Number.isSafeInteger(height) ||
    width <= 0 ||
    height <= 0 ||
    width * height > 2048 * 2048
  ) {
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
function projectVector(matrix: Matrix, [x, y, z]: Point): Point {
  function component(r: number) {
    const [a, b, c] = matrix[r];
    return a * x + b * y + c * z;
  }
  return [component(0), component(1), component(2)];
}

function unproject(matrix: Matrix, inverse: Matrix, point: Point) {
  // Subtract the origin before inversion, as in createVoxelGeometry.
  return projectVector(inverse, [point[0] - matrix[0][3], point[1] - matrix[1][3], point[2] - matrix[2][3]]);
}

type Basis = Pick<ReslicePlane, "origin" | "column" | "row"> & { depth?: Point };

function registeredSampler(image: ResliceVolume, basis: Basis, options: ResliceOptions) {
  const { read, sample } = storedSampler(image, options);
  const { registration, from = "a", interpolation } = options;
  const transform = validateAffine(image.transform?.affineMM);
  if (!transform.valid) throw new RangeError("Image world coordinates unavailable");
  const { inverse: inverseMM, matrix: affineMM } = transform;
  const { origin, column, row, depth = [0, 0, 0] } = basis;
  if (from !== "a" && from !== "b") throw new RangeError("Expected target side a or b");
  const mapping = checkedRegistration(registration);
  if (!mapping) throw new RangeError("Expected explicit target-to-image registration");
  function toStored(world: Point, projection?: Projection, context?: RegistrationContext) {
    const stored = unproject(affineMM, inverseMM, world);
    return interpolation === "nearest"
      ? recoverHalfTies(stored, world, affineMM, inverseMM, context, projection)
      : stored;
  }

  const rows = [0, 1, 2].map(i => [column[i], row[i], depth[i]]);
  // Match the probe's evaluation order, including adding the world origin last.
  const viaWorld = (x: number, y: number, z: number) => {
    if (interpolation === "linear") {
      const component = (i: number) => origin[i] + z * depth[i] + y * row[i] + x * column[i];
      const world = mapRegisteredPoint(mapping, from, [component(0), component(1), component(2)]);
      return typeof world === "string" ? NaN : sample(...toStored(world));
    }
    const component = (i: number) => x * column[i] + y * row[i] + z * depth[i] + origin[i];
    const link = { projection: { origin, basis: { rows, position: [x, y, z] } } };
    const world = registeredPosition(mapping, from, [component(0), component(1), component(2)], link);
    return typeof world === "string"
      ? NaN
      : sample(...toStored(world.xyz, link.projection, world[registrationContext]));
  };
  if (mapping !== "same-world" && "deformation" in mapping) {
    const field = from === "a" ? mapping.aToB : mapping.bToA;
    if (!field) throw new RangeError("Missing registration direction");
    return viaWorld;
  }

  // With no cross-axis terms, calculate the stored coordinate for each
  // axis in world order once per index. Keep at most 2048 entries per
  // axis even for very wide planes and sparse volume probes.
  const axes = [column, row, depth];
  if (
    interpolation === "nearest" &&
    mapping === "same-world" &&
    affineMM.every((r, i) => r.every((v, j) => i === j || j === 3 || v === 0)) &&
    axes.every((r, i) => r.every((v, j) => i === j || v === 0))
  ) {
    function coordinate(i: number) {
      const cache: number[] = [];
      const start = origin[i],
        step = axes[i][i];
      const offset = affineMM[i][3],
        scale = inverseMM[i][i];
      return (index: number) => {
        if (cache[index] !== undefined) return cache[index];
        const mm = index * step + start;
        let value = (mm - offset) * scale;
        if (nearHalf(value)) {
          const world: [number, number, number] = [...origin];
          world[i] = mm;
          const position = [0, 0, 0];
          position[i] = index;
          value = toStored(world, { origin, basis: { rows, position } })[i];
        }
        value = nearestTransformed(value);
        if (index < 2048) cache[index] = value;
        return value;
      };
    }
    const i = coordinate(0),
      j = coordinate(1),
      k = coordinate(2);
    return (x: number, y: number, z: number) => read(i(x), j(y), k(z));
  }

  // Compose affine steps once. At nearest-neighbour boundaries, rounding in
  // this composition can change the selected label. Recheck the actual world
  // point there, without snapping adjacent representable points to a tie.
  const world = mapRegisteredPoint(mapping, from, origin);
  if (typeof world === "string") throw new RangeError("Missing registration direction");
  const matrix = mapping === "same-world" ? null : from === "a" ? mapping.matrix : mapping.inverse;
  const step = (v: Point) => projectVector(inverseMM, matrix ? projectVector(matrix, v) : v);
  const start = unproject(affineMM, inverseMM, world);
  const dx = step(column),
    dy = step(row),
    dz = step(depth);
  return (x: number, y: number, z: number) => {
    const i = start[0] + z * dz[0] + y * dy[0] + x * dx[0];
    const j = start[1] + z * dz[1] + y * dy[1] + x * dx[1];
    const k = start[2] + z * dz[2] + y * dy[2] + x * dx[2];
    if (interpolation === "nearest" && (nearHalf(i) || nearHalf(j) || nearHalf(k))) {
      return viaWorld(x, y, z);
    }
    return sample(i, j, k);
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
  if (image.dimensions?.length !== 3 || !Array.from(image.dimensions).every(n => Number.isSafeInteger(n) && n > 0)) {
    throw new RangeError("Expected three positive image dimensions");
  }
  if (!Number.isSafeInteger(image.frames) || !Number.isSafeInteger(frame) || frame < 0 || frame >= image.frames) {
    throw new RangeError("Invalid zero-based reslice frame");
  }
  if (interpolation !== "nearest" && interpolation !== "linear") {
    throw new RangeError("Expected nearest or linear interpolation");
  }
  const [nx, ny, nz] = image.dimensions;

  const direct = nativeFrame(image, frame);
  function read(i: number, j: number, k: number) {
    if (!(i >= 0 && i < nx && j >= 0 && j < ny && k >= 0 && k < nz)) return NaN;
    if (direct) return direct(i + nx * (j + ny * k)) ?? NaN;
    return image.sample({ space: "storedVoxel", xyz: [i, j, k] }, frame) ?? NaN;
  }

  function nearest(x: number, y: number, z: number) {
    return read(nearestTransformed(x), nearestTransformed(y), nearestTransformed(z));
  }

  function linear(x: number, y: number, z: number) {
    if (!(x >= 0 && x <= nx - 1 && y >= 0 && y <= ny - 1 && z >= 0 && z <= nz - 1)) return NaN;
    const i = Math.floor(x),
      j = Math.floor(y),
      k = Math.floor(z);
    const dx = x - i,
      dy = y - j,
      dz = z - k;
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

  const sample =
    interpolation === "nearest"
      ? nearest
      : (x: number, y: number, z: number) => linear(centre(x), centre(y), centre(z));
  return { sample, read };
}

/** Sample an image at stored voxel centres on a different registered grid.
 * Missing support returns null. No full target plane or volume is allocated. */
export function createGridSampler(
  target: Pick<ResliceVolume, "dimensions" | "transform">,
  image: ResliceVolume,
  options: ResliceOptions
) {
  const grid = validateAffine(target.transform?.affineMM);
  if (!grid.valid) throw new RangeError("Target world coordinates unavailable");
  const [nx, ny, nz] = target.dimensions;
  if (target.dimensions.length !== 3 || ![nx, ny, nz].every(n => Number.isSafeInteger(n) && n > 0)) {
    throw new RangeError("Expected three positive target dimensions");
  }
  const m = grid.matrix;
  const axis = (i: number): Point => [m[0][i], m[1][i], m[2][i]];
  const sample = registeredSampler(
    image,
    {
      origin: axis(3),
      column: axis(0),
      row: axis(1),
      depth: axis(2)
    },
    options
  );
  // Common for native segmentations. Keep exact centres exact, avoid
  // computing another affine and nearest neighbours at every voxel.
  const aligned =
    options.registration === "same-world" &&
    identicalGrid(target.dimensions, m, image.dimensions, image.transform.affineMM!);
  function supported(p: Point) {
    return (
      p?.length === 3 &&
      Number.isInteger(p[0]) &&
      Number.isInteger(p[1]) &&
      Number.isInteger(p[2]) &&
      p[0] >= 0 &&
      p[0] < nx &&
      p[1] >= 0 &&
      p[1] < ny &&
      p[2] >= 0 &&
      p[2] < nz
    );
  }
  const frame = options.frame;
  return (point: Point): number | null => {
    if (!supported(point)) return null;
    const value = aligned
      ? image.sample({ space: "storedVoxel", xyz: point }, frame)
      : sample(point[0], point[1], point[2]);
    return Number.isFinite(value) ? value : null;
  };
}

/** Sample one bounded plane. No extrapolation, padding or value normalization. */
export function reslice(image: ResliceVolume, plane: ReslicePlane, options: ResliceOptions): ResliceResult {
  checkPlane(plane);
  const sample = registeredSampler(image, plane, options);
  const { width, height } = plane;
  const data = new Float64Array(width * height);
  const valid = new Uint8Array(data.length);
  for (let v = 0, index = 0; v < height; v++) {
    for (let u = 0; u < width; u++, index++) {
      const value = sample(u, v, 0);
      valid[index] = Number.isFinite(value) ? 1 : 0;
      data[index] = valid[index] ? value : NaN;
    }
  }
  return { width, height, data, valid };
}
