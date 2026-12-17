// SPDX-License-Identifier: AGPL-3.0-or-later
import type { ScalarImage } from "./scalar-image.mjs";
import type { Point, Position } from "./voxel-geometry.mjs";

export interface MeasurementReport {
  readonly storedVoxel: Point;
  readonly worldMM: Point | null;
  readonly form: ScalarImage["transform"]["selected"];
  readonly diagnostics: readonly string[];
  readonly samples: readonly { readonly frame: number; readonly value: number | null }[];
}

/** Report the sampled voxel centre. No notes, source metadata, graphics or viewer state. */
export function measureVoxel(
  image: ScalarImage, position: Position, frames: readonly number[]
): MeasurementReport {
  const storedVoxel = image.locate(position).nearestStoredVoxel;
  if (!storedVoxel) throw new RangeError("Measurement outside the image");
  const centre: Position = { space: "storedVoxel", xyz: storedVoxel };
  if (!frames.length) throw new RangeError("Expected at least one frame");
  const samples = Array.from(frames, frame => {
    if (!Number.isSafeInteger(frame) || frame < 0 || frame >= image.frames) {
      throw new RangeError("Measurement frame outside the image");
    }
    const value = image.sample(centre, frame);
    return Object.freeze({ frame, value: Number.isFinite(value) ? value : null });
  });
  return Object.freeze({
    storedVoxel, worldMM: image.locate(centre).worldMM, form: image.transform.selected,
    diagnostics: Object.freeze([...new Set([...image.diagnostics, ...image.transform.diagnostics])]),
    samples: Object.freeze(samples)
  });
}
