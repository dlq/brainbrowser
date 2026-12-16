// SPDX-License-Identifier: AGPL-3.0-or-later
import type { NiftiGeometry } from "./nifti-volume.mjs";
import { parseViewerState, restoreViewerState, type SourceRef, type ViewerState } from "./viewer-state.mjs";

/** A portable observation. Hosts control source tokens, note contents and persistence. */
export interface Finding {
  readonly kind: "brainbrowser.finding";
  readonly version: 1;
  readonly state: ViewerState;
  readonly value: number;
  /** Plain text. Render as text, never as HTML. */
  readonly note: string;
}

export function plainText(note: unknown): string {
  if (typeof note !== "string" || note.length > 2048 || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(note)) {
    throw new TypeError("Expected a plain-text note of at most 2048 UTF-16 code units");
  }
  return note;
}

function finiteSample(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new RangeError("Finding requires a finite in-bounds voxel sample");
  }
  return value === 0 ? 0 : value; // JSON does not preserve negative zero.
}

function finding(state: ViewerState, value: number, note: string): Finding {
  return Object.freeze({ kind: "brainbrowser.finding", version: 1, state, value, note });
}

/** Sample the nearest voxel in the selected frame without moving the viewer. */
export function captureFinding(
  image: NiftiGeometry, source: SourceRef, state: ViewerState, note = ""
): Finding {
  const text = plainText(note);
  const snapshot = restoreViewerState(image, source, state);
  const sample = image.sample({ space: "storedVoxel", xyz: snapshot.storedVoxel }, snapshot.frame);
  return finding(snapshot, finiteSample(sample), text);
}

/** Validate decoded JSON and copy the snapshot. This does not verify the image. */
export function parseFinding(input: unknown): Finding {
  if (!input || typeof input !== "object" || Array.isArray(input) ||
      Reflect.ownKeys(input).length !== 5 ||
      !["kind", "version", "state", "value", "note"].every(key => Object.hasOwn(input, key))) {
    throw new TypeError("Invalid finding fields");
  }
  const { kind, version, state, value, note } = input as Record<string, unknown>;
  if (kind !== "brainbrowser.finding" || version !== 1) {
    throw new TypeError("Unsupported finding kind or version");
  }
  return finding(parseViewerState(state), finiteSample(value), plainText(note));
}

/** Revalidate identity, geometry and scalar against the current image before reopening. */
export function verifyFinding(image: NiftiGeometry, source: SourceRef, input: unknown): Finding {
  const saved = parseFinding(input);
  const current = captureFinding(image, source, saved.state, saved.note);
  if (current.value !== saved.value) throw new RangeError("Finding voxel value has changed");
  return current;
}
