// SPDX-License-Identifier: AGPL-3.0-or-later
import { selectNiftiAffine, type NiftiTransform } from "./nifti-affine.mjs";
import type { Point } from "./voxel-geometry.mjs";
import { sampledImage, type ScalarImage } from "./scalar-image.mjs";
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

function frameTiming(
  { xyztUnits, frameStep, timeOffset }: NiftiVolume["header"]["nifti"],
  frames: number
): NiftiTiming | null {
  // Bits 3 through 5 can also name frequency, ppm or angular velocity.
  const unit = xyztUnits & 56;
  const divisor = unit === 8 ? 1 : unit === 16 ? 1000 : unit === 24 ? 1_000_000 : 0;
  if (!divisor || frameStep === undefined || timeOffset === undefined) return null;
  const stepSeconds = frameStep / divisor;
  const offsetSeconds = timeOffset / divisor;
  const last = offsetSeconds + stepSeconds * (frames - 1);
  if (
    !(stepSeconds > 0) ||
    !Number.isFinite(last) ||
    (frames > 1 && (offsetSeconds + stepSeconds <= offsetSeconds || last - stepSeconds >= last))
  )
    return null;
  return Object.freeze({ stepSeconds, offsetSeconds });
}

export interface NiftiGeometry extends ScalarImage {
  readonly transform: NiftiTransform;
  /** Regular header time axis. Null for 3D, non-time units or invalid timing. */
  readonly timing: NiftiTiming | null;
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
  nifti: NiftiVolume["header"]["nifti"],
  frames: number,
  read: (index: number) => number | null,
  preference: "auto" | "sform" | "qform" = "auto"
): NiftiGeometry {
  const transform = selectNiftiAffine(nifti, preference);
  return sampledImage(nifti.dimensions, transform, frames, frameTiming(nifti, frames), read);
}
