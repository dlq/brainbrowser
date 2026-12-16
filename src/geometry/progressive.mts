// SPDX-License-Identifier: AGPL-3.0-or-later
import { selectNiftiAffine } from "./nifti-affine.mjs";
import { createNiftiGeometry, type NiftiGeometry } from "./nifti-volume.mjs";
import type { Point } from "./voxel-geometry.mjs";

/** Structural subset of AbortSignal so this package remains DOM-independent. */
export interface CancellationSignal {
  readonly aborted: boolean;
  readonly reason?: unknown;
  addEventListener(type: "abort", listener: () => void): void;
  removeEventListener(type: "abort", listener: () => void): void;
}

/** One immutable host snapshot. Each read must return exactly length bytes. */
export interface RangeReader<S extends CancellationSignal = CancellationSignal> {
  readonly size: number;
  read(offset: number, length: number, signal: S): Promise<Uint8Array>;
}

export interface ProgressiveHeader {
  readonly dimensions: Point;
  readonly frames: number;
  readonly offset: number;
  readonly frameBytes: number;
  readonly totalBytes: number;
}

export interface ProgressiveOptions<S extends CancellationSignal = CancellationSignal> {
  readonly signal: S;
  /** Binary working set including the largest outstanding range. */
  readonly maxBytes: number;
  /** Header plus first frame. Zero disables the preview. */
  readonly maxPreviewBytes: number;
  readonly chunkBytes: number;
  onHeader?(info: ProgressiveHeader): void | Promise<void>;
  onPreview?(image: NiftiGeometry): void | Promise<void>;
}

const headerBytes = 352;
const littleEndian = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1;

function abortReason(signal: CancellationSignal) {
  return signal.reason ?? Object.assign(new Error("NIfTI load cancelled"), { name: "AbortError" });
}

// Reject promptly even when a provider ignores cancellation. Remove listeners
// after every step so long reads do not accumulate suspended promises.
async function step<T>(signal: CancellationSignal, task: () => T | Promise<T>): Promise<T> {
  if (signal.aborted) throw abortReason(signal);
  let cancel: () => void;
  const aborted = new Promise<never>((_, reject) => {
    cancel = () => reject(abortReason(signal));
    signal.addEventListener("abort", cancel);
  });
  try {
    const result = await Promise.race([aborted, Promise.resolve().then(() => {
      if (signal.aborted) throw abortReason(signal);
      return task();
    })]);
    if (signal.aborted) throw abortReason(signal);
    return result;
  } finally {
    signal.removeEventListener("abort", cancel!);
  }
}

// This decoder deliberately supports one lossless subset. Reject unsupported
// encodings before allocating any voxels or presenting provisional values.
function parseHeader(bytes: Uint8Array, size: number) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, headerBytes);
  const short = (offset: number) => view.getInt16(offset, true);
  const float = (offset: number) => view.getFloat32(offset, true);
  if (view.getInt32(0, true) !== 348 || view.getUint32(344, true) !== 0x00312b6e) {
    throw new RangeError("Expected an uncompressed little-endian single-file NIfTI-1 image");
  }
  if (float(108) !== headerBytes || bytes[348] !== 0) {
    throw new RangeError("Unsupported NIfTI offset or extensions");
  }
  if (short(70) !== 4 || short(72) !== 16) {
    throw new RangeError("Only scalar signed int16 is supported");
  }
  if (float(112) !== 0 && (float(112) !== 1 || float(116) !== 0)) {
    throw new RangeError("Unsupported NIfTI intensity scaling");
  }
  const rank = short(40);
  const dimensions: Point = Object.freeze([short(42), short(44), short(46)]);
  const frames = rank === 3 ? 1 : short(48);
  if ((rank !== 3 && rank !== 4) || frames < 1 || dimensions.some(n => n <= 0)) {
    throw new RangeError("Invalid spatial or temporal dimensions");
  }
  const frameBytes = 2 * dimensions[0] * dimensions[1] * dimensions[2];
  const totalBytes = headerBytes + frameBytes * frames;
  if (!Number.isSafeInteger(totalBytes) || totalBytes !== size) {
    throw new RangeError("Unsafe size, truncated image or unexpected trailing bytes");
  }
  if (short(252) !== 0) throw new RangeError("Progressive loading requires an sform-only image");
  const matrix = [0, 1, 2].map(r => [0, 1, 2, 3].map(c => float(280 + 16 * r + 4 * c)));
  const nifti = {
    dimensions, xyztUnits: bytes[123],
    sform: { code: short(254), matrix }, qform: { code: 0, qfac: float(76) }
  };
  if (!selectNiftiAffine(nifti).affineMM) {
    throw new RangeError("Expected a valid sform with known spatial units");
  }
  const info = Object.freeze({ dimensions, frames, offset: headerBytes, frameBytes, totalBytes });
  return { nifti, info };
}

/** Read successive non-overlapping ranges into one final storage allocation. */
export async function loadProgressiveNifti<S extends CancellationSignal>(
  reader: RangeReader<S>, options: ProgressiveOptions<S>
): Promise<NiftiGeometry> {
  const { size } = reader;
  const { signal, maxBytes, maxPreviewBytes, chunkBytes, onHeader, onPreview } = options;
  if (![size, maxBytes, maxPreviewBytes, chunkBytes].every(Number.isSafeInteger) ||
      size < headerBytes || maxPreviewBytes < 0 || chunkBytes <= 0 ||
      headerBytes + Math.min(headerBytes, chunkBytes) > maxBytes) {
    throw new RangeError("Invalid source size, chunk size or memory budget");
  }
  async function fill(target: Uint8Array, start: number) {
    for (let n = 0; n < target.length;) {
      const length = Math.min(chunkBytes, target.length - n);
      const part = await step(signal, () => reader.read(start + n, length, signal));
      if (!(part instanceof Uint8Array) || part.byteLength !== length) {
        throw new RangeError("Range reader returned an unexpected byte count or type");
      }
      target.set(part, n);
      n += length;
    }
  }
  async function header() {
    const bytes = new Uint8Array(headerBytes);
    await fill(bytes, 0);
    return parseHeader(bytes, size);
  }

  const { info, nifti } = await header();
  const { frameBytes, frames } = info;
  const payload = size - headerBytes;
  const largestRange = Math.min(chunkBytes, Math.max(frameBytes, payload - frameBytes));
  if (payload + largestRange > maxBytes) throw new RangeError("NIfTI load exceeds memory budget");
  if (onHeader) await step(signal, () => onHeader(info));

  if (signal.aborted) throw abortReason(signal);
  const samples = new Int16Array(payload / 2);
  const bytes = new Uint8Array(samples.buffer);
  async function pixels(begin: number, end: number) {
    await fill(bytes.subarray(begin, end), headerBytes + begin);
    if (!littleEndian) {
      const view = new DataView(samples.buffer);
      for (let n = begin; n < end; n += 2) samples[n / 2] = view.getInt16(n, true);
    }
  }
  function image(count: number) {
    return createNiftiGeometry({
      type: "nifti",
      data: samples.subarray(0, count * frameBytes / 2),
      header: { nifti, time: { space_length: count } }
    });
  }

  await pixels(0, frameBytes);
  if (frames > 1) {
    if (onPreview && headerBytes + frameBytes <= maxPreviewBytes) {
      await step(signal, () => onPreview(image(1)));
    }
    await pixels(frameBytes, payload);
  }
  if (signal.aborted) throw abortReason(signal);
  return image(frames);
}
