// SPDX-License-Identifier: AGPL-3.0-or-later
// Compare each cortical midpoint with NiBabel using the actual worker output.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { endianness } from "node:os";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { createSurfaceLink, decodeMgh } from "../../build/geometry/index.mjs";
import { parse } from "../parse-worker.mjs";

if (process.argv.length !== 3) throw new Error("Pass the reference directory produced by cortex.py");
const read = name => readFileSync(join(process.argv[2], name));
const ref = JSON.parse(read("cortex.json"));
function digest(data) {
  const bytes = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  const swap = data.BYTES_PER_ELEMENT === 4 && endianness() === "BE";
  return createHash("sha256").update(swap ? Buffer.from(bytes).swap32() : bytes).digest("hex");
}

function verified(name) {
  const bytes = read(name);
  assert.equal(digest(bytes), ref.sources[name]);
  return bytes;
}

function volume(name) {
  const image = decodeMgh(gunzipSync(verified(name + ".mgz"), { maxOutputLength: 17 * 1024 ** 2 }));
  assert.deepEqual(image.dimensions, [256, 256, 256]);
  for (const [matrix, expected] of [[image.transform.affineMM, ref.affine], [image.surfaceToWorld, ref.registration]]) {
    matrix.forEach((row, r) => row.forEach((v, c) => assert.ok(Math.abs(v - expected[r][c]) < 1e-10)));
  }
  return image;
}
const brain = volume("brain"), ribbon = volume("ribbon");
const world = xyz => ({ space: "worldMM", xyz });

async function hemisphere(side) {
  const expected = ref[side];
  async function worker(name, format = "freesurferbin") {
    const bytes = verified(side + "." + name);
    return parse(format, bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length));
  }
  const white = await worker("white"), pial = await worker("pial.T2");
  const { values } = await worker("thickness", "thickness");
  assert.equal(values.length, expected.vertices);
  assert.equal(digest(values), expected.thickness);
  for (const [mesh, hash] of [[white, expected.white], [pial, expected.pial]]) {
    assert.equal(mesh.vertices.length, expected.vertices * 3);
    assert.equal(mesh.shapes[0].indices.length, expected.faces * 3);
    assert.equal(digest(mesh.vertices), hash);
    assert.equal(digest(mesh.shapes[0].indices), expected.triangles);
  }
  const vertices = Float64Array.from(white.vertices, (v, i) => (v + pial.vertices[i]) / 2);
  const link = createSurfaceLink({ vertices, values }, brain, {
    registration: { surfaceToWorld: brain.surfaceToWorld }, maxDistanceMM: 1
  });
  const centres = new Uint8Array(vertices.length);
  const intensity = new Uint8Array(values.length), labels = new Uint8Array(values.length);
  let onRibbon = 0, withoutRegistration = 0, outsideControl = 0;
  for (let id = 0; id < values.length; id++) {
    const probe = link.probeVertex(id);
    assert.equal(probe.linked, true);
    assert.equal(probe.scalar, values[id]);
    centres.set(probe.location.nearestStoredVoxel, id * 3);
    intensity[id] = probe.value;
    const label = ribbon.sample(world(probe.worldMM));
    assert.notEqual(label, null);
    labels[id] = label;
    if (label === expected.label) onRibbon++;
    const control = ribbon.sample(world(vertices.subarray(id * 3, id * 3 + 3)));
    if (control === expected.label) withoutRegistration++;
    if (control === null) outsideControl++;
  }
  assert.equal(digest(centres), expected.centres);
  assert.equal(digest(intensity), expected.values);
  assert.equal(digest(labels), expected.labels);
  assert.equal(onRibbon, expected.onRibbon);
  assert.equal(withoutRegistration, expected.withoutRegistration);
  assert.equal(outsideControl, expected.outsideControl);
  assert.ok(onRibbon > withoutRegistration);
  assert.equal(expected.cursor.length, 256);
  let maxDistanceErrorMM = 0;
  expected.cursor.forEach((xyz, i) => {
    const probe = link.probeVolume(world(xyz));
    assert.equal(probe.linked, true);
    assert.equal(probe.vertex, expected.ids[i]);
    maxDistanceErrorMM = Math.max(maxDistanceErrorMM, Math.abs(probe.distanceMM - expected.distance[i]));
  });
  assert.ok(maxDistanceErrorMM < 1e-10);
  return { vertices: values.length, facesPerSurface: expected.faces, onRibbon,
    withoutRegistration, outsideControl, reverseProbes: expected.cursor.length, maxDistanceErrorMM };
}

console.log(JSON.stringify({ left: await hemisphere("lh"), right: await hemisphere("rh") }, null, 2));
