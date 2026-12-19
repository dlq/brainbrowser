// SPDX-License-Identifier: AGPL-3.0-or-later
export type SpatialUnits = "m" | "mm" | "µm";
export type MatrixInput = readonly (readonly number[] | Float32Array | Float64Array)[];
type Row = readonly [number, number, number, number];
export type Matrix = readonly [Row, Row, Row, Row];
export type InvalidReason = "shape" | "nonfinite" | "non-affine" | "singular" | "ill-conditioned" | "nonfinite-inverse";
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

  // Scale by a power of two to keep the significands intact. A change
  // of spatial units must not affect the conditioning decision.
  const linear = matrix.slice(0, 3).map(row => row.slice(0, 3));
  const largest = Math.max(...linear.flat().map(Math.abs));
  if (largest === 0) return invalid("singular");
  const scale = 2 ** Math.min(1023, Math.floor(Math.log2(largest)));
  const normalized = linear.map(row => row.map(value => value / scale));
  // Reduce [L | I] to [I | L^-1] with partial pivoting. A cofactor
  // expansion can lose both the determinant and the condition estimate
  // to cancellation when the three measured directions nearly coincide.
  const augmented = normalized.map((row, i) => [...row, Number(i === 0), Number(i === 1), Number(i === 2)]);
  for (let c = 0; c < 3; c++) {
    let pivot = c;
    for (let r = c + 1; r < 3; r++) {
      if (Math.abs(augmented[r][c]) > Math.abs(augmented[pivot][c])) pivot = r;
    }
    [augmented[c], augmented[pivot]] = [augmented[pivot], augmented[c]];
    const divisor = augmented[c][c];
    if (divisor === 0) return invalid("singular");
    for (let j = c; j < 6; j++) augmented[c][j] /= divisor;
    for (let r = 0; r < 3; r++) {
      if (r === c) continue;
      const factor = augmented[r][c];
      for (let j = c; j < 6; j++) augmented[r][j] -= factor * augmented[c][j];
    }
  }
  const inverseBlock = augmented.map(row => row.slice(3));
  const condition = infinityNorm(normalized) * infinityNorm(inverseBlock);
  if (!Number.isFinite(condition) || condition > 1e12) return invalid("ill-conditioned");

  // Invert [L | t] as [L^-1 | -L^-1 t]. A transpose would fail for shear.
  const inverse: Row[] = [];
  for (const row of inverseBlock) {
    const result = row.map(value => value / scale);
    result.push(result.reduce((sum, value, n) => sum - value * matrix[n][3], 0));
    if (!result.every(Number.isFinite)) return invalid("nonfinite-inverse");
    inverse.push(Object.freeze(result) as Row);
  }
  inverse.push(lastRow);
  return Object.freeze({
    valid: true,
    reason: null,
    matrix: Object.freeze(matrix) as Matrix,
    inverse: Object.freeze(inverse) as Matrix
  });
}

const factors = new Map([
  ["m", 1000],
  ["mm", 1],
  ["µm", 0.001]
]);

// Convert the output space only. The homogeneous row remains unchanged.
// Input is the matrix from validateAffine or null.
export function toMillimeters(matrix: Matrix | null, units: SpatialUnits | null): CheckedAffine | null {
  const factor = units && factors.get(units);
  if (!matrix || !factor) return null;
  return validateAffine(matrix.map((row, r) => (r === 3 ? row : row.map(v => v * factor))));
}
