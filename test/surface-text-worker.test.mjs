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

test("JSON preserves tuple boundaries in grouped coordinates, colours and faces", async () => {
  const vertices = [[0,0,0], [1,0,0], [0,2,0], [0,0,3]];
  const indices = [[2,0,1], [3,0,2]];
  const json = fields => JSON.stringify({ vertices, indices, ...fields });
  const colors = [[1,0,0], [0,1,0], [0,0,1], [1,1,1]];
  const model = await parse("json", json({
    vertices: [vertices.slice(0,2), vertices.slice(2)], indices: [indices], colors
  }));
  assert.deepEqual([...model.vertices], vertices.flat());
  assert.deepEqual([...model.shapes[0].indices], indices.flat());
  assert.deepEqual([...model.colors], colors.flatMap(rgb => [...rgb, 1]));

  // The total lengths fit. Flattening first would silently move a
  // coordinate, attribute or vertex ID to the previous record.
  const broken = [[0,0], [0,1,0,0], [0,2,0], [0,0,3]];
  for (const fields of [
    { vertices: broken }, { normals: broken }, { colors: broken },
    { vertices: [0,0,[0,1,0],0, [0,2,0], [0,0,3]] },
    { indices: [[2,0], [1,3,0,2]] }, { type: "line", indices: [[2], [0,1,3]] },
    { shapes: [{ indices: [[2,0,1]], color: [[1,0,0], [1,0,1,0,1,0], [0,1,1]] }] }
  ]) await invalid("json", json(fields));
  await invalid("json", json({ indices: { length: 3 } }));
});

test("JSON rejects ambiguous index bases before shifting vertex IDs", async () => {
  const vertices = [[0,0,0], [1,0,0], [0,2,0], [0,0,3]];
  const indices = [1,2,3];
  for (const one_indexed of [0, 1, false, true]) {
    const model = await parse("json", JSON.stringify({ vertices, indices, one_indexed }));
    assert.deepEqual([...model.shapes[0].indices], one_indexed ? [0,1,2] : indices);
  }
  for (const one_indexed of ["false", "0", 2, []]) {
    await invalid("json", JSON.stringify({ vertices, indices, one_indexed }));
    await invalid("json", JSON.stringify({ vertices, shapes: [{ indices, one_indexed }] }));
  }
});

test("Deindex preserves zero extrema, shared vertex normals and vertex or corner RGBA", async () => {
  const vertices = [[4,-2,3], [6,-8,2], [0,0,0], [3,-1,7]];
  const normals = [[1,0,0], [0,-1,0], [0,0,1], [-1,0,0]];
  const colors = [[1,0,0,1], [0,1,0,.5], [0,0,1,.25], [1,1,0,0]];
  const indices = [2,0,1, 2,1,3];
  const corners = [3,0,2];
  const mesh = await parse("json", JSON.stringify({ vertices, normals, colors, shapes: [
    { indices }, { indices: corners, color: colors.slice(0, 3) },
    { indices: corners, color: colors }, { indices: corners, color: colors[1] }
  ] }));
  const { shapes, deindexed } = await parse("deindex", mesh);
  const expanded = (ids, values) => Float32Array.from(ids.flatMap(id => values[id]));
  assert.equal(deindexed, true);
  assert.deepEqual(shapes[0].indices, Uint32Array.from(indices));
  assert.deepEqual(shapes[0].unindexed, { position: expanded(indices, vertices),
    normal: expanded(indices, normals), color: expanded(indices, colors) });
  assert.deepEqual(shapes[0].centroid, { x: 3, y: -4, z: 3.5 });
  assert.deepEqual(shapes[1].unindexed.color, expanded([0,1,2], colors));
  assert.deepEqual(shapes[2].unindexed.color, expanded(corners, colors));
  assert.deepEqual(shapes[3].unindexed.color, expanded([1,1,1], colors));
  // With equal counts only shape-local colours are in corner order.
  const lines = { type: "line", vertices: mesh.vertices, colors: mesh.colors,
    shapes: [{ indices: Uint32Array.of(2,1,1,3) }, { indices: Uint32Array.of(2,1,1,3), color: mesh.colors }] };
  const [global, local] = (await parse("deindex", lines)).shapes;
  assert.equal(global.unindexed.normal, null);
  assert.deepEqual(global.unindexed.color, expanded([2,1,1,3], colors));
  assert.deepEqual(local.unindexed.color, mesh.colors);
  await invalid("deindex", { ...mesh, colors: Float32Array.of(1,2,3) });
  await invalid("deindex", { ...mesh, normals: Float32Array.of(1,2,3) });
  await invalid("deindex", { ...mesh, shapes: [{ indices: Uint32Array.of(0,1) }] });
  await invalid("deindex", { ...mesh, shapes: [{ indices: Int32Array.of(0,1,-1) }] });
  await invalid("deindex", { ...mesh, shapes: [{ indices: Uint32Array.of(0,1,4) }] });
});

test("Wavefront checks vertex, texture and normal references and preserves face winding", async () => {
  const obj = "v 0 0 0\nv 2 0 0\nv 2 1 0\nv 0 1 0\nvt 0 0\nvt 1 1\nvn 0 0 1\ng private\n";
  const mesh = await parse("wavefrontobj", obj + "f -4/1/1 -3/2/1 -2/1/1 -1/2/1 # quad\nv 0 0 2");
  const expanded = await parse("deindex", { ...mesh, colors: Float32Array.of(1,0,0,1) });
  assert.equal(expanded.shapes[0].indices.length, 0);
  assert.equal(expanded.shapes[1].unindexed.position.length, 18);
  assert.deepEqual([...mesh.shapes[1].indices], [0,1,2, 0,2,3]);
  assert.deepEqual([...mesh.shapes[1].texture_indices], [0,1,0, 0,0,1]);
  assert.deepEqual([...mesh.normals], [0,0,1, 0,0,1, 0,0,1, 0,0,1, 0,0,0]);
  assert.equal(mesh.shapes[1].cornerNormals, undefined);
  const bare = await parse("wavefrontobj", obj + "f 1//1 2//1 3//1");
  assert.deepEqual([...bare.shapes[1].indices], [0,1,2]);
  assert.equal(bare.shapes[1].texture_indices, undefined);
  for (const corner of ["0", "-5", "5", "1.5", "2x", "0x2", "4294967297", "3/3", "3//2", "3//-2", "3/1/1/1", ""]) {
    await invalid("wavefrontobj", obj + "f 1 2 " + corner);
  }
  await invalid("wavefrontobj", "o private\nvn 1 0 0");
  await invalid("wavefrontobj", obj + "vt\nf 1 2 3");
  for (const x of ["1e80", "0x2"]) await invalid("wavefrontobj", obj + "v 0 0 " + x + "\nf 1 2 5");
});

test("Wavefront hard edges preserve face normals and the original vertex IDs", async () => {
  const obj = "v 0 0 0\nv 1 0 0\nv 0 1 0\nv 0 0 1\nvn 0 0 1\nvn 0 1 0\n";
  const colors = Float32Array.of(1,1,1,1);
  for (const separator of ["", "g second\n", "o second\n"]) {
    const mesh = await parse("wavefrontobj", obj + "f 1//1 2//1 3//1\n" + separator + "f 1//-1 4//2 2//2");
    const expanded = await parse("deindex", { ...mesh, colors });
    const ids = expanded.shapes.flatMap(shape => [...shape.indices]);
    const normals = expanded.shapes.flatMap(shape => [...shape.unindexed.normal]);
    assert.equal(mesh.vertices.length, 12);
    assert.deepEqual(ids, [0,1,2, 0,3,1]);
    assert.deepEqual(normals, [0,0,1, 0,0,1, 0,0,1, 0,1,0, 0,1,0, 0,1,0]);
    const first = mesh.shapes[0];
    for (const damaged of [new Float32Array(3), new Float32Array(first.indices.length * 3).fill(NaN)]) {
      await invalid("deindex", { ...mesh, colors, shapes: [{ ...first, cornerNormals: damaged }] });
    }
  }
});

test("Wavefront unused normal records leave normal generation to the renderer", async () => {
  const mesh = await parse("wavefrontobj", "v 0 0 0\nv 2 0 0\nv 0 3 0\nvn 1 0 0\nf 1 2 3");
  assert.equal(mesh.normals, undefined);
  assert.equal(mesh.shapes[0].cornerNormals, undefined);
});

test("Wavefront mixed normals use face winding only for missing corners", async () => {
  const obj = "v 0 0 0\nv 2 0 0\nv 0 3 0\nv 0 0 4\nvn 1 0 0\n";
  const colors = Float32Array.of(1,1,1,1);
  for (const separator of ["", "g second\n"]) {
    const mesh = await parse("wavefrontobj", obj + "f 1//1 2//1 3//1\n" + separator + "f 1 4 2");
    const expanded = await parse("deindex", { ...mesh, colors });
    assert.deepEqual(expanded.shapes.flatMap(s => [...s.indices]), [0,1,2, 0,3,1]);
    assert.deepEqual(expanded.shapes.flatMap(s => [...s.unindexed.normal]),
      [1,0,0, 1,0,0, 1,0,0, 0,1,0, 0,1,0, 0,1,0]);
  }
  const partial = await parse("wavefrontobj", obj + "f 1 3//1 2");
  assert.deepEqual([...partial.normals], [0,0,-1, 0,0,-1, 1,0,0, 0,0,0]);
  assert.equal(partial.shapes[0].cornerNormals, undefined);
  // The plane x/2 + y/3 + z/4 = 1 has outward normal (6,4,3)/sqrt(61).
  const oblique = await parse("wavefrontobj", obj + "f 2 3 4//1");
  const unit = [6,4,3].map(n => Math.fround(n / Math.sqrt(61)));
  assert.deepEqual([...oblique.normals], [0,0,0, ...unit, ...unit, 1,0,0]);
  const degenerate = await parse("wavefrontobj", obj + "f 1//1 2 2");
  assert.deepEqual([...degenerate.normals], [1,0,0, 0,0,0, 0,0,0, 0,0,0]);
  // Generated normals from an earlier group cannot satisfy a file reference.
  await invalid("wavefrontobj", obj + "f 1 2 3\ng second\nf 1//2 4//1 2//1");
});
