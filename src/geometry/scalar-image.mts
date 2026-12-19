// SPDX-License-Identifier: AGPL-3.0-or-later
import { validateAffine, type Matrix, type MatrixInput } from "./affine.mjs";
import type { NiftiTransform } from "./nifti-affine.mjs";
import { createVoxelGeometry, type Point, type Position, type VoxelGeometry } from "./voxel-geometry.mjs";

/** A single transform supplied in scanner or reference RAS millimetres. */
export interface ImageAffine {
  readonly selected: "affine";
  readonly units: "mm";
  readonly affine: Matrix;
  readonly affineMM: Matrix;
  readonly inverseMM: Matrix;
  readonly diagnostics: readonly string[];
}

/** Decoded scalar samples, their spatial grid and optional regular time axis. */
export interface ScalarImage extends VoxelGeometry {
  readonly transform: NiftiTransform | ImageAffine;
  readonly frames: number;
  readonly timing: { readonly stepSeconds: number; readonly offsetSeconds: number } | null;
  /** Optional display defaults. Samples and measurements stay quantitative. */
  readonly presentation?: {
    /** Linear low and high bounds. Equal bounds mean a strict greater-than threshold. */
    readonly window: readonly [number, number];
    readonly inverted: boolean;
    /** Only true for confirmed padding. A missing page must remain unavailable. */
    isPadding?(position: Position, frame: number): boolean;
  };
  /** Zero-based frame. Returns null for unavailable samples. */
  sample(position: Position, frame?: number): number | null;
}

// Recognize only our unmodified sampler and grid. A host can wrap sample()
// to mask or transform values, and images can come from a separate package.
// Those cases must always go through the host's public sampler.
type Grid = Pick<ScalarImage, "dimensions" | "frames">;
type Sampler = (position: Position, frame: number) => number | null;
const readers = new WeakMap<Sampler, Grid & { read(index: number): number | null }>();

/** @internal Both transforms must already be validated in the same world space. */
export function identicalGrid(target: Point, affine: Matrix, dimensions: Point, other: MatrixInput) {
  return (
    target.every((v, i) => v === dimensions[i]) &&
    affine.slice(0, 3).every((axis, r) => axis.every((v, c) => v === other[r][c]))
  );
}

/** @internal Use only after checking the frame and the bounds of the traversal. */
export function nativeFrame(image: Grid & { sample: Sampler }, frame: number) {
  // A long-lived sampler must see masks a host replaces after it mounts.
  // Cache only a fixed data property, never a replaceable method or getter.
  const property = Object.getOwnPropertyDescriptor(image, "sample");
  if (!property || property.configurable || property.writable || !("value" in property)) return;
  const source = readers.get(property.value);
  if (!source || source.dimensions !== image.dimensions || source.frames !== image.frames) return;
  const [nx, ny, nz] = source.dimensions;
  const start = nx * ny * nz * frame;
  const { read } = source;
  return (index: number) => read(start + index);
}

/** Adapt a host decoder. Stored index i varies fastest, followed by j,
 * k and frame. The caller owns the sample source and its lifetime. */
export function createScalarImage({
  dimensions,
  affineMM,
  frames = 1,
  read
}: {
  dimensions: Point;
  affineMM: MatrixInput;
  frames?: number;
  read(index: number): number | null;
}) {
  const checked = validateAffine(affineMM);
  if (!checked.valid) throw new RangeError("Invalid image affine: " + checked.reason);
  const transform: ImageAffine = Object.freeze({
    selected: "affine",
    units: "mm",
    affine: checked.matrix,
    affineMM: checked.matrix,
    inverseMM: checked.inverse,
    diagnostics: Object.freeze([])
  });
  return sampledImage(dimensions, transform, frames, null, read);
}

export function sampledImage<T extends ScalarImage["transform"]>(
  dimensions: Point,
  transform: T,
  frames: number,
  timing: ScalarImage["timing"],
  read: (index: number) => number | null
): ScalarImage & { readonly transform: T } {
  const geometry = createVoxelGeometry(dimensions, transform);
  const [nx, ny, nz] = geometry.dimensions;
  if (!Number.isSafeInteger(frames) || frames < 1 || !Number.isSafeInteger(nx * ny * nz * frames)) {
    throw new RangeError("Invalid frame count or image dimensions");
  }
  if (typeof read !== "function") throw new TypeError("Expected a scalar reader");

  function sample(position: Position, frame = 0): number | null {
    if (!Number.isInteger(frame) || frame < 0 || frame >= frames) {
      throw new RangeError("Frame index outside the loaded volume");
    }
    // Avoid constructing a coordinate snapshot for each integer reslicing tap.
    const point = position.xyz;
    const integer =
      position.space === "storedVoxel" &&
      point?.length === 3 &&
      Number.isInteger(point[0]) &&
      Number.isInteger(point[1]) &&
      Number.isInteger(point[2]);
    const voxel = integer ? point : geometry.locate(position).nearestStoredVoxel;
    if (!voxel) return null;
    // Native texture uploads mix mutable loop counters with frozen
    // selection coordinates. Avoid invoking the array iterator per voxel.
    const i = voxel[0],
      j = voxel[1],
      k = voxel[2];
    if (i < 0 || i >= nx || j < 0 || j >= ny || k < 0 || k >= nz) return null;
    return read(i + nx * (j + ny * (k + nz * frame)));
  }

  readers.set(sample, { dimensions: geometry.dimensions, frames, read });
  return Object.freeze({ ...geometry, transform, frames, timing, sample });
}
