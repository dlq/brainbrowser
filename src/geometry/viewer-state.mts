// SPDX-License-Identifier: AGPL-3.0-or-later
import { validateAffine, type Matrix, type SpatialUnits } from "./affine.mjs";
import { copyPoint } from "./sampling.mjs";
import type { ScalarImage } from "./scalar-image.mjs";
import { createVoxelGeometry, type Point, type Position } from "./voxel-geometry.mjs";

/** Opaque host tokens. Never use paths, access tokens or identifying metadata. */
export interface SourceRef {
  readonly id: string;
  readonly revision: string;
}

export interface DisplayState {
  readonly layout: "three" | "axial" | "coronal" | "sagittal";
  readonly convention: "neurological" | "radiological";
  readonly window: readonly [number, number] | null;
  readonly zoom: number;
}

interface Grid {
  readonly dimensions: Point;
  readonly frames: number;
  readonly form: ScalarImage["transform"]["selected"];
  readonly code: number | null;
  readonly units: SpatialUnits | null;
  readonly affine: Matrix | null;
}

export interface ViewerState {
  readonly kind: "brainbrowser.viewer-state";
  readonly version: 1;
  readonly source: SourceRef;
  readonly grid: Grid;
  /** The selected voxel centre in file order, regardless of display convention. */
  readonly storedVoxel: Point;
  readonly worldMM: Point | null;
  readonly frame: number;
  readonly display: DisplayState;
}

export interface ViewerSelection {
  readonly source: SourceRef;
  readonly position: Position;
  readonly frame?: number;
  readonly display?: Partial<DisplayState>;
}

function fields(input: unknown, keys: string[]): Record<string, unknown> {
  if (!input || typeof input !== "object" || Array.isArray(input) ||
      Reflect.ownKeys(input).length !== keys.length || !keys.every(key => Object.hasOwn(input, key))) {
    throw new TypeError("Invalid viewer state fields");
  }
  return input as Record<string, unknown>;
}

export function sourceRef(input: unknown): SourceRef {
  const { id, revision } = fields(input, ["id", "revision"]);
  const token = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
  if (typeof id !== "string" || !token.test(id) || typeof revision !== "string" || !token.test(revision)) {
    throw new TypeError("Expected opaque source and revision tokens");
  }
  return Object.freeze({ id, revision });
}

function displayState(input: unknown): DisplayState {
  const { layout, convention, window, zoom } = fields(input, ["layout", "convention", "window", "zoom"]);
  if ((layout !== "three" && layout !== "axial" && layout !== "coronal" && layout !== "sagittal") ||
      (convention !== "neurological" && convention !== "radiological") ||
      typeof zoom !== "number" || !Number.isFinite(zoom) || zoom <= 0) {
    throw new RangeError("Invalid display settings");
  }
  if (window !== null && (!Array.isArray(window) || window.length !== 2 ||
      !Number.isFinite(window[0]) || !Number.isFinite(window[1]) || window[0] >= window[1])) {
    throw new RangeError("Expected an increasing intensity window");
  }
  const range = window === null ? null : Object.freeze([window[0], window[1]] as const);
  return Object.freeze({ layout, convention, window: range, zoom });
}

function parseGrid(input: unknown): Grid {
  const raw = fields(input, ["dimensions", "frames", "form", "code", "units", "affine"]);
  const { frames, form, code, units } = raw;
  const dimensions = copyPoint(raw.dimensions);
  if (!dimensions.every(n => Number.isSafeInteger(n) && n > 0) ||
      typeof frames !== "number" || !Number.isSafeInteger(frames) || frames < 1 ||
      !Number.isSafeInteger(dimensions.reduce((n, size) => n * size, frames))) {
    throw new RangeError("Invalid grid size");
  }
  if (units !== null && units !== "m" && units !== "mm" && units !== "µm") {
    throw new TypeError("Unknown spatial units");
  }
  if (form === null && code === null && raw.affine === null) {
    return Object.freeze({ dimensions, frames, form, code, units, affine: null });
  }
  const affine = validateAffine(raw.affine);
  if (form === "affine" && code === null && units === "mm" && affine.valid) {
    return Object.freeze({ dimensions, frames, form, code, units, affine: affine.matrix });
  }
  if ((form !== "sform" && form !== "qform") || typeof code !== "number" ||
      !Number.isInteger(code) || code < 1 || code > 5 || !affine.valid) {
    throw new RangeError("Invalid selected transform");
  }
  return Object.freeze({ dimensions, frames, form, code, units, affine: affine.matrix });
}

function gridOf(image: ScalarImage): Grid {
  const { selected: form, units, affine } = image.transform;
  return parseGrid({
    dimensions: image.dimensions, frames: image.frames, form,
    code: form && form !== "affine" ? image.transform[form].code : null, units, affine
  });
}

function liveWorld(image: ScalarImage, xyz: Point): Point | null {
  const { storedVoxel, nearestStoredVoxel, worldMM } = image.locate({ space: "storedVoxel", xyz });
  if (storedVoxel?.length !== 3 || nearestStoredVoxel?.length !== 3 ||
      xyz.some((v, i) => v !== storedVoxel[i] || v !== nearestStoredVoxel[i])) {
    throw new RangeError("Image does not resolve the selected voxel centre");
  }
  return worldMM === null ? null : copyPoint(worldMM);
}

function checkWorld(expected: Point | null, actual: Point | null) {
  if (expected && actual ? expected.some((v, i) => Math.abs(v - actual[i]) > 1e-6) : expected !== actual) {
    throw new RangeError("World position disagrees with stored voxel");
  }
}

function snapshot(source: SourceRef, grid: Grid, storedVoxel: Point, worldMM: Point | null,
                  frame: unknown, display: DisplayState): ViewerState {
  if (typeof frame !== "number" || !Number.isSafeInteger(frame) || frame < 0 || frame >= grid.frames) {
    throw new RangeError("Frame outside the image");
  }
  const location = createVoxelGeometry(grid.dimensions, grid).locate({ space: "storedVoxel", xyz: storedVoxel });
  if (!storedVoxel.every(Number.isInteger) || !location.nearestStoredVoxel) {
    throw new RangeError("Invalid stored voxel");
  }
  checkWorld(location.worldMM, worldMM);
  return Object.freeze({
    kind: "brainbrowser.viewer-state", version: 1, source, grid, storedVoxel, worldMM: location.worldMM, frame, display
  });
}

/** Snap once to the centre of the voxel that will be measured. */
export function captureViewerState(image: ScalarImage, selection: ViewerSelection): ViewerState {
  const { source, position, frame = 0, display = {} } = selection;
  if (!display || typeof display !== "object" || Array.isArray(display)) {
    throw new TypeError("Expected display settings");
  }
  const nearest = image.locate(position).nearestStoredVoxel;
  if (!nearest) throw new RangeError("Selection outside the image");
  // A host decoder can reuse its coordinate buffers on the next locate() call.
  const xyz = copyPoint(nearest);
  const world = liveWorld(image, xyz);
  return snapshot(sourceRef(source), gridOf(image), xyz, world, frame, displayState({
    layout: "three", convention: "neurological", window: null, zoom: 1, ...display
  }));
}

/** Check decoded JSON independently of the host's image resolver. */
export function parseViewerState(input: unknown): ViewerState {
  const raw = fields(input, ["kind", "version", "source", "grid", "storedVoxel", "worldMM", "frame", "display"]);
  if (raw.kind !== "brainbrowser.viewer-state" || raw.version !== 1) {
    throw new TypeError("Unsupported viewer state kind or version");
  }
  const grid = parseGrid(raw.grid);
  const xyz = copyPoint(raw.storedVoxel);
  const world = raw.worldMM === null ? null : copyPoint(raw.worldMM);
  return snapshot(sourceRef(raw.source), grid, xyz, world, raw.frame, displayState(raw.display));
}

/** Validate before the host applies any cursor, frame or display changes. */
export function restoreViewerState(image: ScalarImage, source: SourceRef, input: unknown): ViewerState {
  const state = parseViewerState(input);
  const target = sourceRef(source);
  if (target.id !== state.source.id || target.revision !== state.source.revision) {
    throw new RangeError("Source or revision has changed");
  }
  const a = state.grid;
  const b = gridOf(image);
  if (a.frames !== b.frames || a.dimensions.some((n, i) => n !== b.dimensions[i]) ||
      a.form !== b.form || a.code !== b.code || a.units !== b.units ||
      a.affine?.some((row, i) => row.some((v, j) => v !== b.affine?.[i][j]))) {
    throw new RangeError("Image geometry or selected transform has changed");
  }
  // A host decoder's live coordinate mapping can differ from its metadata.
  checkWorld(state.worldMM, liveWorld(image, state.storedVoxel));
  return state;
}
