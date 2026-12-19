// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Position, ScalarImage } from "../geometry/index.mjs";

// An embedded webview can retain its keyboard target while the containing
// window is inactive. In that state no canvas necessarily matches :focus.
export function activeCanvas(panel: HTMLElement) {
  const root = panel.getRootNode() as Document | ShadowRoot;
  const active = root.activeElement;
  return active?.localName === "canvas" && panel.contains(active) ? (active as HTMLCanvasElement) : null;
}

// Read from the source sampler, never the colour map or WebGL texture.
export function describeVoxel(image: ScalarImage, position: Position, frame: number) {
  const xyz = image.locate(position).nearestStoredVoxel;
  if (!xyz) return "Outside the image.";
  const coordinates = xyz.join(", ");
  const value = image.sample(position, frame);
  return (
    "Stored voxel " +
    coordinates +
    ". Frame " +
    frame +
    ". Value " +
    (Number.isFinite(value) ? value : "unavailable") +
    "."
  );
}

export function describeOverlay(index: number, value: number | null) {
  return " Overlay frame " + index + ". Value " + (value ?? "unavailable") + ".";
}

export function createStatus(parent: HTMLElement) {
  const status = parent.appendChild(parent.ownerDocument.createElement("span"));
  status.setAttribute("role", "status");
  status.setAttribute("aria-atomic", "true");
  Object.assign(status.style, {
    position: "absolute",
    top: "0",
    left: "0",
    width: "1px",
    height: "1px",
    overflow: "hidden",
    clipPath: "inset(50%)",
    whiteSpace: "nowrap"
  });
  return status;
}
