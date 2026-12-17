// SPDX-License-Identifier: AGPL-3.0-or-later
import { validateAffine, type Matrix } from "./affine.mjs";
import { checkedRegistration, mapRegisteredPoint, type Registration } from "./comparison.mjs";
import { checkedDeformation } from "./deformation.mjs";
import { captureFinding, parseFinding, plainText, verifyFinding, type Finding } from "./finding.mjs";
import { copyPoint } from "./sampling.mjs";
import type { ScalarImage } from "./scalar-image.mjs";
import { sourceRef, type SourceRef, type ViewerState } from "./viewer-state.mjs";
import { createVoxelGeometry } from "./voxel-geometry.mjs";

/** A static view. Restoring a flicker view selects a side without starting a timer. */
export interface PairedFindingView {
  readonly mode: "side-by-side" | "difference" | "checkerboard" | "flicker";
  readonly tileSize: number;
  readonly flickerSide: "a" | "b";
  readonly boundaries: boolean;
}

/** Dense registrations are references resolved by the host. No field data is embedded. */
export type SavedRegistration = "same-world" | { readonly aToB: Matrix } | { readonly deformation: SourceRef };

interface PairSettings {
  readonly from: "a" | "b";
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
  readonly registration: Registration;
  readonly a: ViewerState;
  readonly b: ViewerState;
  readonly note?: string;
}

export interface PairedFinding extends PairSettings {
  readonly registration: SavedRegistration;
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

function parseRegistration(input: unknown): SavedRegistration {
  if (input === "same-world") return input;
  if (input && typeof input === "object" && Object.hasOwn(input, "deformation")) {
    return Object.freeze({ deformation: sourceRef(fields(input, ["deformation"]).deformation) });
  }
  const affine = validateAffine(fields(input, ["aToB"]).aToB);
  if (!affine.valid) throw new RangeError("Expected an invertible A-to-B registration");
  return Object.freeze({ aToB: affine.matrix });
}

function registrationRef(input: Registration): SavedRegistration {
  if (input && typeof input === "object" && "deformation" in input) {
    const mapping = checkedDeformation(input);
    if (!mapping) throw new RangeError("Expected live deformation registration");
    return Object.freeze({ deformation: mapping.deformation });
  }
  return parseRegistration(input);
}

// Finding verification checks both sample values separately. Check their
// spatial relationship even if the wrong partner has the same intensity.
function checkAnchor(
  pair: PairedFinding, registration: Registration, live?: { a: ScalarImage; b: ScalarImage }
) {
  const { from } = pair;
  const to = from === "a" ? "b" : "a";
  const anchor = pair[from].state;
  const partner = pair[to].state;
  const mapping = checkedRegistration(registration);
  const world = live ? live[from].locate({ space: "storedVoxel", xyz: anchor.storedVoxel }).worldMM : anchor.worldMM;
  if (!world || !mapping) throw new RangeError("Unavailable registered anchor");
  const xyz = mapRegisteredPoint(mapping, from, live ? copyPoint(world) : world);
  if (typeof xyz === "string") throw new RangeError("Unavailable registered anchor: " + xyz);
  const target = live?.[to] ?? createVoxelGeometry(partner.grid.dimensions, partner.grid);
  const voxel = target.locate({ space: "worldMM", xyz }).nearestStoredVoxel;
  if (!voxel || !voxel.every((v, i) => v === partner.storedVoxel[i])) {
    throw new RangeError("Paired samples do not match the registered anchor");
  }
}

/** Validate decoded fields. A nonlinear partner requires live verification by the host. */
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
  if (!a.state.worldMM || !b.state.worldMM) throw new RangeError("Missing registered anchor geometry");
  if (view.mode === "difference" && (!commonUnits || !Number.isFinite(b.value - a.value))) {
    throw new RangeError("Difference view requires a finite difference in confirmed common units");
  }
  const pair: PairedFinding = Object.freeze({
    kind, version, a, b, from, registration, commonUnits, view, ...labelSource, note
  });
  if (registration === "same-world" || "aToB" in registration) {
    checkAnchor(pair, registration);
  }
  return pair;
}

/** Capture a pair only when the supplied partner is the mapped nearest sample. */
export function capturePairedFinding(
  a: ScalarImage, b: ScalarImage, options: PairedFindingOptions
): PairedFinding {
  const { note = "", registration, ...settings } = options;
  const pair = parsePairedFinding({
    ...settings, kind: "brainbrowser.paired-finding", version: 1,
    registration: registrationRef(registration),
    a: captureFinding(a, options.a.source, options.a),
    b: captureFinding(b, options.b.source, options.b),
    note
  });
  // The portable grid and the host can agree within the world tolerance
  // yet select different partners at a half voxel. Require both to replay.
  checkAnchor(pair, registration, { a, b });
  return pair;
}

// Matching at one landmark does not establish that two registrations agree.
function sameRegistration(left: SavedRegistration, right: SavedRegistration): boolean {
  if (left === "same-world" || right === "same-world") return left === right;
  if ("deformation" in left || "deformation" in right) {
    return "deformation" in left && "deformation" in right &&
      left.deformation.id === right.deformation.id && left.deformation.revision === right.deformation.revision;
  }
  return left.aToB.every((row, i) => row.every((value, j) => value === right.aToB[i][j]));
}

/** Check the host's registration and source revisions before reopening either side. */
export function verifyPairedFinding(
  a: ScalarImage, b: ScalarImage, expected: PairedFindingSources, input: unknown
): PairedFinding {
  const pair = parsePairedFinding(input);
  if (!sameRegistration(pair.registration, registrationRef(expected.registration))) {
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
  checkAnchor(pair, expected.registration, { a, b });
  return pair;
}
