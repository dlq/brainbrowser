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
      /** Original rank-four pixdim[4] and toffset, in header units. */
      readonly frameStep?: number;
      readonly timeOffset?: number;
      readonly displayTransform?: "sform" | "qform" | "spacing";
      readonly sform: Form;
      readonly qform: Form & { readonly qfac: number };
    };
  };
}

export interface NiftiTiming {
  readonly stepSeconds: number;
  readonly offsetSeconds: number;
}

function frameTiming({ xyztUnits, frameStep, timeOffset }: NiftiVolume["header"]["nifti"],
  frames: number): NiftiTiming | null {
  // Bits 3 through 5 can also name frequency, ppm or angular velocity.
  const unit = xyztUnits & 56;
  const divisor = unit === 8 ? 1 : unit === 16 ? 1000 : unit === 24 ? 1_000_000 : 0;
  if (!divisor || frameStep === undefined || timeOffset === undefined) return null;
  const stepSeconds = frameStep / divisor;
  const offsetSeconds = timeOffset / divisor;
  const last = offsetSeconds + stepSeconds * (frames - 1);
  if (!(stepSeconds > 0) || !Number.isFinite(last) ||
      (frames > 1 && (offsetSeconds + stepSeconds <= offsetSeconds || last - stepSeconds >= last))) return null;
  return Object.freeze({ stepSeconds, offsetSeconds });
}

export interface NiftiGeometry extends VoxelGeometry {
  readonly transform: NiftiTransform;
  readonly frames: number;
  /** Regular header time axis. Null for 3D, non-time units or invalid timing. */
  readonly timing: NiftiTiming | null;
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
  const frames = header.time?.space_length ?? 1;
  const image = createSampledNiftiGeometry(header.nifti, frames, index => data[index], preference);
  const [nx, ny, nz] = image.dimensions;
  if (!Number.isSafeInteger(data?.length) || data.length < nx * ny * nz * frames) {
    throw new RangeError("Invalid NIfTI frame count or incomplete voxel buffer");
  }
  return image;
}

/** Map a scalar source in file order. A missing page is distinct from zero. */
export function createSampledNiftiGeometry(
  nifti: NiftiVolume["header"]["nifti"], frames: number, read: (index: number) => number | null,
  preference: "auto" | "sform" | "qform" = "auto"
): NiftiGeometry {
  const transform = selectNiftiAffine(nifti, preference);
  const geometry = createVoxelGeometry(nifti.dimensions, transform);
  const [nx, ny, nz] = geometry.dimensions;
  if (!Number.isSafeInteger(frames) || frames < 1 || !Number.isSafeInteger(nx * ny * nz * frames)) {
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
    return read(i + nx * (j + ny * (k + nz * frame)));
  }

  return Object.freeze({ ...geometry, transform, frames, timing: frameTiming(nifti, frames), sample });
}
