// SPDX-License-Identifier: AGPL-3.0-or-later
// Opt-in companion to atlas.py. All reference files stay outside the checkout.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { endianness } from "node:os";
import { join } from "node:path";
import {
  capturePairedFinding, captureViewerState, compareLandmarks, createComparison, createDisplacementField,
  createSurfaceLink, loadGzipNifti, reslice, verifyPairedFinding
} from "../../build/geometry/index.mjs";
import { parse } from "../parse-worker.mjs";

if (process.argv.length !== 3) throw new Error("Pass the reference directory produced by atlas.py");
const file = name => readFileSync(join(process.argv[2], name));
const { sources, pairs, surface, plane, field, fiducials } = JSON.parse(file("reference.json"));
const sha256 = bytes => createHash("sha256").update(bytes).digest("hex");
const world = xyz => ({ space: "worldMM", xyz });

function packedHash(array) {
  const bytes = Buffer.from(array.buffer, array.byteOffset, array.byteLength);
  return sha256(endianness() === "LE" ? bytes : Buffer.from(bytes).swap32());
}

async function image(name) {
  const bytes = file(name + ".nii.gz");
  assert.equal(sha256(bytes), sources[name]);
  async function* chunks() {
    for (let i = 0; i < bytes.length; i += 4096) yield bytes.subarray(i, i + 4096);
  }
  return loadGzipNifti(chunks(), {
    maxCompressedBytes: bytes.length, maxDecodedBytes: 20 * 1024 ** 2,
    maxBytes: 21 * 1024 ** 2, chunkBytes: 65536, maxPreviewBytes: 0,
    signal: new AbortController().signal,
    decompress(input, signal) {
      return ReadableStream.from(input).pipeThrough(new DecompressionStream("gzip"), { signal });
    }
  });
}

const t1 = await image("res-01_T1w");
const t2 = await image("res-02_T2w");
const sym = await image("sym");
assert.deepEqual(t1.dimensions, [193, 229, 193]);
assert.deepEqual(t2.dimensions, [97, 115, 97]);
assert.deepEqual(sym.dimensions, t1.dimensions);

function checkFindings() {
  const expected = {
    a: { id: "t1", revision: sources["res-01_T1w"] },
    b: { id: "t2", revision: sources["res-02_T2w"] },
    registration: "same-world", commonUnits: false
  };
  const comparison = createComparison(t1, t2, expected);
  const view = { mode: "checkerboard", tileSize: 8, flickerSide: "a", boundaries: false };
  assert.equal(pairs.world.length, 256);
  pairs.world.forEach((xyz, i) => {
    const position = world(xyz);
    const pair = comparison.probe({ from: "a", position, frameA: 0, frameB: 0 });
    assert.equal(pair.linked, true);
    assert.deepEqual(pair.a.location.nearestStoredVoxel, pairs.left[i]);
    assert.deepEqual(pair.b.location.nearestStoredVoxel, pairs.right[i]);
    assert.equal(pair.differenceReason, "units-unconfirmed");
    const record = capturePairedFinding(t1, t2, {
      ...expected, from: "a", view,
      a: captureViewerState(t1, { source: expected.a, position }),
      b: captureViewerState(t2, { source: expected.b, position })
    });
    const reopened = verifyPairedFinding(t1, t2, expected, JSON.parse(JSON.stringify(record)));
    assert.equal(reopened.a.value, pairs.t1[i]);
    assert.equal(reopened.b.value, pairs.t2[i]);
  });
}

async function checkSurface() {
  const mesh = await parse("gifti", file("interface.surf.gii").toString("utf8"));
  assert.equal(mesh.type, "polygon", mesh.error_message);
  assert.equal(mesh.vertices.length, surface.vertices * 3);
  assert.equal(mesh.shapes[0].indices.length, surface.faces * 3);
  assert.equal(packedHash(mesh.vertices), surface.pointsHash);
  assert.equal(packedHash(mesh.shapes[0].indices), surface.facesHash);
  const link = createSurfaceLink(mesh, t1, {
    registration: { surfaceToWorld: surface.affine }, maxDistanceMM: 2
  });
  assert.equal(surface.indices.length, 256);
  surface.indices.forEach((id, i) => {
    const point = link.probeVertex(id);
    assert.equal(point.linked, true);
    assert.deepEqual(point.worldMM, surface.xyz[i]);
    assert.deepEqual(point.location.nearestStoredVoxel, surface.centres[i]);
    assert.equal(point.value, surface.values[i]);
    const back = link.probeVolume(world(surface.cursor[i]));
    assert.equal(back.linked, true);
    assert.equal(back.vertex, surface.reverse[i]);
    assert.ok(Math.abs(back.distanceMM - surface.distance[i]) < 1e-10);
  });
}

function checkPlane(volume, registration, name) {
  const expected = file(name + ".f64");
  const result = reslice(volume, plane, { frame: 0, registration, interpolation: "linear" });
  assert.equal(result.data.length, 141 * 161);
  assert.equal(expected.length, 8 * result.data.length);
  let maximum = 0;
  result.data.forEach((sample, i) => {
    assert.equal(result.valid[i], 1);
    maximum = Math.max(maximum, Math.abs(sample - expected.readDoubleLE(8 * i)));
  });
  assert.ok(maximum < 1e-8, name + " error " + maximum);
  return maximum;
}

function checkFiducials(registration) {
  function markers(image, data) {
    assert.equal(data.ids.length, 32);
    return data.ids.map((id, i) => {
      const point = world(data.xyz[i]);
      assert.deepEqual(image.locate(point).nearestStoredVoxel, data.centres[i]);
      assert.equal(image.sample(point), data.values[i]);
      return { id, worldMM: point.xyz };
    });
  }
  const a = markers(t1, fiducials.first), b = markers(sym, fiducials.second).reverse();
  const after = compareLandmarks(a, b, { registration, from: "a" });
  // Explicit zero-displacement control. The two templates have distinct spaces.
  const identity = { aToB: [[1,0,0,0], [0,1,0,0], [0,0,1,0]] };
  const before = compareLandmarks(a, b, { registration: identity, from: "a" });
  assert.equal(after.measured, 32);
  assert.equal(before.measured, 32);
  const distances = after.results.map(({ id, mappedMM, residualMM, distanceMM }, i) => {
    assert.equal(id, fiducials.first.ids[i]);
    assert.ok(mappedMM.every((n, j) => Math.abs(n - field.projected[i][j]) < 1e-9));
    assert.ok(residualMM.every((n, j) => Math.abs(n - fiducials.residuals[i][j]) < 1e-9));
    assert.ok(Math.abs(before.results[i].distanceMM - fiducials.baseline[i]) < 1e-9);
    assert.ok(Math.abs(distanceMM - fiducials.distances[i]) < 1e-9);
    return { id, beforeMM: before.results[i].distanceMM, afterMM: distanceMM };
  });
  return { measured: after.measured, baselineMeanMM: before.meanMM, warpedMeanMM: after.meanMM,
    warpedMaxMM: after.maxMM, improved: distances.filter(r => r.afterMM < r.beforeMM).length, distances };
}

function checkWarp() {
  const raw = file("field.f32");
  assert.equal(sha256(raw), field.sha256);
  const vectorsMM = new Float32Array(raw.length / 4);
  for (let i = 0; i < vectorsMM.length; i++) vectorsMM[i] = raw.readFloatLE(4 * i);
  const aToB = createDisplacementField({ dimensions: field.dimensions, affineMM: field.affineMM, vectorsMM });
  assert.equal(field.points.length, 225);
  field.points.forEach((xyz, i) => {
    const mapped = aToB.map(xyz);
    assert.ok(mapped && mapped.every((n, j) => Math.abs(n - field.mapped[i][j]) < 1e-9));
  });
  const deformation = { id: "t1-to-sym", revision: field.sha256 };
  const registration = { deformation, aToB };
  return { warpedMaxError: checkPlane(sym, registration, "warped"), afids: checkFiducials(registration) };
}

checkFindings();
await checkSurface();
console.log(JSON.stringify({
  pairedFindings: pairs.world.length, vertices: surface.vertices, triangles: surface.faces,
  probesEachWay: surface.indices.length, pixelsPerPlane: plane.width * plane.height,
  displacementNodes: field.dimensions.reduce((a, b) => a * b), mappedPoints: field.points.length,
  contrastMaxError: checkPlane(t2, "same-world", "contrast"), ...checkWarp()
}, null, 2));
