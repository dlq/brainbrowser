// SPDX-License-Identifier: AGPL-3.0-or-later
import { selectNiftiAffine, type NiftiTransform } from "./nifti-affine.mjs";
import { createVoxelGeometry, type Point, type Position, type VoxelGeometry } from "./voxel-geometry.mjs";
import type { MatrixInput } from "./affine.mjs";

interface Form {
  readonly code: number;
  readonly matrix?: MatrixInput;
}

/** Minimum fields consumed from BrainBrowser's NIfTI-1 loader callback. */
export interface NiftiVolume {
  readonly type: "nifti";
  readonly data: ArrayLike<number>;
  readonly header: {
    readonly time?: { readonly space_length: number };
    readonly nifti: {
      readonly dimensions: Point;
      readonly xyztUnits: number;
      readonly displayTransform?: "sform" | "qform" | "spacing";
      readonly sform: Form;
      readonly qform: Form & { readonly qfac: number };
    };
  };
}

export interface NiftiGeometry extends VoxelGeometry {
  readonly transform: NiftiTransform;
  readonly frames: number;
  /** Zero-based frame. Returns null outside the image. */
  sample(position: Position, frame?: number): number | null;
}

/** Read an already decoded volume. Does not move the cursor or change the legacy viewer. */
export function createNiftiGeometry(
  volume: NiftiVolume,
  preference: "auto" | "sform" | "qform" = "auto"
): NiftiGeometry {
  if (volume?.type !== "nifti" || !volume.header?.nifti) {
    throw new TypeError("Expected a NIfTI-1 volume with original transform metadata");
  }
  const { data, header } = volume;
  const transform = selectNiftiAffine(header.nifti, preference);
  const geometry = createVoxelGeometry(header.nifti.dimensions, transform);
  const frames = header.time?.space_length ?? 1;
  const [nx, ny, nz] = geometry.dimensions;
  const count = nx * ny * nz * frames;
  if (!Number.isSafeInteger(frames) || frames < 1 || !Number.isSafeInteger(count) ||
      !Number.isSafeInteger(data?.length) || data.length < count) {
    throw new RangeError("Invalid NIfTI frame count or incomplete voxel buffer");
  }

  function sample(position: Position, frame = 0): number | null {
    if (!Number.isInteger(frame) || frame < 0 || frame >= frames) {
      throw new RangeError("Frame index outside the loaded NIfTI volume");
    }
    // Reslicing repeatedly samples integer taps. Avoid constructing a full
    // coordinate snapshot for each of these already located voxel centres.
    const point = position.xyz;
    const integer = position.space === "storedVoxel" && point?.length === 3 &&
      Number.isInteger(point[0]) && Number.isInteger(point[1]) && Number.isInteger(point[2]);
    const voxel = integer ? point : geometry.locate(position).nearestStoredVoxel;
    if (!voxel) return null;
    // NIfTI samples are already scaled. The first file dimension varies fastest.
    const [i, j, k] = voxel;
    if (i < 0 || i >= nx || j < 0 || j >= ny || k < 0 || k >= nz) return null;
    return data[i + nx * (j + ny * (k + nz * frame))];
  }

  return Object.freeze({ ...geometry, transform, frames, sample });
}
