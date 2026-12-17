// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import test from "node:test";
import { parse } from "./parse-worker.mjs";

// Source and bundled workers must post one error, with no partial arrays or input text.
async function invalid(format, input) {
  const result = await parse(format, input);
  assert.equal(result.error, true);
  assert.deepEqual(Object.keys(result).sort(), ["error", "error_message"]);
  assert.doesNotMatch(result.error_message, /private/);
}

test("FreeSurfer ASCII validates row counts, finite vertices and zero-based triangle IDs", async () => {
  const asc = (count, face) => ["#!ascii private", count, "0 0 0 0", "1.25 0 0", "0 -2e0 0 0", face, ""].join("\r\n");
  const mesh = await parse("freesurferasc", asc("3 1", "2 0 1 0"));
  assert.deepEqual([...mesh.vertices], [0,0,0, 1.25,0,0, 0,-2,0]);
  assert.deepEqual([...mesh.shapes[0].indices], [2,0,1]);
  for (const count of ["0 4", "2 1", "3 2", "3.5 0.5", "3x 1", "9999999999999 1"]) {
    await invalid("freesurferasc", asc(count, "2 0 1"));
  }
  for (const id of ["-1", "3", "1.25", "4294967296", "2x", "0x2", ""]) {
    await invalid("freesurferasc", asc("3 1", "0 1 " + id));
  }
  for (const x of ["1e80", "0x2"]) await invalid("freesurferasc", asc("3 1", "2 0 1").replace("1.25", x));
});

test("JSON validates indices before unsigned conversion for lines and one-based triangles", async () => {
  const vertices = [[0,0,0], [1,0,0], [0,2,0]];
  const missing = ["_NaN_", "_NaN_", "_NaN_"];
  const json = data => JSON.stringify({ name: "private", vertices, ...data });
  const triangle = id => ({ shapes: [{ one_indexed: true, indices: [[id, 1, 2]], color: [0, 1, 0] }] });
  const mesh = await parse("json", json({ ...triangle(3), normals: [[0,0,1], missing, [0,0,1]] }));
  assert.deepEqual([...mesh.shapes[0].indices], [2,0,1]);
  assert.deepEqual([...mesh.shapes[0].color], [0,1,0,1]);
  assert.deepEqual([...mesh.normals], [0,0,1, 0,0,0, 0,0,1]);
  const lines = await parse("json", json({ type: "line", indices: [[0,2], [2,1]] }));
  assert.deepEqual([...lines.shapes[0].indices], [0,2,2,1]);
  for (const id of [0, 4, 2.5, 4294967297, null]) await invalid("json", json(triangle(id)));
  for (const data of [
    { indices: [0,1,-1] }, { indices: [0,1] }, { type: "line", indices: [0,3] },
    { color: [1, 2] }, { colors: [0, 1, 1e80] }, { shapes: [{ indices: [0,1,2], color: [0, null, 1] }] },
    { vertices: [missing], indices: [0,0,0] }, { normals: [[0,0,1], [0,0,1], [0,0,"_NaN_"]] }
  ]) await invalid("json", json(data));
  await invalid("json", "private");
});

test("Wavefront checks vertex, texture and normal references and preserves face winding", async () => {
  const obj = "v 0 0 0\nv 2 0 0\nv 2 1 0\nv 0 1 0\nvt 0 0\nvt 1 1\nvn 0 0 1\ng private\n";
  const mesh = await parse("wavefrontobj", obj + "f -4/1/1 -3/2/1 -2/1/1 -1/2/1 # quad\nv 0 0 2");
  assert.deepEqual([...mesh.shapes[1].indices], [0,1,2, 0,2,3]);
  assert.deepEqual([...mesh.shapes[1].texture_indices], [0,1,0, 0,0,1]);
  assert.deepEqual([...mesh.normals], [0,0,1, 0,0,1, 0,0,1, 0,0,1, 0,0,0]);
  const bare = await parse("wavefrontobj", obj + "f 1//1 2//1 3//1");
  assert.deepEqual([...bare.shapes[1].indices], [0,1,2]);
  assert.equal(bare.shapes[1].texture_indices, undefined);
  for (const corner of ["0", "-5", "5", "1.5", "2x", "0x2", "4294967297", "3/3", "3//2", "3//-2", ""]) {
    await invalid("wavefrontobj", obj + "f 1 2 " + corner);
  }
  for (const x of ["1e80", "0x2"]) await invalid("wavefrontobj", obj + "v 0 0 " + x + "\nf 1 2 5");
});
