// SPDX-License-Identifier: AGPL-3.0-or-later
import { captureViewerState, restoreViewerState, type ViewerState, type SourceRef } from "../geometry/viewer-state.mjs";
import { parseFinding } from "../geometry/finding.mjs";
import type { Position, ScalarImage } from "../geometry/index.mjs";
import { layoutSlices, normalizeSliceDisplay, type SliceDisplay } from "./slice-layout.mjs";
import { restoreOverlay, type OverlaySource, type OverlayState, type PreparedOverlay } from "./overlay.mjs";

export type VolumeMode = "off" | "alongside" | "only";
export interface VolumeCamera {
  /** Degrees around superior, from posterior towards right. */
  readonly yaw: number;
  /** Degrees above the axial plane. */
  readonly pitch: number;
  readonly zoom: number;
}
export type Octant = readonly [1 | -1, 1 | -1, 1 | -1];
export interface VolumeDisplay {
  readonly camera: VolumeCamera;
  /** Scalar low and high, or the finite range of this frame. */
  readonly window: readonly [number, number] | null;
  /** Signs in RAS order, independent of the camera and stored axis order. */
  readonly cutaway: Octant | null;
  /** World axes by default. Use rasVoxel to follow the three native slice planes. */
  readonly cutawaySpace?: "worldMM" | "rasVoxel";
}

/** The base measurement stays readable by version-one geometry clients. */
export interface SessionState {
  readonly kind: "brainbrowser.session";
  readonly version: 1;
  readonly selection: ViewerState;
  readonly colorMap: SliceDisplay["colorMap"];
  readonly cursor: boolean;
  readonly lightbox: SliceDisplay["lightbox"] | null;
  readonly volume: { readonly mode: Exclude<VolumeMode, "off">; readonly settings: VolumeDisplay } | null;
  /** Present only for an active registered slice layer. */
  readonly overlay?: OverlayState;
}

function exact(value: unknown, keys: string[]) {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    Reflect.ownKeys(value).length !== keys.length ||
    keys.some(key => !Object.hasOwn(value, key))
  ) {
    throw new TypeError("Unexpected session fields");
  }
}

export function normalizeVolumeDisplay(input: VolumeDisplay): VolumeDisplay {
  const fields = ["camera", "window", "cutaway"];
  const hasSpace = Object.hasOwn(input, "cutawaySpace");
  exact(input, hasSpace ? [...fields, "cutawaySpace"] : fields);
  const cutawaySpace = hasSpace ? input.cutawaySpace : "worldMM";
  if (cutawaySpace !== "worldMM" && cutawaySpace !== "rasVoxel") throw new RangeError("Unknown cutaway space");
  exact(input.camera, ["yaw", "pitch", "zoom"]);
  const { yaw, pitch, zoom } = input.camera;
  if (![yaw, pitch, zoom].every(Number.isFinite) || Math.abs(pitch) > 90 || zoom < 0.25 || zoom > 8) {
    throw new RangeError("Invalid volume camera");
  }
  const cut = input.cutaway;
  if (cut !== null && (!Array.isArray(cut) || cut.length !== 3 || !Array.from(cut).every(v => v === 1 || v === -1))) {
    throw new RangeError("Expected an anatomical octant");
  }
  const { window } = normalizeSliceDisplay({ window: input.window });
  return Object.freeze({
    camera: Object.freeze({ yaw, pitch, zoom }),
    window,
    // Keep the original session shape when the cut planes use world axes.
    ...(cutawaySpace === "rasVoxel" ? { cutawaySpace } : {}),
    cutaway: cut && (Object.freeze([...cut]) as Octant)
  });
}

export function captureSelection(
  image: ScalarImage,
  source: SourceRef,
  position: Position,
  frame: number,
  { layout, zoom, convention, window, lightbox }: SliceDisplay
) {
  return captureViewerState(image, {
    position,
    source,
    frame,
    display: { zoom, convention, window, layout: layout === "lightbox" ? lightbox.plane : layout }
  });
}

export function captureSession(
  image: ScalarImage,
  source: SourceRef,
  position: Position,
  frame: number,
  display: SliceDisplay,
  mode: VolumeMode,
  volume?: VolumeDisplay,
  layer?: PreparedOverlay
): SessionState {
  const { layout, colorMap, cursor } = display;
  const lightbox = layout === "lightbox" ? display.lightbox : null;
  const selection = captureSelection(image, source, position, frame, display);
  return Object.freeze({
    kind: "brainbrowser.session",
    version: 1,
    selection,
    lightbox,
    colorMap,
    cursor,
    ...(layer ? { overlay: layer.capture(selection.storedVoxel, frame) } : {}),
    volume: mode === "off" || !volume ? null : Object.freeze({ mode, settings: normalizeVolumeDisplay(volume) })
  });
}

export function restoreSession(image: ScalarImage, source: SourceRef, input: unknown, binding?: OverlaySource) {
  const keys = ["kind", "version", "selection", "colorMap", "cursor", "lightbox", "volume"];
  const hasOverlay = input && typeof input === "object" && Object.hasOwn(input, "overlay");
  exact(input, hasOverlay ? [...keys, "overlay"] : keys);
  const record = input as SessionState;
  if (record.kind !== "brainbrowser.session" || record.version !== 1) throw new TypeError("Unsupported session");
  const state = restoreViewerState(image, source, record.selection);
  const { colorMap, cursor, lightbox, volume } = record;
  if (lightbox !== null) {
    exact(lightbox, ["plane", "first", "count", "step"]);
    if (state.display.layout !== lightbox.plane) throw new RangeError("Inconsistent lightbox plane");
  }
  const display = normalizeSliceDisplay({
    ...state.display,
    colorMap,
    cursor,
    ...(lightbox ? { layout: "lightbox", lightbox } : {})
  });
  const position: Position = { space: "storedVoxel", xyz: state.storedVoxel };
  layoutSlices(image, position, display);
  let scene;
  if (volume !== null) {
    exact(volume, ["mode", "settings"]);
    if (volume.mode !== "only" && volume.mode !== "alongside") throw new TypeError("Unknown volume mode");
    const settings = normalizeVolumeDisplay(volume.settings);
    if (settings.cutaway && settings.cutawaySpace === "rasVoxel" && !image.rasDimensions) {
      throw new RangeError("RAS voxel orientation unavailable");
    }
    scene = { mode: volume.mode, settings };
  }
  const layer = hasOverlay
    ? restoreOverlay(image, binding, record.overlay!, state.storedVoxel, state.frame)
    : undefined;
  return { display, position, frame: state.frame, scene, layer };
}

// Prepare a saved finding before a frame seek. Sampling the finding's value
// must wait until the requested frame is resident; the caller owns that check.
export function prepareFindingRestore(image: ScalarImage, source: SourceRef, input: unknown) {
  const saved = parseFinding(input);
  const state = restoreViewerState(image, source, saved.state);
  const point: Position = { space: "storedVoxel", xyz: state.storedVoxel };
  const settings = normalizeSliceDisplay(state.display);
  layoutSlices(image, point, settings);
  return { saved, point, settings, frame: state.frame };
}

// Stage edits against the pending display, not the visible one. Validate its
// layout before the caller changes any live panels or navigation state.
export function prepareDisplayUpdate(
  display: SliceDisplay,
  update: Partial<SliceDisplay>,
  pending?: { image: ScalarImage; position: Position }
): SliceDisplay {
  const next = normalizeSliceDisplay({ ...display, ...update });
  if (pending) layoutSlices(pending.image, pending.position, next);
  return next;
}
