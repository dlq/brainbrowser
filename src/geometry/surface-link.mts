// SPDX-License-Identifier: AGPL-3.0-or-later
import type { ComparisonVolume } from "./comparison.mjs";
import { indexSurface, type SurfaceLink, type SurfaceLinkOptions, type SurfaceMesh } from "./surface-index.mjs";
export type { SurfaceLink, SurfaceLinkOptions, SurfaceMesh, SurfaceProbe } from "./surface-index.mjs";

/** Snapshot the mesh once. Volume samples are read from the active frame on demand. */
export function createSurfaceLink(
  mesh: SurfaceMesh | null,
  volume: ComparisonVolume | null,
  options: SurfaceLinkOptions
): SurfaceLink {
  return indexSurface(mesh, volume, options).link;
}
