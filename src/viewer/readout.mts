// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Point, Position, ScalarImage } from "../geometry/index.mjs";
import type { ViewerLanguage } from "./language.mjs";

// An embedded webview can retain its keyboard target while the containing
// window is inactive. In that state no canvas necessarily matches :focus.
export function activeCanvas(panel: HTMLElement) {
  const root = panel.getRootNode() as Document | ShadowRoot;
  const active = root.activeElement;
  return active?.localName === "canvas" && panel.contains(active) ? (active as HTMLCanvasElement) : null;
}

// Read from the source sampler, never the colour map or WebGL texture.
// Retain only the numbers. A locale change can arrive after frame eviction.
export interface Measurement {
  xyz: Point | null;
  frame: number;
  value: number | null;
  overlay?: { frame: number; value: number | null };
}

export function readVoxelMeasurement(image: ScalarImage, position: Position, frame: number): Measurement {
  const xyz = image.locate(position).nearestStoredVoxel;
  if (!xyz) return { xyz: null, frame, value: null };
  return { xyz: [xyz[0], xyz[1], xyz[2]], frame, value: image.sample(position, frame) };
}

export function describeVoxel({ xyz, frame, value, overlay }: Measurement, lang: ViewerLanguage) {
  if (!xyz) return lang.text("outsideImage");
  const format = (v: number | null) => (v !== null && Number.isFinite(v) ? v : lang.text("unavailable"));
  const base = lang.text("storedVoxel", { coordinates: lang.list(xyz), frame, value: format(value) });
  return overlay
    ? base + " " + lang.text("overlayVoxel", { frame: overlay.frame, value: format(overlay.value) })
    : base;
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
