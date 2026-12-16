// SPDX-License-Identifier: AGPL-3.0-or-later
export type SpatialUnits = "m" | "mm" | "µm";
export type MatrixInput = readonly (readonly number[] | Float32Array | Float64Array)[];
type Row = readonly [number, number, number, number];
export type Matrix = readonly [Row, Row, Row, Row];
export type InvalidReason = "shape" | "nonfinite" | "non-affine" | "singular" |
  "ill-conditioned" | "nonfinite-inverse";
export type CheckedAffine =
  | { readonly valid: true; readonly reason: null; readonly matrix: Matrix; readonly inverse: Matrix }
  | { readonly valid: false; readonly reason: InvalidReason; readonly matrix: null; readonly inverse: null };

const lastRow = Object.freeze([0, 0, 0, 1] as const);

function invalid(reason: InvalidReason): CheckedAffine {
  return Object.freeze({ valid: false, reason, matrix: null, inverse: null });
}

function infinityNorm(rows: number[][]) {
  return Math.max(...rows.map(([x, y, z]) => Math.abs(x) + Math.abs(y) + Math.abs(z)));
}

// Return an immutable 4x4 affine and its inverse, or a diagnostic.
// Coordinates are column vectors. The final homogeneous row is optional.
export function validateAffine(rows: unknown): CheckedAffine {
  if (!Array.isArray(rows) || (rows.length !== 3 && rows.length !== 4)) {
    return invalid("shape");
  }
  const matrix: Row[] = [];
  for (const row of rows) {
    if (!(Array.isArray(row) || ArrayBuffer.isView(row)) || !("length" in row) || row.length !== 4) {
      return invalid("shape");
    }
    const copy = Array.from(row as ArrayLike<number>);
    if (!copy.every(Number.isFinite)) return invalid("nonfinite");
    matrix.push(Object.freeze(copy) as Row);
  }
  if (matrix.length === 3) matrix.push(lastRow);
  if (lastRow.some((v, n) => matrix[3][n] !== v)) return invalid("non-affine");

  // A uniform change of units must not change the conditioning decision.
  // Normalize the linear block before computing the adjugate and determinant.
  const linear = matrix.slice(0, 3).map(row => row.slice(0, 3));
  const scale = Math.max(...linear.flat().map(Math.abs));
  if (scale === 0) return invalid("singular");
  const normalized = linear.map(row => row.map(value => value / scale));
  const [[a, b, c], [d, e, f], [g, h, i]] = normalized;
  const adjugate = [
    [e * i - f * h, c * h - b * i, b * f - c * e],
    [f * g - d * i, a * i - c * g, c * d - a * f],
    [d * h - e * g, b * g - a * h, a * e - b * d]
  ];
  const det = a * adjugate[0][0] + b * adjugate[1][0] + c * adjugate[2][0];
  if (det === 0) return invalid("singular");
  const condition = infinityNorm(normalized) * infinityNorm(adjugate) / Math.abs(det);
  if (condition > 1e12) return invalid("ill-conditioned");

  // Invert [L | t] as [L^-1 | -L^-1 t]. A transpose would fail for shear.
  const inverse: Row[] = [];
  for (const row of adjugate) {
    const result = row.map(value => value / det / scale);
    result.push(result.reduce((sum, value, n) => sum - value * matrix[n][3], 0));
    if (!result.every(Number.isFinite)) return invalid("nonfinite-inverse");
    inverse.push(Object.freeze(result) as Row);
  }
  inverse.push(lastRow);
  return Object.freeze({
    valid: true, reason: null, matrix: Object.freeze(matrix) as Matrix, inverse: Object.freeze(inverse) as Matrix
  });
}

const factors = new Map([["m", 1000], ["mm", 1], ["µm", 0.001]]);

// Convert the output space only. The homogeneous row remains unchanged.
// Input is the matrix from validateAffine or null.
export function toMillimeters(matrix: Matrix | null, units: SpatialUnits | null): CheckedAffine | null {
  const factor = units && factors.get(units);
  if (!matrix || !factor) return null;
  return validateAffine(matrix.map((row, r) => r === 3 ? row : row.map(v => v * factor)));
}
