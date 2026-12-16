// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import test from "node:test";
import { createDisplacementField } from "../build/geometry/deformation.mjs";

const identity = [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0]];

test("world vectors on an anisotropic, sheared, permuted grid interpolate all three components", () => {
  // x = 10 - 2j + k/2, y = 20 + 3i, z = 30 + 4k.
  const affineMM = [[0, -2, .5, 10], [3, 0, 0, 20], [0, 0, 4, 30]];
  const vectorsMM = new Float64Array(24);
  for (let k = 0; k <= 1; k++) {
    for (let j = 0; j <= 1; j++) {
      for (let i = 0; i <= 1; i++) {
        vectorsMM.set([8 * i * j * k, -2 * i * k, 3 * j * k], 3 * (i + 2 * j + 4 * k));
      }
    }
  }
  const dimensions = [2, 2, 2];
  const field = createDisplacementField({ dimensions, affineMM, vectorsMM });
  dimensions[0] = 1;
  affineMM[0][3] = 0;
  vectorsMM.fill(99);
  assert.ok(Object.isFrozen(field) && Object.isFrozen(field.affineMM[0]) && Object.isFrozen(field.dimensions));
  // Grid location (1/4, 1/2, 3/4) has world displacement (3/4, -3/8, 9/8).
  assert.deepEqual(field.map([9.375, 20.75, 33]), [10.125, 20.375, 34.125]);
  assert.deepEqual(field.map([8.5, 23, 34]), [16.5, 21, 37]);
  assert.deepEqual(field.map([10, 20, 30]), [10, 20, 30]);
  assert.equal(field.map([10, 19.99, 30]), null);
});

test("no extrapolation, mask renormalization or contamination by zero-weight neighbours", () => {
  const valid = Uint8Array.of(1, 0, 1);
  const field = createDisplacementField({
    dimensions: [3, 1, 1], affineMM: identity, valid,
    vectorsMM: Float32Array.of(-1, 1, 2, 99, 99, 99, 2, 0, 0)
  });
  valid.fill(1);
  assert.deepEqual(field.map([0, 0, 0]), [-1, 1, 2]);
  assert.deepEqual(field.map([2, 0, 0]), [4, 0, 0]);
  for (const point of [[1, 0, 0], [.2, 0, 0], [1.99, 0, 0], [2.01, 0, 0], [-.01, 0, 0],
    [0, .01, 0], [0, 0, NaN], [Infinity, 0, 0], [0, 0]]) {
    assert.equal(field.map(point), null);
  }
});

test("invalid grids, displacement arrays and masks are rejected before mapping", () => {
  const input = { dimensions: [1, 1, 1], affineMM: identity, vectorsMM: new Float32Array(3) };
  for (const patch of [
    { dimensions: [1, 1] }, { dimensions: [1, 1, 0] }, { dimensions: [1, 1, .5] },
    { dimensions: [Number.MAX_SAFE_INTEGER, 3, 1] }, { affineMM: null },
    { affineMM: [identity[0], identity[0], identity[2]] },
    { vectorsMM: new Float32Array(4) }, { vectorsMM: new Int16Array(3) },
    { vectorsMM: Float64Array.of(1, Infinity, 3) }, { vectorsMM: Float32Array.of(NaN, 0, 3) },
    { valid: new Uint8Array(2) }, { valid: Uint8Array.of(2) }, { valid: [1] }
  ]) {
    assert.throws(() => createDisplacementField({ ...input, ...patch }), RangeError);
  }
});

test("a finite vector and finite point with overflowing sum are unsupported", () => {
  const field = createDisplacementField({
    dimensions: [1, 1, 1], affineMM: [[1, 0, 0, Number.MAX_VALUE], identity[1], identity[2]],
    vectorsMM: Float64Array.of(Number.MAX_VALUE, 0, 0)
  });
  assert.equal(field.map([Number.MAX_VALUE, 0, 0]), null);
});
