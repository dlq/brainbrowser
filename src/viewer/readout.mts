// SPDX-License-Identifier: AGPL-3.0-or-later
import type { NiftiGeometry } from "../geometry/nifti-volume.mjs";
import type { Position } from "../geometry/voxel-geometry.mjs";

// Read from the source sampler, never the colour map or WebGL texture.
export function describeVoxel(image: NiftiGeometry, position: Position, frame: number) {
  const xyz = image.locate(position).nearestStoredVoxel;
  if (!xyz) return "Outside the image.";
  const value = image.sample(position, frame);
  return "Stored voxel " + xyz.join(", ") + ". Frame " + frame +
    ". Value " + (Number.isFinite(value) ? value : "unavailable") + ".";
}

export function createStatus(parent: HTMLElement) {
  const status = parent.appendChild(parent.ownerDocument.createElement("span"));
  status.setAttribute("role", "status");
  status.setAttribute("aria-atomic", "true");
  Object.assign(status.style, { position: "absolute", top: "0", left: "0", width: "1px", height: "1px",
    overflow: "hidden", clipPath: "inset(50%)", whiteSpace: "nowrap" });
  return status;
}
