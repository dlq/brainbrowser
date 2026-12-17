// SPDX-License-Identifier: AGPL-3.0-or-later
import { validateAffine, type MatrixInput } from "./affine.mjs";
import { checkedDeformation, type DeformationRegistration } from "./deformation.mjs";
import { copyLocation, project, registrationContext, type RegisteredPosition } from "./sampling.mjs";
import type { Location, Point, Position, VoxelGeometry } from "./voxel-geometry.mjs";

export interface ComparisonVolume extends VoxelGeometry {
  readonly frames: number;
  sample(position: Position, frame: number): number | null;
}

/** Host-supplied physical relationship. The affine maps A world mm to B world mm. */
export type Registration = "same-world" | { readonly aToB: MatrixInput } | DeformationRegistration;

/** Snapshot an explicit host mapping for probes and plane resampling. */
export function checkedRegistration(registration: Registration | null | undefined) {
  if (registration === "same-world") return registration;
  if (!registration || typeof registration !== "object") return null;
  if ("deformation" in registration) return checkedDeformation(registration);
  if ("bToA" in registration) return null;
  const affine = validateAffine(registration.aToB);
  return affine.valid ? affine : null;
}

export interface ComparisonOptions {
  readonly registration?: Registration | null;
  /** Affirm that intensity values are directly comparable in common units. */
  readonly commonUnits?: boolean;
}

export interface ComparisonProbe {
  readonly from: "a" | "b";
  readonly position: Position;
  /** Independent, zero-based frame selections. */
  readonly frameA: number;
  readonly frameB: number;
}

type LinkIssue = "missing-registration" | "invalid-registration" | "missing-direction" |
  "outside-deformation" | "missing-volume" |
  "missing-world" | "invalid-position" | "out-of-bounds";

export interface ComparisonReadout {
  readonly frame: number;
  readonly location: Location | null;
  readonly value: number | null;
  readonly reason: LinkIssue | "invalid-frame" | "missing-value" | "nonfinite-value" | null;
}

export interface ComparisonResult {
  readonly a: ComparisonReadout;
  readonly b: ComparisonReadout;
  /** A spatial link can remain usable even if one scalar sample is unavailable. */
  readonly linked: boolean;
  readonly reason: LinkIssue | null;
  /** B minus A, regardless of the side that initiated the probe. */
  readonly difference: number | null;
  readonly differenceReason: LinkIssue | "units-unconfirmed" | "missing-value" | "nonfinite-difference" | null;
}

export interface Comparison {
  probe(request: ComparisonProbe): ComparisonResult;
}

/** Map one continuous world point without reading image samples. */
export function mapRegisteredPoint(
  mapping: NonNullable<ReturnType<typeof checkedRegistration>>, from: "a" | "b", point: Point
): Point | "missing-direction" | "outside-deformation" {
  if (mapping === "same-world") return point;
  const reverse = from === "b";
  if ("deformation" in mapping) {
    const field = reverse ? mapping.bToA : mapping.aToB;
    if (!field) return "missing-direction";
    return field.map(point) ?? "outside-deformation";
  }
  const { matrix, inverse } = mapping;
  return reverse ? project(inverse, point.map((v, i) => v - matrix[i][3]), false) : project(matrix, point);
}

// Applying an affine can lose which side of a half voxel a point
// occupied. Only nearest sampling needs the original cursor.
export function registeredPosition(
  mapping: NonNullable<ReturnType<typeof checkedRegistration>>, from: "a" | "b", point: Point
): RegisteredPosition | "missing-direction" | "outside-deformation" {
  const xyz = mapRegisteredPoint(mapping, from, point);
  if (typeof xyz === "string") return xyz;
  if (mapping !== "same-world" && "matrix" in mapping) {
    const { matrix, inverse } = mapping;
    return { space: "worldMM", xyz, [registrationContext]: { point, from, matrix, inverse } };
  }
  return { space: "worldMM", xyz };
}

function unavailable(frame: number, reason: LinkIssue, location: Location | null = null): ComparisonReadout {
  return { frame, location, value: null, reason };
}

function locate(volume: ComparisonVolume | null, position: Position, frame: number): ComparisonReadout {
  if (!volume) return unavailable(frame, "missing-volume");
  if (!position?.xyz || position.xyz.length !== 3 || !Array.from(position.xyz).every(Number.isFinite)) {
    return unavailable(frame, "invalid-position");
  }
  let location;
  try {
    location = copyLocation(volume.locate(position));
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    return unavailable(frame, position.space === "worldMM" ? "missing-world" : "invalid-position");
  }
  const xyz = location.nearestStoredVoxel;
  if (!xyz) return unavailable(frame, "out-of-bounds", location);
  if (!Number.isSafeInteger(frame) || !Number.isSafeInteger(volume.frames) ||
      frame < 0 || frame >= volume.frames) {
    return { frame, location, value: null, reason: "invalid-frame" };
  }
  const value = volume.sample({ space: "storedVoxel", xyz }, frame);
  if (value === null) return { frame, location, value: null, reason: "missing-value" };
  if (!Number.isFinite(value)) return { frame, location, value: null, reason: "nonfinite-value" };
  return { frame, location, value, reason: null };
}

function spatialIssue({ reason, location }: ComparisonReadout): LinkIssue | null {
  if (reason && reason !== "invalid-frame" && reason !== "missing-value" && reason !== "nonfinite-value") {
    return reason;
  }
  return location?.worldMM ? null : "missing-world";
}

function subtract(a: number | null, b: number | null, commonUnits: boolean, reason: LinkIssue | null) {
  if (reason) return { difference: null, differenceReason: reason };
  if (!commonUnits) return { difference: null, differenceReason: "units-unconfirmed" } as const;
  if (a === null || b === null) return { difference: null, differenceReason: "missing-value" } as const;
  const difference = b - a;
  return Number.isFinite(difference) ? { difference, differenceReason: null } :
    { difference: null, differenceReason: "nonfinite-difference" } as const;
}

/** Map a continuous cursor before nearest-neighbour sampling on each grid. */
export function createComparison(
  a: ComparisonVolume | null,
  b: ComparisonVolume | null,
  { registration, commonUnits }: ComparisonOptions = {}
): Comparison {
  const mapping = checkedRegistration(registration);

  function probe({ from, position, frameA, frameB }: ComparisonProbe): ComparisonResult {
    if (from !== "a" && from !== "b") throw new RangeError("Expected a or b");
    const reverse = from === "b";
    const source = locate(reverse ? b : a, position, reverse ? frameB : frameA);
    const targetFrame = reverse ? frameA : frameB;
    const blocked = spatialIssue(source);
    let target: ComparisonReadout;
    const mm = source.location?.worldMM;
    if (blocked || !mm) {
      target = unavailable(targetFrame, blocked ?? "missing-world");
    } else if (!mapping) {
      target = unavailable(targetFrame, registration == null ? "missing-registration" : "invalid-registration");
    } else {
      const mapped = registeredPosition(mapping, from, mm);
      target = typeof mapped === "string" ? unavailable(targetFrame, mapped) :
        locate(reverse ? a : b, mapped, targetFrame);
    }
    const reason = blocked ?? spatialIssue(target);
    const [left, right] = reverse ? [target, source] : [source, target];
    return Object.freeze({
      a: Object.freeze(left), b: Object.freeze(right), linked: !reason, reason,
      ...subtract(left.value, right.value, commonUnits === true, reason)
    });
  }

  return Object.freeze({ probe });
}
