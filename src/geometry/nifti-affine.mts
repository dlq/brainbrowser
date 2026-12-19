// SPDX-License-Identifier: AGPL-3.0-or-later
import { validateAffine, toMillimeters } from "./affine.mjs";
import type { InvalidReason, Matrix, MatrixInput, SpatialUnits } from "./affine.mjs";

type FormName = "sform" | "qform";
interface Form {
  code: number;
  matrix?: MatrixInput;
}
interface CheckedForm {
  readonly code: number;
  readonly valid: boolean;
  readonly reason: InvalidReason | "missing" | "unsupported-code" | null;
  readonly matrix: Matrix | null;
}
export interface NiftiTransform {
  readonly sform: CheckedForm;
  readonly qform: CheckedForm;
  readonly units: SpatialUnits | null;
  readonly conflict: boolean | null;
  readonly selected: FormName | null;
  readonly affine: Matrix | null;
  readonly affineMM: Matrix | null;
  readonly inverseMM: Matrix | null;
  readonly diagnostics: readonly string[];
}

const spatialUnits = [null, "m", "mm", "µm"] as const;

function inspectForm(form?: Form): CheckedForm {
  const code = form?.code ?? 0;
  if (!Number.isInteger(code) || code < 1 || code > 5) {
    const reason = code === 0 ? "missing" : "unsupported-code";
    return Object.freeze({ code, valid: false, reason, matrix: null });
  }
  const { valid, reason, matrix } = validateAffine(form?.matrix);
  return Object.freeze({ code, valid, reason, matrix });
}

// A matrix can legitimately describe a different space from the other form.
// Compare the numbers separately from the coordinate system codes.
function differ(left: Matrix, right: Matrix) {
  return left.some((row, r) =>
    row.some((x, c) => {
      const y = right[r][c];
      return Math.abs(x - y) > 1e-6 + 1e-6 * Math.max(Math.abs(x), Math.abs(y));
    })
  );
}

// Both forms must already be decoded into stored-voxel-to-world matrices.
// Explicit requests never fall back to another coordinate system.
export function selectNiftiAffine(
  header: { sform?: Form; qform?: Form; xyztUnits?: number },
  preference: "auto" | FormName = "auto"
): NiftiTransform {
  if (!["auto", "sform", "qform"].includes(preference)) {
    throw new RangeError("Expected auto, sform or qform");
  }
  const sform = inspectForm(header.sform);
  const qform = inspectForm(header.qform);
  const { xyztUnits = 0 } = header;
  const spatial = Number.isInteger(xyztUnits) && xyztUnits >= 0 && xyztUnits <= 255 ? xyztUnits & 7 : 0;
  const units = spatialUnits[spatial] ?? null;
  const sformMM = toMillimeters(sform.matrix, units);
  const qformMM = toMillimeters(qform.matrix, units);
  const diagnostics = [];
  const fallback = preference === "auto" && !sform.valid && qform.valid;
  const choice = preference === "auto" ? (fallback ? "qform" : "sform") : preference;
  const form = choice === "sform" ? sform : qform;
  const world = choice === "sform" ? sformMM : qformMM;
  let conflict = null;
  if (sform.matrix && qform.matrix) {
    conflict =
      sformMM?.valid && qformMM?.valid ? differ(sformMM.matrix, qformMM.matrix) : differ(sform.matrix, qform.matrix);
  }
  if (fallback && sform.code !== 0) diagnostics.push("fallback-qform");
  if (conflict !== null && sform.code !== qform.code) diagnostics.push("different-spaces");
  if (conflict) diagnostics.push("different-matrices");
  if (!form.valid) diagnostics.push("no-valid-selection");
  if (!units) diagnostics.push("unknown-units");
  if (world && !world.valid) diagnostics.push("invalid-mm-transform");
  return Object.freeze({
    sform,
    qform,
    units,
    conflict,
    selected: form.valid ? choice : null,
    affine: form.matrix,
    affineMM: world?.matrix ?? null,
    inverseMM: world?.inverse ?? null,
    diagnostics: Object.freeze(diagnostics)
  });
}
