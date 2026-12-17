// SPDX-License-Identifier: AGPL-3.0-or-later
import test from "node:test";
import assert from "node:assert/strict";
import { validateAffine, toMillimeters } from "../build/geometry/affine.mjs";
import { selectNiftiAffine } from "../build/geometry/nifti-affine.mjs";

const rows = [[2, 0, 0, -32], [0, 2.5, 0, -50], [0, 0, 3, -36]];
const matrix = [...rows, [0, 0, 0, 1]];
const sform = { code: 2, matrix: rows };
const qform = { code: 1, matrix: [[-2, 0, 0, -32], ...matrix.slice(1)] };

function transform(matrix, point) {
  return matrix.slice(0, 3).map(([x, y, z, t]) =>
    x * point[0] + y * point[1] + z * point[2] + t);
}

test("sform-only accepts 3x4 rows and retains source units", () => {
  const result = selectNiftiAffine({ sform, xyztUnits: 10 });
  assert.equal(result.selected, "sform");
  assert.equal(result.units, "mm");
  assert.deepEqual(result.affine, matrix);
  assert.deepEqual(result.affineMM, matrix);
  assert.equal(result.qform.reason, "missing");
  assert.equal(result.conflict, null);
  assert.deepEqual(result.diagnostics, []);
});

test("qform-only keeps the reflected axis and exact physical location", () => {
  const result = selectNiftiAffine({ qform, xyztUnits: 2 });
  assert.equal(result.selected, "qform");
  assert.deepEqual(transform(result.affineMM, [9, 17, 8]), [-50, -7.5, -12]);
  assert.deepEqual(transform(result.inverseMM, [-50, -7.5, -12]), [9, 17, 8]);
  assert.deepEqual(result.diagnostics, []);
});

test("both forms remain inspectable under automatic or explicit selection", () => {
  const header = { sform, qform, xyztUnits: 2 };
  const result = selectNiftiAffine(header);
  assert.equal(result.selected, "sform");
  assert.equal(result.conflict, true);
  assert.deepEqual(result.qform.matrix, qform.matrix);
  assert.deepEqual(result.diagnostics, ["different-spaces", "different-matrices"]);
  assert.deepEqual(selectNiftiAffine(header, "qform").affine, qform.matrix);
  assert.deepEqual(selectNiftiAffine(header, "sform").affine, matrix);
  assert.throws(() => selectNiftiAffine(header, "unknown"), RangeError);
});

test("matrix disagreement is independent of space codes and numerical noise", () => {
  const select = (code, z) => selectNiftiAffine({
    sform, xyztUnits: 2,
    qform: { code, matrix: [rows[0], rows[1], [0, 0, 3, z]] }
  });
  assert.deepEqual(select(1, -36).diagnostics, ["different-spaces"]);
  assert.equal(select(2, -36 + 1e-7).conflict, false);
  assert.deepEqual(select(2, -35).diagnostics, ["different-matrices"]);
});

test("missing and unsupported codes cannot authorize a transform", () => {
  for (const code of [0, -1, 6, 1.5, "1"]) {
    const result = selectNiftiAffine({ sform: { code, matrix }, xyztUnits: 2 });
    assert.equal(result.sform.reason, code === 0 ? "missing" : "unsupported-code");
    assert.equal(result.selected, null);
    assert.equal(result.affine, null);
    assert.equal(result.affineMM, null);
    assert.equal(result.inverseMM, null);
    assert.deepEqual(result.diagnostics, ["no-valid-selection"]);
  }
  assert.equal(selectNiftiAffine({}).selected, null);
});

test("invalid sform falls back to valid qform only when automatic", () => {
  const singular = [rows[0], rows[1], rows[0]];
  const header = { sform: { code: 1, matrix: singular }, qform, xyztUnits: 2 };
  const result = selectNiftiAffine(header);
  assert.equal(result.sform.reason, "singular");
  assert.equal(result.selected, "qform");
  assert.deepEqual(result.diagnostics, ["fallback-qform"]);
  const strict = selectNiftiAffine(header, "sform");
  assert.equal(strict.selected, null);
  assert.equal(strict.affineMM, null);
  assert.equal(selectNiftiAffine({ sform }, "qform").affine, null);
});

test("missing, invalid or unsupported units disable physical navigation", () => {
  for (const xyztUnits of [undefined, 0, 4, 8, -6, 258, 2.5]) {
    const result = selectNiftiAffine({ sform, xyztUnits });
    assert.deepEqual(result.affine, matrix);
    assert.equal(result.units, null);
    assert.equal(result.affineMM, null);
    assert.equal(result.inverseMM, null);
    assert.deepEqual(result.diagnostics, ["unknown-units"]);
  }
});

test("spatial units scale linear and translation terms while ignoring time bits", () => {
  for (const [xyztUnits, units, scale] of [[9, "m", 1000], [19, "µm", 0.001]]) {
    const result = selectNiftiAffine({ sform, xyztUnits });
    assert.equal(result.units, units);
    assert.deepEqual(result.affine, matrix);
    assert.deepEqual(result.affineMM[0], [2 * scale, 0, 0, -32 * scale]);
    assert.deepEqual(result.affineMM[3], [0, 0, 0, 1]);
    transform(result.inverseMM, [-14, -7.5, -12].map(v => v * scale))
      .forEach((v, i) => assert.ok(Math.abs(v - [9, 17, 8][i]) < 1e-10));
  }
});

test("inverse handles shear and permutation without snapping fractional points", () => {
  const shear = [[0, -2, 1, 10], [2, 0, 0, 20], [0, 0, 4, 30]];
  const result = validateAffine(shear.map(row => Float64Array.from(row)));
  assert.deepEqual(transform(result.matrix, [1.5, 2, 3]), [9, 23, 42]);
  assert.deepEqual(transform(result.inverse, [9, 23, 42]), [1.5, 2, 3]);
});

test("invalid transforms are diagnosed before use", () => {
  for (const [input, reason] of [
    [undefined, "shape"], [rows.slice(0, 2), "shape"], [new Array(3), "shape"],
    [[...rows, [0, 1, 0, 1]], "non-affine"],
    [[[Infinity, 0, 0, 0], rows[1], rows[2]], "nonfinite"],
    [[[1, 0, 0, NaN], rows[1], rows[2]], "nonfinite"],
    [[[1e-14, 0, 0, 0], rows[1], rows[2]], "ill-conditioned"]
  ]) {
    const result = validateAffine(input);
    assert.deepEqual(result, { valid: false, reason, matrix: null, inverse: null });
  }
});

test("conditioning ignores absolute scale but rejects unrepresentable inverses", () => {
  const uniform = scale => [[scale, 0, 0, 0], [0, scale, 0, 0], [0, 0, scale, 0]];
  for (const scale of [1e-150, 1e150]) assert.ok(validateAffine(uniform(scale)).valid);
  assert.equal(validateAffine(uniform(Number.MIN_VALUE)).reason, "nonfinite-inverse");
  const overflow = selectNiftiAffine({ sform: { code: 1, matrix: uniform(1e307) }, xyztUnits: 1 });
  assert.equal(overflow.affineMM, null);
  assert.deepEqual(overflow.diagnostics, ["invalid-mm-transform"]);
});

test("nearly parallel rows retain distinct coordinates when the grid has full rank", () => {
  const step = 2 ** -20;
  const rows = [[1, 1, 1, 0], [1, 1 + step, 1 + 2 * step, 0], [1, 1 + 2 * step, 1 + 5 * step, 0]];
  for (const scale of [2 ** -500, 1, 2 ** 500]) {
    const grid = rows.map(row => row.map(v => v * scale));
    const result = validateAffine(grid);
    assert.equal(result.valid, true);
    const point = [100, 2048, 512];
    const recovered = transform(result.inverse, transform(grid, point));
    recovered.forEach((v, i) => assert.ok(Math.abs(v - point[i]) < 1e-5, String(recovered)));
  }
});

test("geometry snapshots are independent of inputs and immutable", () => {
  const copy = rows.map(row => [...row]);
  const result = selectNiftiAffine({ sform: { code: 1, matrix: copy }, xyztUnits: 2 });
  copy[0][0] = 123;
  assert.equal(result.affine[0][0], 2);
  assert.throws(() => { result.affineMM[0][0] = 456; }, TypeError);
  assert.throws(() => { result.inverseMM[0] = []; }, TypeError);
});

test("host matrices share the same conversion and unit checks", () => {
  const checked = validateAffine(rows);
  assert.equal(toMillimeters(checked.matrix, null), null);
  assert.equal(toMillimeters(null, "mm"), null);
  assert.equal(toMillimeters(checked.matrix, "inch"), null);
  assert.deepEqual(toMillimeters(checked.matrix, "m").matrix[0], [2000, 0, 0, -32000]);
  assert.deepEqual(toMillimeters(checked.matrix, "µm").matrix[0], [0.002, 0, 0, -0.032]);
});
