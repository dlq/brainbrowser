// SPDX-License-Identifier: AGPL-3.0-or-later
import { createComparison, type ComparisonReadout, type ComparisonVolume, type Registration } from "./comparison.mjs";
import type { Point, Position } from "./voxel-geometry.mjs";

export interface ContrastParameter {
  readonly name: string;
  readonly value: number;
  readonly unit: string;
}

export interface ContrastEntry {
  readonly id: string;
  readonly label: string;
  readonly volume: ComparisonVolume | null;
  readonly frame: number;
  /** Reference world to this volume's world, supplied explicitly by the host. */
  readonly registration: Registration | null;
  readonly parameters?: readonly ContrastParameter[];
}

export interface ContrastReadout extends ComparisonReadout {
  readonly id: string;
  readonly label: string;
  readonly parameters: readonly ContrastParameter[];
}

function text(value: string): string {
  if (typeof value !== "string" || !value.trim()) throw new TypeError("Expected a nonempty label or identifier");
  return value;
}

/** Sample a fixed reference point across variants. Keep input order and
 * retain a row with the reason for each unavailable measurement. */
export function inspectContrasts(
  reference: ComparisonVolume,
  position: Position,
  entries: readonly ContrastEntry[]
): readonly ContrastReadout[] {
  const ids = new Set<string>();
  return Object.freeze(
    entries.map(({ id, label, volume, frame, registration, parameters = [] }) => {
      if (ids.has(id)) throw new RangeError("Duplicate contrast identifier");
      ids.add(text(id));
      const metadata = parameters.map(({ name, value, unit }) => {
        if (!Number.isFinite(value)) throw new RangeError("Expected a finite contrast parameter");
        return Object.freeze({ name: text(name), value, unit: text(unit) });
      });
      const { b } = createComparison(reference, volume, { registration }).probe({
        from: "a",
        position,
        frameA: 0,
        frameB: frame
      });
      return Object.freeze({ ...b, id, label: text(label), parameters: Object.freeze(metadata) });
    })
  );
}

export interface DiffusionInput {
  readonly frame: number;
  /** Diffusion weighting in s/mm². */
  readonly bValue: number;
  readonly gradient: Point;
  /** A row-level declaration, if supplied, must agree with the table. */
  readonly space?: string;
}

export interface DiffusionFrame extends DiffusionInput {
  /** Index in the original acquisition, retained through each reordering. */
  readonly sourceFrame: number;
  readonly space: string;
}

/** Three rows mapping source direction components into target components. */
export type Rotation = readonly [Point, Point, Point];

/** One source-to-target rotation for each original acquisition frame, including baselines. */
export interface DiffusionMotion {
  readonly sourceSpace: string;
  readonly targetSpace: string;
  readonly rotations: readonly { readonly sourceFrame: number; readonly rotation: Rotation }[];
}

function dot(a: Point, b: Point) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function vector(input: Point): Point {
  if (input?.length !== 3 || !Array.from(input).every(Number.isFinite)) {
    throw new TypeError("Expected three finite direction components");
  }
  return Object.freeze([input[0], input[1], input[2]] as const);
}

function claimIndex(index: number, seen: Set<number>, frames: number) {
  if (!Number.isSafeInteger(index) || index < 0 || index >= frames || seen.has(index)) {
    throw new RangeError("Expected each frame index exactly once");
  }
  seen.add(index);
}

function checkGradient({ bValue, gradient }: DiffusionInput) {
  if (!Number.isFinite(bValue) || bValue < 0) throw new RangeError("Invalid diffusion b-value");
  const direction = vector(gradient);
  const norm = Math.hypot(...direction);
  if (bValue === 0 ? norm !== 0 : Math.abs(norm - 1) > 1e-4) {
    throw new RangeError("Expected zero gradient for b=0 or a unit direction for b>0");
  }
  return direction;
}

/** Validate a host-supplied table, indexing rows by frame rather than input order. */
export function diffusionTable(
  frames: number,
  rows: readonly DiffusionInput[],
  space: string
): readonly DiffusionFrame[] {
  text(space);
  if (!Number.isSafeInteger(frames) || frames < 1 || rows.length !== frames) {
    throw new RangeError("Expected one diffusion row per frame");
  }
  const seen = new Set<number>();
  const table: DiffusionFrame[] = [];
  for (const row of rows) {
    const { frame, bValue } = row;
    claimIndex(frame, seen, frames);
    if ("space" in row && row.space !== space) throw new RangeError("Inconsistent gradient space");
    const gradient = checkGradient(row);
    table[frame] = Object.freeze({ frame, sourceFrame: frame, bValue, gradient, space });
  }
  return Object.freeze(table);
}

function checkedTable(table: readonly DiffusionFrame[]) {
  if (!table.length) throw new RangeError("Expected a diffusion table");
  const space = text(table[0].space);
  const sources = new Set<number>();
  return Array.from(table, (row, frame) => {
    if (row.frame !== frame || row.space !== space) throw new RangeError("Inconsistent diffusion table");
    claimIndex(row.sourceFrame, sources, table.length);
    return { frame, sourceFrame: row.sourceFrame, space, bValue: row.bValue, gradient: checkGradient(row) };
  });
}

/** Output frame i reads input frame sourceFrames[i]. Use the same permutation for image data. */
export function reorderDiffusion(
  table: readonly DiffusionFrame[],
  sourceFrames: readonly number[]
): readonly DiffusionFrame[] {
  const checked = checkedTable(table);
  if (sourceFrames.length !== table.length) throw new RangeError("Diffusion frame count mismatch");
  const seen = new Set<number>();
  return Object.freeze(
    Array.from(sourceFrames, (index, frame) => {
      claimIndex(index, seen, table.length);
      return Object.freeze({ ...checked[index], frame });
    })
  );
}

function checkedRotation(rotation: Rotation): Rotation {
  if (rotation?.length !== 3) throw new TypeError("Expected a 3 × 3 rotation");
  const [x, y, z] = Array.from(rotation, vector);
  const cross: Point = [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]];
  if (
    [x, y, z].some(row => Math.abs(dot(row, row) - 1) > 1e-6) ||
    Math.abs(dot(x, y)) > 1e-6 ||
    Math.abs(dot(y, z)) > 1e-6 ||
    Math.abs(dot(z, x)) > 1e-6 ||
    Math.abs(dot(cross, z) - 1) > 1e-6
  ) {
    throw new RangeError("Expected an orthonormal rotation with determinant +1");
  }
  return [x, y, z];
}

function rotateFrame(row: DiffusionFrame, [x, y, z]: Rotation, space: string) {
  const g = row.gradient;
  // Input and rotation tolerances can accumulate. Keep the result valid
  // for subsequent rotations and reordering without changing b-values.
  const a = dot(x, g),
    b = dot(y, g),
    c = dot(z, g);
  const length = Math.hypot(a, b, c);
  const gradient = row.bValue === 0 ? g : vector([a / length, b / length, c / length]);
  return Object.freeze({ ...row, gradient, space });
}

/** Apply one explicit proper rotation to all gradient directions. */
export function rotateDiffusion(
  table: readonly DiffusionFrame[],
  rotation: Rotation,
  targetSpace: string
): readonly DiffusionFrame[] {
  const matrix = checkedRotation(rotation);
  text(targetSpace);
  return Object.freeze(checkedTable(table).map(row => rotateFrame(row, matrix, targetSpace)));
}

/** Match a host's motion rotations by original frame ID, even after reordering. */
export function rotateDiffusionByFrame(
  table: readonly DiffusionFrame[],
  { sourceSpace, targetSpace, rotations }: DiffusionMotion
): readonly DiffusionFrame[] {
  const checked = checkedTable(table);
  if (text(sourceSpace) !== checked[0].space) throw new RangeError("Unexpected motion source space");
  text(targetSpace);
  if (rotations.length !== checked.length) throw new RangeError("Expected one rotation per diffusion frame");
  const bySource: Rotation[] = [];
  const seen = new Set<number>();
  for (const { sourceFrame, rotation } of rotations) {
    claimIndex(sourceFrame, seen, checked.length);
    bySource[sourceFrame] = checkedRotation(rotation);
  }
  return Object.freeze(checked.map(row => rotateFrame(row, bySource[row.sourceFrame], targetSpace)));
}
