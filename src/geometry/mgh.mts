// SPDX-License-Identifier: AGPL-3.0-or-later
import { validateAffine, type Matrix } from "./affine.mjs";
import { createScalarImage, type ImageAffine, type ScalarImage } from "./scalar-image.mjs";
import type { Point } from "./voxel-geometry.mjs";

export interface MghImage extends ScalarImage {
  readonly transform: ImageAffine;
  /** FreeSurfer surface (tkregister) RAS to scanner RAS mm for this reconstruction. */
  readonly surfaceToWorld: Matrix;
}

/** @internal Size of the fixed MGH v1 header. */
export const mghHeaderBytes = 284;

/** Read a big-endian MGH v1 volume with explicit scanner geometry. Supply the
 * decompressed bytes for MGZ. Samples borrow the input without byte swapping. */
export function decodeMgh(bytes: Uint8Array): MghImage {
  const blocks: DataView[] = [];
  const { info, image } = prepareMgh(bytes, blocks, bytes?.length - mghHeaderBytes);
  if (bytes.length < info.totalBytes) throw new RangeError("Incomplete MGH voxel buffer");
  blocks.push(new DataView(bytes.buffer, bytes.byteOffset + info.offset, info.totalBytes - info.offset));
  return image;
}

/** @internal Validate the header before collecting voxels. The caller fills
 * equally sized, sample-aligned blocks (the last may be shorter) before use. */
export function prepareMgh(bytes: Uint8Array, blocks: DataView[], blockBytes: number) {
  const offset = mghHeaderBytes;
  if (!(bytes instanceof Uint8Array) || bytes.length < offset) throw new RangeError("Incomplete MGH header");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getInt32(0) !== 1) throw new RangeError("Expected big-endian MGH version 1");
  const dimensions: Point = [view.getInt32(4), view.getInt32(8), view.getInt32(12)];
  const frames = view.getInt32(16);
  const type = view.getInt32(20);
  const width = type === 0 ? 1 : type === 4 ? 2 : type === 1 || type === 3 ? 4 : 0;
  if (!width) throw new RangeError("Unsupported MGH sample type");
  const length = dimensions.reduce((size, n) => size * n, width * frames);
  if (frames < 1 || dimensions.some(n => n < 1) || !Number.isSafeInteger(length + offset)) {
    throw new RangeError("Invalid MGH dimensions");
  }
  if (view.getInt16(28) !== 1) throw new RangeError("Explicit MGH scanner geometry required");
  const spacing = [0, 1, 2].map(i => view.getFloat32(30 + 4 * i));
  if (!spacing.every(step => Number.isFinite(step) && step > 0)) throw new RangeError("Invalid MGH spacing");

  // Mdc contains one direction per stored axis. The header centre is the
  // location of dimensions / 2, including the half step for odd dimensions.
  const surface = [];
  const affineMM = [];
  for (let r = 0; r < 3; r++) {
    const axis = [0, 1, 2].map(c => view.getFloat32(42 + 12 * c + 4 * r));
    const centre = view.getFloat32(78 + 4 * r);
    const row = axis.map((value, c) => value * spacing[c]);
    affineMM.push([...row, centre - row.reduce((sum, v, i) => sum + (v * dimensions[i]) / 2, 0)]);
    // vox2ras * inverse(vox2ras_tkr). In tkregister, stored axes
    // point left, inferior and anterior about that same volume centre.
    surface.push([-axis[0], axis[2], -axis[1], centre]);
  }
  const registration = validateAffine(surface);
  if (!registration.valid) throw new RangeError("Invalid MGH scanner geometry");
  const image = createScalarImage({
    dimensions,
    frames,
    affineMM,
    read(index) {
      const byte = index * width;
      const block = blocks[Math.floor(byte / blockBytes)];
      const at = byte % blockBytes;
      if (type === 0) return block.getUint8(at);
      if (type === 4) return block.getInt16(at);
      if (type === 1) return block.getInt32(at);
      return block.getFloat32(at);
    }
  });
  const info = Object.freeze({
    dimensions: image.dimensions,
    frames,
    offset,
    frameBytes: length / frames,
    totalBytes: offset + length
  });
  return { info, image: Object.freeze({ ...image, surfaceToWorld: registration.matrix }) };
}
