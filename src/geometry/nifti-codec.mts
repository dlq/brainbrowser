// SPDX-License-Identifier: AGPL-3.0-or-later
import { createSampledNiftiGeometry, type NiftiGeometry, type NiftiVolume } from "./nifti-volume.mjs";
import type { Point } from "./voxel-geometry.mjs";

export interface NiftiHeader {
  readonly version: 1 | 2;
  readonly littleEndian: boolean;
  readonly datatype: number;
  readonly bytesPerVoxel: number;
  /** Effective scaling. A disabled slope is represented by identity scaling. */
  readonly slope: number;
  readonly intercept: number;
  readonly nifti: NiftiVolume["header"]["nifti"];
  readonly info: {
    readonly dimensions: Point;
    readonly frames: number;
    readonly offset: number;
    readonly frameBytes: number;
    readonly totalBytes: number;
  };
}

interface Scalar {
  bytes: number;
  read(view: DataView, byte: number, little: boolean): number;
}

const scalars = new Map<number, Scalar>([
  [2, { bytes: 1, read: (v, i) => v.getUint8(i) }],
  [4, { bytes: 2, read: (v, i, le) => v.getInt16(i, le) }],
  [8, { bytes: 4, read: (v, i, le) => v.getInt32(i, le) }],
  [16, { bytes: 4, read: (v, i, le) => v.getFloat32(i, le) }],
  [64, { bytes: 8, read: (v, i, le) => v.getFloat64(i, le) }],
  [256, { bytes: 1, read: (v, i) => v.getInt8(i) }],
  [512, { bytes: 2, read: (v, i, le) => v.getUint16(i, le) }],
  [768, { bytes: 4, read: (v, i, le) => v.getUint32(i, le) }]
]);

function dataView(bytes: Uint8Array): DataView {
  if (!(bytes instanceof Uint8Array)) throw new TypeError("Expected a NIfTI byte array");
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

/** Size of the fixed header including the four extension indicator bytes. */
export function niftiHeaderSize(first: Uint8Array): 352 | 544 {
  const view = dataView(first);
  if (first.length < 4) throw new RangeError("Truncated NIfTI prefix");
  for (const little of [true, false]) {
    const length = view.getInt32(0, little);
    if (length === 348) return 352;
    if (length === 540) return 544;
  }
  throw new RangeError("Expected an uncompressed NIfTI-1 or NIfTI-2 header");
}

function positiveInt64(value: bigint) {
  if (value <= 0n || value > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new RangeError("Invalid or unsafe NIfTI-2 dimension or offset");
  }
  return Number(value);
}

function matrix(rows: number[][]) {
  return Object.freeze([...rows, [0, 0, 0, 1]].map(row => Object.freeze(row)));
}

// The qform rotates scaled column vectors. Handedness applies only to the
// third stored axis. Leave invalid forms unavailable for affine selection.
function quaternion([b, c, d]: Point, [x, y, z]: Point, [dx, dy, dz]: Point, qfac: number, doublePrecision: boolean) {
  if (![dx, dy, dz].every(n => Number.isFinite(n) && n > 0) || ![-1, 0, 1].includes(qfac)) {
    return undefined;
  }
  const norm2 = b * b + c * c + d * d;
  if (!Number.isFinite(norm2) || norm2 > 1 + 1e-6) return undefined;
  // A nearly exact half-turn may round to unit norm. Retain the extra
  // precision of a NIfTI-2 quaternion when computing its scalar component.
  let a = 0;
  if (1 - norm2 < (doublePrecision ? 4 * Number.EPSILON : 1e-7)) {
    const norm = Math.sqrt(norm2);
    b /= norm;
    c /= norm;
    d /= norm;
  } else {
    a = Math.sqrt(1 - norm2);
  }
  if (qfac < 0) dz = -dz;
  return matrix([
    [(1 - 2 * (c * c + d * d)) * dx, 2 * (b * c - a * d) * dy, 2 * (b * d + a * c) * dz, x],
    [2 * (b * c + a * d) * dx, (1 - 2 * (b * b + d * d)) * dy, 2 * (c * d - a * b) * dz, y],
    [2 * (b * d - a * c) * dx, 2 * (c * d + a * b) * dy, (1 - 2 * (b * b + c * c)) * dz, z]
  ]);
}

/** Parse a fixed header against the exact size of its uncompressed .nii.
 * Extension bodies are opaque. No allocation depends on a file dimension. */
export function parseNiftiHeader(bytes: Uint8Array, size: number): NiftiHeader {
  const header = parseNiftiPrefix(bytes, size);
  if (header.info.totalBytes !== size) throw new RangeError("Unexpected trailing bytes in NIfTI file");
  return header;
}

/** @internal Decode a streaming header against a hard limit. The caller
 * must still check the exact byte count when the stream ends. */
export function parseNiftiPrefix(bytes: Uint8Array, size: number): NiftiHeader {
  const prefix = niftiHeaderSize(bytes);
  if (bytes.length < prefix || !Number.isSafeInteger(size) || size < bytes.length) {
    throw new RangeError("Invalid NIfTI size or truncated header");
  }
  const v2 = prefix === 544;
  const view = dataView(bytes);
  const littleEndian = view.getInt32(0, true) === prefix - 4;
  const magic = v2 ? [110, 43, 50, 0, 13, 10, 26, 10] : [110, 43, 49, 0];
  if (magic.some((b, i) => bytes[(v2 ? 4 : 344) + i] !== b)) {
    throw new RangeError("Expected single-file NIfTI magic");
  }

  const short = (offset: number) => view.getInt16(offset, littleEndian);
  const long = (offset: number) => positiveInt64(view.getBigInt64(offset, littleEndian));
  const real = (offset: number) => (v2 ? view.getFloat64(offset, littleEndian) : view.getFloat32(offset, littleEndian));
  const dim = (axis: number) => (v2 ? long(16 + axis * 8) : short(40 + axis * 2));
  const datatype = short(v2 ? 12 : 70);
  const scalar = scalars.get(datatype);
  if (!scalar || short(v2 ? 14 : 72) !== scalar.bytes * 8) {
    throw new RangeError("Unsupported NIfTI scalar datatype or inconsistent bitpix");
  }
  const rank = dim(0);
  const dimensions: Point = Object.freeze([dim(1), dim(2), dim(3)]);
  const frames = rank === 4 ? dim(4) : 1;
  if ((rank !== 3 && rank !== 4) || dimensions.some(n => n < 1) || frames < 1) {
    throw new RangeError("Expected positive 3D or 4D NIfTI dimensions");
  }
  const offset = v2 ? long(168) : real(108);
  const minimum = bytes[prefix - 4] ? prefix + 16 : prefix;
  if (!Number.isSafeInteger(offset) || offset < minimum || offset % 16 !== 0) {
    throw new RangeError("Invalid or misaligned NIfTI voxel offset");
  }
  const frameBytes = dimensions[0] * dimensions[1] * dimensions[2] * scalar.bytes;
  const totalBytes = offset + frameBytes * frames;
  if (!Number.isSafeInteger(totalBytes) || totalBytes > size) {
    throw new RangeError("Unsafe NIfTI size, truncated data or decoded byte limit exceeded");
  }
  const slope = real(v2 ? 176 : 112);
  const intercept = slope === 0 ? 0 : real(v2 ? 184 : 116);
  if (!Number.isFinite(slope) || !Number.isFinite(intercept)) {
    throw new RangeError("Invalid NIfTI intensity scaling");
  }

  const stride = v2 ? 8 : 4;
  const triple = (at: number): Point => [real(at), real(at + stride), real(at + 2 * stride)];
  const xyztUnits = v2 ? view.getInt32(500, littleEndian) : bytes[123];
  const sCode = v2 ? view.getInt32(348, littleEndian) : short(254);
  const qCode = v2 ? view.getInt32(344, littleEndian) : short(252);
  const sMatrix =
    sCode > 0
      ? matrix([0, 1, 2].map(r => [0, 1, 2, 3].map(c => real((v2 ? 400 : 280) + (4 * r + c) * stride))))
      : undefined;
  const qfac = real(v2 ? 104 : 76);
  const qMatrix =
    qCode > 0 ? quaternion(triple(v2 ? 352 : 256), triple(v2 ? 376 : 268), triple(v2 ? 112 : 80), qfac, v2) : undefined;
  const nifti = Object.freeze({
    dimensions,
    xyztUnits,
    frameStep: rank === 4 ? real(v2 ? 136 : 92) : undefined,
    timeOffset: rank === 4 ? real(v2 ? 216 : 136) : undefined,
    sform: Object.freeze({ code: sCode, matrix: sMatrix }),
    qform: Object.freeze({ code: qCode, qfac, matrix: qMatrix })
  });
  return Object.freeze({
    version: v2 ? 2 : 1,
    littleEndian,
    datatype,
    bytesPerVoxel: scalar.bytes,
    slope: slope === 0 ? 1 : slope,
    intercept,
    nifti,
    info: Object.freeze({ dimensions, frames, offset, frameBytes, totalBytes })
  });
}

/** Borrow one or more whole scalar samples. Index zero is the first scalar
 * of this view, regardless of its position in the file or backing buffer. */
export function createNiftiSampler(header: NiftiHeader, bytes: Uint8Array): (index: number) => number {
  const view = dataView(bytes);
  const { datatype, bytesPerVoxel, littleEndian, slope, intercept } = header;
  const scalar = scalars.get(datatype);
  if (
    !scalar ||
    scalar.bytes !== bytesPerVoxel ||
    !bytes.length ||
    bytes.length % bytesPerVoxel ||
    bytes.length > header.info.totalBytes - header.info.offset
  ) {
    throw new RangeError("Expected a complete, voxel-aligned NIfTI data range");
  }
  const count = bytes.length / bytesPerVoxel;
  const identity = slope === 1 && intercept === 0;
  return index => {
    if (!Number.isSafeInteger(index) || index < 0 || index >= count) {
      throw new RangeError("NIfTI sample outside this range");
    }
    const raw = scalar.read(view, index * bytesPerVoxel, littleEndian);
    return identity ? raw : raw * slope + intercept;
  };
}

/** Read a complete uncompressed .nii in place. Keep its bytes immutable. */
export function decodeNifti(bytes: Uint8Array, preference: "auto" | "sform" | "qform" = "auto"): NiftiGeometry {
  const header = parseNiftiHeader(bytes, bytes.byteLength);
  const read = createNiftiSampler(header, bytes.subarray(header.info.offset));
  return createSampledNiftiGeometry(header.nifti, header.info.frames, read, preference);
}
