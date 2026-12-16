// SPDX-License-Identifier: AGPL-3.0-or-later
import { validateAffine } from "./affine.mjs";
import { createComparison, type ComparisonVolume, type Registration } from "./comparison.mjs";
import { captureFinding, parseFinding, plainText, verifyFinding, type Finding } from "./finding.mjs";
import type { NiftiGeometry } from "./nifti-volume.mjs";
import { sourceRef, type SourceRef, type ViewerState } from "./viewer-state.mjs";
import { createVoxelGeometry } from "./voxel-geometry.mjs";

/** A static view. Restoring a flicker view selects a side without starting a timer. */
export interface PairedFindingView {
  readonly mode: "side-by-side" | "difference" | "checkerboard" | "flicker";
  readonly tileSize: number;
  readonly flickerSide: "a" | "b";
  readonly boundaries: boolean;
}

interface PairSettings {
  readonly from: "a" | "b";
  readonly registration: Registration;
  readonly commonUnits: boolean;
  readonly view: PairedFindingView;
  /** Required only for boundaries. */
  readonly segmentation?: SourceRef;
}

/** Trusted host context, obtained independently of the saved record. */
export interface PairedFindingSources {
  readonly a: SourceRef;
  readonly b: SourceRef;
  readonly registration: Registration;
  readonly commonUnits: boolean;
  /** Required for a boundary overlay. Ignored when boundaries are hidden. */
  readonly segmentation?: SourceRef;
}

export interface PairedFindingOptions extends PairSettings {
  readonly a: ViewerState;
  readonly b: ViewerState;
  readonly note?: string;
}

export interface PairedFinding extends PairSettings {
  readonly kind: "brainbrowser.paired-finding";
  readonly version: 1;
  readonly a: Finding;
  readonly b: Finding;
  readonly note: string;
}

function fields(input: unknown, keys: string[]): Record<string, unknown> {
  if (!input || typeof input !== "object" || Array.isArray(input) ||
      Reflect.ownKeys(input).length !== keys.length || !keys.every(key => Object.hasOwn(input, key))) {
    throw new TypeError("Invalid paired finding fields");
  }
  return input as Record<string, unknown>;
}

function parseView(input: unknown): PairedFindingView {
  const { mode, tileSize, flickerSide, boundaries } = fields(input, ["mode", "tileSize", "flickerSide", "boundaries"]);
  if ((mode !== "side-by-side" && mode !== "difference" && mode !== "checkerboard" && mode !== "flicker") ||
      typeof tileSize !== "number" || !Number.isInteger(tileSize) || tileSize < 1 || tileSize > 4096 ||
      (flickerSide !== "a" && flickerSide !== "b") || typeof boundaries !== "boolean") {
    throw new RangeError("Invalid paired finding view");
  }
  return Object.freeze({ mode, tileSize, flickerSide, boundaries });
}

function parseRegistration(input: unknown): Registration {
  if (input === "same-world") return input;
  const affine = validateAffine(fields(input, ["aToB"]).aToB);
  if (!affine.valid) throw new RangeError("Expected an invertible A-to-B registration");
  return Object.freeze({ aToB: affine.matrix });
}

// A decoded finding provides just one known sample. This lets the comparison
// engine validate the mapping before the host fetches either source image.
function singleSample({ state, value }: Finding): ComparisonVolume {
  return {
    ...createVoxelGeometry(state.grid.dimensions, state.grid),
    frames: state.grid.frames,
    sample({ xyz }, frame) {
      return frame === state.frame && xyz.every((x, i) => x === state.storedVoxel[i]) ? value : null;
    }
  };
}

/** Validate a decoded record, including the nearest partner of the snapped anchor. */
export function parsePairedFinding(input: unknown): PairedFinding {
  const keys = ["kind", "version", "a", "b", "from", "registration", "commonUnits", "view", "note"];
  if (input && typeof input === "object" && Object.hasOwn(input, "segmentation")) keys.push("segmentation");
  const raw = fields(input, keys);
  const { kind, version, from, commonUnits } = raw;
  if (kind !== "brainbrowser.paired-finding" || version !== 1 ||
      (from !== "a" && from !== "b") || typeof commonUnits !== "boolean") {
    throw new TypeError("Invalid paired finding settings");
  }
  const note = plainText(raw.note);
  const view = parseView(raw.view);
  if (view.boundaries !== Object.hasOwn(raw, "segmentation")) {
    throw new TypeError("Segmentation source required only for boundaries");
  }
  const labelSource = view.boundaries ? { segmentation: sourceRef(raw.segmentation) } : {};
  const registration = parseRegistration(raw.registration);
  const a = parseFinding(raw.a);
  const b = parseFinding(raw.b);
  if (a.note || b.note) throw new TypeError("Use the shared note for a paired finding");
  const anchor = from === "a" ? a.state : b.state;
  const result = createComparison(singleSample(a), singleSample(b), { registration, commonUnits }).probe({
    from, position: { space: "storedVoxel", xyz: anchor.storedVoxel },
    frameA: a.state.frame, frameB: b.state.frame
  });
  if (!result.linked || result.a.value === null || result.b.value === null) {
    throw new RangeError("Paired samples do not match the registered anchor");
  }
  if (view.mode === "difference" && result.difference === null) {
    throw new RangeError("Difference view requires a finite difference in confirmed common units");
  }
  return Object.freeze({ kind, version, a, b, from, registration, commonUnits, view, ...labelSource, note });
}

/** Capture a pair only when the supplied partner is the mapped nearest sample. */
export function capturePairedFinding(
  a: NiftiGeometry, b: NiftiGeometry, options: PairedFindingOptions
): PairedFinding {
  const { note = "", ...settings } = options;
  return parsePairedFinding({
    ...settings, kind: "brainbrowser.paired-finding", version: 1,
    a: captureFinding(a, options.a.source, options.a),
    b: captureFinding(b, options.b.source, options.b),
    note
  });
}

// Matching at one landmark does not establish that two registrations agree.
function sameRegistration(left: Registration, right: Registration): boolean {
  if (left === "same-world" || right === "same-world") return left === right;
  return left.aToB.every((row, i) => row.every((value, j) => value === right.aToB[i][j]));
}

/** Check the host's registration and source revisions before reopening either side. */
export function verifyPairedFinding(
  a: NiftiGeometry, b: NiftiGeometry, expected: PairedFindingSources, input: unknown
): PairedFinding {
  const pair = parsePairedFinding(input);
  if (!sameRegistration(pair.registration, parseRegistration(expected.registration))) {
    throw new RangeError("Registration has changed");
  }
  if (pair.commonUnits !== expected.commonUnits) {
    throw new RangeError("Common units confirmation has changed");
  }
  if (pair.segmentation) {
    const current = expected.segmentation && sourceRef(expected.segmentation);
    if (!current || pair.segmentation.id !== current.id || pair.segmentation.revision !== current.revision) {
      throw new RangeError("Segmentation source or revision has changed");
    }
  }
  verifyFinding(a, expected.a, pair.a);
  verifyFinding(b, expected.b, pair.b);
  return pair;
}
