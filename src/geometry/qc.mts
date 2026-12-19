// SPDX-License-Identifier: AGPL-3.0-or-later
import type { ResliceResult } from "./reslice.mjs";
import { checkedRegistration, mapRegisteredPoint, type Registration } from "./comparison.mjs";
import type { Point } from "./voxel-geometry.mjs";

/** Continuous world coordinates in the landmark's own image space. */
export interface Landmark {
  readonly id: string;
  readonly worldMM: Point;
}

export type LandmarkResidual = {
  readonly id: string;
} & (
  | {
      readonly reason: null;
      readonly mappedMM: Point;
      /** Mapped source minus observed target, in target RAS millimetres. */
      readonly residualMM: Point;
      readonly distanceMM: number;
    }
  | {
      readonly reason: "missing-a" | "missing-b" | "missing-direction" | "outside-deformation" | "nonfinite-distance";
      readonly mappedMM: null;
      readonly residualMM: null;
      readonly distanceMM: null;
    }
);

export interface LandmarkReport {
  readonly from: "a" | "b";
  /** All IDs in A order, followed by IDs unique to B. */
  readonly results: readonly LandmarkResidual[];
  /** Only rows with valid distances contribute to the mean and maximum. */
  readonly measured: number;
  readonly meanMM: number | null;
  readonly maxMM: number | null;
}

function landmarkMap(landmarks: readonly Landmark[]) {
  const points = new Map<string, Point>();
  for (const { id, worldMM } of landmarks) {
    if (typeof id !== "string" || !id.trim() || points.has(id)) {
      throw new RangeError("Expected unique, nonempty landmark IDs");
    }
    if (worldMM?.length !== 3 || !Array.from(worldMM).every(Number.isFinite)) {
      throw new RangeError("Expected three finite world coordinates in mm");
    }
    points.set(id, worldMM);
  }
  return points;
}

/** Evaluate an independently supplied registration at paired continuous landmarks.
 * Match by ID without rounding either observation to a voxel centre. */
export function compareLandmarks(
  a: readonly Landmark[],
  b: readonly Landmark[],
  { registration, from }: { readonly registration: Registration; readonly from: "a" | "b" }
): LandmarkReport {
  const mapping = checkedRegistration(registration);
  if (!mapping || (from !== "a" && from !== "b")) throw new RangeError("Expected a registration and direction");
  const left = landmarkMap(a),
    right = landmarkMap(b);
  const ids = new Set([...left.keys(), ...right.keys()]);
  let measured = 0,
    mean = 0,
    maximum = 0;
  const results = Array.from(ids, (id): LandmarkResidual => {
    const missing = { id, mappedMM: null, residualMM: null, distanceMM: null };
    const first = left.get(id),
      second = right.get(id);
    if (!first || !second) return Object.freeze({ ...missing, reason: !first ? "missing-a" : "missing-b" });
    const mapped = mapRegisteredPoint(mapping, from, from === "a" ? first : second);
    if (typeof mapped === "string") return Object.freeze({ ...missing, reason: mapped });
    const target = from === "a" ? second : first;
    const residualMM: Point = [mapped[0] - target[0], mapped[1] - target[1], mapped[2] - target[2]];
    const distanceMM = Math.hypot(...residualMM);
    if (!Number.isFinite(distanceMM)) return Object.freeze({ ...missing, reason: "nonfinite-distance" });
    measured++;
    mean += (distanceMM - mean) / measured;
    maximum = Math.max(maximum, distanceMM);
    const mappedMM: Point = [mapped[0], mapped[1], mapped[2]];
    return Object.freeze({
      id,
      reason: null,
      mappedMM: Object.freeze(mappedMM),
      residualMM: Object.freeze(residualMM),
      distanceMM
    });
  });
  return Object.freeze({
    from,
    results: Object.freeze(results),
    measured,
    meanMM: measured ? mean : null,
    maxMM: measured ? maximum : null
  });
}

function validatePlane(plane: ResliceResult) {
  if (!(plane?.data instanceof Float64Array) || !(plane.valid instanceof Uint8Array)) {
    throw new TypeError("Expected Float64Array data and a Uint8Array validity mask");
  }
  const { width, height, data, valid } = plane;
  if (
    !Number.isSafeInteger(width) ||
    width <= 0 ||
    !Number.isSafeInteger(height) ||
    height <= 0 ||
    data.length !== width * height ||
    valid.length !== data.length
  ) {
    throw new RangeError("Invalid plane dimensions or buffer lengths");
  }
  if (valid.some(bit => bit > 1)) throw new RangeError("Validity mask must contain only 0 or 1");
}

// The caller reslices both images onto the same physical plane. Equal array
// dimensions alone cannot establish registration.
function outputPlane(a: ResliceResult, b: ResliceResult): ResliceResult {
  validatePlane(a);
  validatePlane(b);
  if (a.width !== b.width || a.height !== b.height) {
    throw new RangeError("Expected equal plane dimensions");
  }
  return {
    width: a.width,
    height: a.height,
    data: new Float64Array(a.data.length).fill(NaN),
    valid: new Uint8Array(a.data.length)
  };
}

/** Alternate square tiles in pixels, starting with A at the upper left.
 * Missing pixels stay missing even when the unselected image has a value. */
export function checkerboard(a: ResliceResult, b: ResliceResult, tileSize: number): ResliceResult {
  if (!Number.isSafeInteger(tileSize) || tileSize < 1) {
    throw new RangeError("Expected a positive integer tile size in pixels");
  }
  const result = outputPlane(a, b);
  for (let y = 0; y < result.height; y++) {
    const tileRow = Math.floor(y / tileSize);
    for (let x = 0; x < result.width; x++) {
      const source = (tileRow + Math.floor(x / tileSize)) % 2 === 0 ? a : b;
      const i = y * result.width + x;
      if (source.valid[i] && Number.isFinite(source.data[i])) {
        result.data[i] = source.data[i];
        result.valid[i] = 1;
      }
    }
  }
  return result;
}

/** Signed B minus A on the overlap. The host must confirm comparable units. */
export function differencePlane(
  a: ResliceResult,
  b: ResliceResult,
  options: { readonly commonUnits: true }
): ResliceResult {
  if (options?.commonUnits !== true) throw new TypeError("Difference requires confirmed common units");
  const result = outputPlane(a, b);
  for (let i = 0; i < result.data.length; i++) {
    if (!a.valid[i] || !b.valid[i]) continue;
    const difference = b.data[i] - a.data[i];
    if (Number.isFinite(difference)) {
      result.data[i] = difference;
      result.valid[i] = 1;
    }
  }
  return result;
}

/** Mark the inside of each label with 1 where a valid four-neighbour differs.
 * Zero is background. Ignore unavailable neighbours and the exterior of the
 * plane. Two adjacent nonzero labels each contribute their own boundary. */
export function segmentationBoundaries(labels: ResliceResult): Uint8Array {
  validatePlane(labels);
  const { width, data, valid } = labels;
  const boundary = new Uint8Array(data.length);
  for (let i = 0; i < data.length; i++) {
    if (!valid[i]) continue;
    const label = data[i];
    if (!Number.isSafeInteger(label) || label < 0) {
      throw new RangeError("Expected nonnegative integer segmentation labels");
    }
    if (label === 0) continue;
    const x = i % width;
    if (
      (x > 0 && valid[i - 1] && data[i - 1] !== label) ||
      (x + 1 < width && valid[i + 1] && data[i + 1] !== label) ||
      (i >= width && valid[i - width] && data[i - width] !== label) ||
      (i + width < data.length && valid[i + width] && data[i + width] !== label)
    ) {
      boundary[i] = 1;
    }
  }
  return boundary;
}
