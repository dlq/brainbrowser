// SPDX-License-Identifier: AGPL-3.0-or-later
import { createScalarImage, type ScalarImage } from "./scalar-image.mjs";
import type { Point, Position } from "./voxel-geometry.mjs";

interface Axis {
  readonly space_length: number;
  readonly offset: number;
  readonly step: number;
  readonly direction_cosines: Point;
}

export interface ClassicVolume {
  readonly type: "minc" | "dicom";
  readonly data: ArrayLike<number>;
  readonly dicom?: {
    readonly photometric: "MONOCHROME1" | "MONOCHROME2";
    readonly window: { readonly center: number; readonly width: number } | null;
  };
  readonly header: {
    readonly order: readonly ("xspace" | "yspace" | "zspace")[];
    readonly datatype?: string;
    readonly voxel_min?: number;
    readonly voxel_max?: number;
    readonly voxel_origin: { readonly x: number; readonly y: number; readonly z: number };
    readonly xspace: Axis;
    readonly yspace: Axis;
    readonly zspace: Axis;
    readonly time?: { readonly space_length: number; readonly offset: number };
  };
}

/** Borrow decoded scalar data in classic header.order. The caller must confirm
 * that the classic grid describes RAS millimetres. */
export function createClassicImage({ type, data, header, dicom }: ClassicVolume, { units }: { units: "mm" }) {
  if ((type !== "minc" && type !== "dicom") || units !== "mm" || header.datatype === "rgb8") {
    throw new TypeError("Expected a scalar MINC or DICOM volume in millimetres");
  }
  const { order, time, voxel_origin: origin } = header;
  if (
    order.length !== 3 ||
    new Set(order).size !== 3 ||
    !order.every(name => name === "xspace" || name === "yspace" || name === "zspace")
  ) {
    throw new RangeError("Invalid classic axis order");
  }
  const axes = order.map(name => header[name]);
  const [nx, ny, nz] = axes.map(axis => axis.space_length);
  const stride = nx * ny * nz;
  const frames = time?.space_length ?? 1;
  const expected = type === "minc" ? [ny * nz, nz, 1] : [1, nx, nx * ny];
  if (
    axes.some((axis, i) => axis.offset !== expected[i]) ||
    (time && time.offset !== stride) ||
    !Number.isSafeInteger(data.length) ||
    data.length < stride * frames
  ) {
    throw new RangeError("Incorrect classic strides or insufficient data");
  }
  const affineMM = [origin.x, origin.y, origin.z].map((value, r) => [
    ...axes.map(axis => axis.step * axis.direction_cosines[r]),
    value
  ]);
  const image = createScalarImage({
    dimensions: [nx, ny, nz],
    affineMM,
    frames,
    read(n) {
      // MINC's first header dimension varies slowest. Its logical tuple is
      // preserved, so a classic cursor and a saved finding name the same voxel.
      if (type === "dicom") return data[n];
      const i = n % nx,
        j = Math.floor(n / nx) % ny,
        k = Math.floor(n / (nx * ny)) % nz;
      // Preserve resident floating-point NaNs, as with MGH and NIfTI.
      return data[Math.floor(n / stride) * stride + (i * ny + j) * nz + k];
    }
  });
  if (type === "minc") return image;
  if (!dicom || (dicom.photometric !== "MONOCHROME1" && dicom.photometric !== "MONOCHROME2")) {
    throw new RangeError("Expected DICOM monochrome presentation");
  }
  // DICOM LINEAR. A width of one leaves a single threshold at centre - 0.5.
  const preset = dicom.window;
  const low = preset ? preset.center - preset.width / 2 : header.voxel_min;
  const high = !preset ? header.voxel_max : preset.width === 1 ? low : preset.center + preset.width / 2 - 1;
  if (
    low === undefined ||
    high === undefined ||
    !Number.isFinite(low) ||
    !Number.isFinite(high) ||
    high < low ||
    (preset && (preset.width < 1 || (preset.width > 1 && high === low)))
  ) {
    throw new RangeError("Invalid DICOM display window");
  }
  const presentation: ScalarImage["presentation"] = Object.freeze({
    window: Object.freeze([low, high] as const),
    inverted: dicom.photometric === "MONOCHROME1",
    // The plugin marks padding with NaN after testing stored words.
    isPadding: (position: Position, frame: number) => Number.isNaN(image.sample(position, frame))
  });
  return Object.freeze({
    ...image,
    presentation,
    sample(position: Position, frame = 0) {
      const value = image.sample(position, frame);
      return Number.isFinite(value) ? value : null;
    }
  });
}
