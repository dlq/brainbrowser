// SPDX-License-Identifier: AGPL-3.0-or-later
import { captureViewerState, restoreViewerState, type ViewerState, type SourceRef } from "../geometry/viewer-state.mjs";
import type { NiftiGeometry } from "../geometry/nifti-volume.mjs";
import type { Position } from "../geometry/voxel-geometry.mjs";
import { layoutSlices, normalizeSliceDisplay, type SliceDisplay } from "./slice-layout.mjs";
import type { Octant, VolumeDisplay } from "./volume3d.mjs";
import type { VolumeMode } from "./index.mjs";

/** The base measurement stays readable by version-one geometry clients. */
export interface SessionState {
  readonly kind: "brainbrowser.session";
  readonly version: 1;
  readonly selection: ViewerState;
  readonly colorMap: SliceDisplay["colorMap"];
  readonly cursor: boolean;
  readonly lightbox: SliceDisplay["lightbox"] | null;
  readonly volume: { readonly mode: Exclude<VolumeMode, "off">; readonly settings: VolumeDisplay } | null;
}

function exact(value: unknown, keys: string[]) {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      Reflect.ownKeys(value).length !== keys.length || keys.some(key => !Object.hasOwn(value, key))) {
    throw new TypeError("Unexpected session fields");
  }
}

export function normalizeVolumeDisplay(input: VolumeDisplay): VolumeDisplay {
  exact(input, ["camera", "window", "cutaway"]);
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
  return Object.freeze({ camera: Object.freeze({ yaw, pitch, zoom }), window,
    cutaway: cut && Object.freeze([...cut]) as Octant });
}

export function captureSession(image: NiftiGeometry, source: SourceRef, position: Position, frame: number,
  display: SliceDisplay, mode: VolumeMode, volume?: VolumeDisplay): SessionState {
  const { layout, zoom, convention, window, colorMap, cursor } = display;
  const lightbox = layout === "lightbox" ? display.lightbox : null;
  const selection = captureViewerState(image, { position, source, frame,
    display: { zoom, convention, window, layout: layout === "lightbox" ? display.lightbox.plane : layout } });
  return Object.freeze({ kind: "brainbrowser.session", version: 1, selection, lightbox, colorMap, cursor,
    volume: mode === "off" || !volume ? null : Object.freeze({ mode, settings: normalizeVolumeDisplay(volume) }) });
}

export function restoreSession(image: NiftiGeometry, source: SourceRef, input: unknown) {
  exact(input, ["kind", "version", "selection", "colorMap", "cursor", "lightbox", "volume"]);
  const record = input as SessionState;
  if (record.kind !== "brainbrowser.session" || record.version !== 1) throw new TypeError("Unsupported session");
  const state = restoreViewerState(image, source, record.selection);
  const { colorMap, cursor, lightbox, volume } = record;
  if (lightbox !== null) {
    exact(lightbox, ["plane", "first", "count", "step"]);
    if (state.display.layout !== lightbox.plane) throw new RangeError("Inconsistent lightbox plane");
  }
  const display = normalizeSliceDisplay({ ...state.display, colorMap, cursor,
    ...(lightbox ? { layout: "lightbox", lightbox } : {}) });
  const position: Position = { space: "storedVoxel", xyz: state.storedVoxel };
  layoutSlices(image, position, display);
  let scene;
  if (volume !== null) {
    exact(volume, ["mode", "settings"]);
    if (volume.mode !== "only" && volume.mode !== "alongside") throw new TypeError("Unknown volume mode");
    scene = { mode: volume.mode, settings: normalizeVolumeDisplay(volume.settings) };
  }
  return { display, position, frame: state.frame, scene };
}
