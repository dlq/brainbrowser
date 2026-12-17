// SPDX-License-Identifier: AGPL-3.0-or-later
import type { MatrixInput } from "./affine.mjs";
import type { ComparisonVolume } from "./comparison.mjs";
import { indexSurface } from "./surface-index.mjs";
import type { Location, Point, Position } from "./voxel-geometry.mjs";

/** Packed XYZ triples in original vertex order, before any display transformations. */
export interface SurfaceMesh {
  readonly vertices: ArrayLike<number>;
  readonly values?: ArrayLike<number>;
  readonly labels?: readonly string[];
}

export interface SurfaceLinkOptions {
  /** Maps raw surface coordinates into the volume's world millimetres. */
  readonly registration?: "same-world" | { readonly surfaceToWorld: MatrixInput } | null;
  readonly maxDistanceMM: number;
}

type LinkIssue = "missing-mesh" | "missing-volume" | "missing-registration" | "invalid-registration" |
  "missing-world" | "invalid-vertex" | "invalid-position" | "invalid-frame" | "out-of-bounds" |
  "too-far" | "missing-value";

export interface SurfaceProbe {
  readonly linked: boolean;
  readonly reason: LinkIssue | null;
  readonly frame: number;
  readonly vertex: number | null;
  readonly label: string | null;
  readonly scalar: number | null;
  /** Registered vertex position, distinct from the volume cursor. */
  readonly worldMM: Point | null;
  readonly distanceMM: number | null;
  readonly location: Location | null;
  readonly value: number | null;
}

export interface SurfaceLink {
  probeVertex(vertex: number, frame?: number): SurfaceProbe;
  probeVolume(position: Position, frame?: number): SurfaceProbe;
}

/** Snapshot the mesh once. Volume samples are read from the active frame on demand. */
export function createSurfaceLink(
  mesh: SurfaceMesh | null, volume: ComparisonVolume | null, options: SurfaceLinkOptions
): SurfaceLink {
  return indexSurface(mesh, volume, options).link;
}
