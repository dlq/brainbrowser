// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import test from "node:test";
import { validateShapeBuffers } from "../build/viewer/surface-input.mjs";
import { createLineSegments, createSurface } from "../build/viewer/surface.mjs";

const vertices = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]);
const colors = new Float32Array([0, 0.5, 1, 1]);

test("surface input validation borrows the exact signed index range and original arrays", () => {
  const backing = new Int32Array([-1, 2, 0, 1, -1]);
  const indices = backing.subarray(1, 4);
  const result = validateShapeBuffers(vertices, indices, colors, 3);
  assert.strictEqual(result.vertices, vertices);
  assert.strictEqual(result.colors, colors);
  assert.ok(result.indices instanceof Uint32Array);
  assert.strictEqual(result.indices.buffer, backing.buffer);
  assert.equal(result.indices.byteOffset, indices.byteOffset);
  assert.equal(result.indices.byteLength, indices.byteLength);
  assert.deepEqual([...result.indices], [2, 0, 1]);
  assert.deepEqual([...backing], [-1, 2, 0, 1, -1]);
  assert.throws(() => validateShapeBuffers(vertices, backing, colors, 2), /valid indexed segments/);
});

test("invalid surface buffers are rejected before allocating host renderer objects", () => {
  const engine = new Proxy({}, {
    get() { assert.fail("renderer accessed before validation completed"); }
  });
  const input = { vertices, colors, indices: new Uint16Array([0, 1, 2]) };
  for (const fields of [
    { normals: new Float32Array(8) },
    { cornerNormals: new Float32Array(9).fill(NaN) },
    { colors: new Float32Array([1, 0, 0, 2]) },
    { indices: new Int32Array([0, -1, 1]) }
  ]) {
    assert.throws(() => createSurface(engine, { ...input, ...fields }), RangeError);
  }
  const line = { ...input, indices: new Uint16Array([0, 1]) };
  assert.throws(() => createLineSegments(engine, { ...line, cornerColors: new Float32Array(7) }), RangeError);
  assert.throws(() => createLineSegments(engine, { ...line, cornerColors: new Float32Array(8).fill(-1) }), RangeError);
});
