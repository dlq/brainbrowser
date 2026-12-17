// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import test from "node:test";
import { parse } from "./parse-worker.mjs";

function binary(mesh) {
  const bytes = new Uint8Array(mesh ? 13 + 36 + 12 : 15 + 12);
  const view = new DataView(bytes.buffer);
  if (mesh) {
    bytes.set([255, 255, 254, 10, 10]);
    view.setUint32(5, 3);
    view.setUint32(9, 1);
    view.setFloat32(25, 1);
    view.setFloat32(41, 2);
    view.setUint32(53, 1);
    view.setUint32(57, 2);
  } else {
    bytes.set([255, 255, 255]);
    view.setUint32(3, 3);
    view.setUint32(7, 1);
    view.setUint32(11, 1);
    view.setFloat32(15, 1.25);
    view.setFloat32(19, -2);
  }
  return bytes.buffer;
}

for (const format of ["freesurferbin", "thickness"]) {
  const mesh = format === "freesurferbin";
  test(format + " checks counts and byte limits before transferring arrays", async () => {
    const data = binary(mesh);
    const result = await parse(format, data);
    if (mesh) {
      assert.deepEqual([...result.vertices], [0,0,0, 1,0,0, 0,2,0]);
      assert.deepEqual([...result.shapes[0].indices], [0,1,2]);
    } else {
      assert.deepEqual([...result.values], [1.25, -2, 0]);
    }
    for (const length of [0, 3, 7, data.byteLength - 1]) {
      assert.equal((await parse(format, data.slice(0, length))).error, true);
    }
    const corrupt = mesh ? [[0,0], [5,0], [5,0xFFFFFFFF], [9,200], [13,0x7f800000], [57,3]]
      : [[0,0], [3,0], [3,0xFFFFFFFF], [11,2]];
    for (const [at, value] of corrupt) {
      const bytes = data.slice(0);
      new DataView(bytes).setUint32(at, value);
      const error = await parse(format, bytes);
      assert.equal(error.error, true);
      assert.deepEqual(Object.keys(error).sort(), ["error", "error_message"]);
    }
  });
}
