// SPDX-License-Identifier: AGPL-3.0-or-later
import test from "node:test";
import assert from "node:assert/strict";
import { createNiftiGeometry } from "../build/geometry/nifti-volume.mjs";
import { decodeNifti } from "../build/geometry/nifti-codec.mjs";
import { loadProgressiveNifti, openNiftiSeries } from "../build/geometry/progressive.mjs";
import niftiFixture from "./nifti1-fixture.js";
import { createScalarImage } from "../build/geometry/scalar-image.mjs";
import { createComparison } from "../build/geometry/comparison.mjs";
import { createGridSampler, reslice } from "../build/geometry/reslice.mjs";
import { captureViewerState } from "../build/geometry/viewer-state.mjs";
import { capturePairedFinding, parsePairedFinding, verifyPairedFinding } from "../build/geometry/paired-finding.mjs";
import { createDisplacementField } from "../build/geometry/deformation.mjs";

const sourceA = { id: "A", revision: "1" };
const sourceB = { id: "B", revision: "2" };
const segmentation = { id: "labels", revision: "3" };
const view = { mode: "checkerboard", tileSize: 16, flickerSide: "b", boundaries: false };

function image(step, offset = 0, units = 2) {
  return createNiftiGeometry({
    type: "nifti", data: Float64Array.from({ length: 12 }, (_, i) => offset + i),
    header: { time: { space_length: 2 }, nifti: {
      dimensions: [6, 1, 1], xyztUnits: units, qform: { code: 0, qfac: 1 },
      sform: { code: 1, matrix: [[step, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0]] }
    } }
  });
}

const a = image(1);
const b = image(2, 100);
function state(volume, source, x, frame) {
  return captureViewerState(volume, { source, frame, position: { space: "storedVoxel", xyz: [x, 0, 0] } });
}

const expected = { a: sourceA, b: sourceB, registration: "same-world", commonUnits: false };
const options = {
  a: state(a, sourceA, 2.8, 1), b: state(b, sourceB, 2, 0), from: "a",
  registration: "same-world", commonUnits: false, view, note: "Review registration"
};

test("snap the anchor first, then map to the nearest partner on its own grid", () => {
  // A snaps to 3 mm. Its coordinate on B is 1.5, which rounds to 2.
  const pair = capturePairedFinding(a, b, options);
  assert.deepEqual(pair.a.state.worldMM, [3, 0, 0]);
  assert.deepEqual(pair.b.state.worldMM, [4, 0, 0]);
  assert.deepEqual([pair.a.value, pair.b.value], [9, 102]);
  assert.equal(pair.note, options.note);
  const input = JSON.parse(JSON.stringify(pair));
  const opened = verifyPairedFinding(a, b, expected, input);
  input.view.tileSize = 1;
  assert.deepEqual(opened, pair);
  assert.ok(Object.isFrozen(opened) && Object.isFrozen(opened.view));
  assert.throws(() => capturePairedFinding(a, b, { ...options, b: state(b, sourceB, 1, 0) }), /anchor/);
  assert.throws(() => parsePairedFinding({ ...pair, from: "b" }), /anchor/);
});

function checkTranslatedTie(origin, x) {
  const grid = (step, start) => createScalarImage({
    dimensions: [8, 1, 1], affineMM: [[step, 0, 0, start], [0, 1, 0, 0], [0, 0, 1, 0]],
    read: i => i
  });
  const fine = grid(.35, origin), coarse = grid(.7, 100);
  const comparison = createComparison(fine, coarse, expected);
  const overlay = createGridSampler(fine, coarse, {
    registration: "same-world", frame: 0, interpolation: "nearest"
  });
  // 100.35 mm is exactly halfway between the first two coarse voxel centres.
  const anchor = state(fine, sourceA, x, 0);
  assert.deepEqual(anchor.worldMM, [100.35, 0, 0]);
  const partner = captureViewerState(coarse, {
    source: sourceB, position: { space: "worldMM", xyz: anchor.worldMM }
  });
  const position = { space: "storedVoxel", xyz: anchor.storedVoxel };
  assert.equal(overlay(position.xyz), 1);
  assert.equal(comparison.probe({ from: "a", position, frameA: 0, frameB: 0 }).b.value, 1);
  assert.deepEqual(partner.storedVoxel, [1, 0, 0]);
  const pair = capturePairedFinding(fine, coarse, { ...options, a: anchor, b: partner });
  const decoded = JSON.parse(JSON.stringify(pair));
  assert.equal(verifyPairedFinding(fine, coarse, expected, decoded).b.value, 1);
  // A stale record can have a correct scalar and world point for the wrong neighbour.
  decoded.b = { ...decoded.b, state: state(coarse, sourceB, 0, 0), value: 0 };
  assert.throws(() => verifyPairedFinding(fine, coarse, expected, decoded), /anchor/);
}

test("paired record, probe and overlay agree at a half voxel with equal and differing origins", () => {
  checkTranslatedTie(100, 1);
  checkTranslatedTie(99.3, 3);
});

// Adding 100 mm rounds all three offsets to the same world point. The
// stored grid and the field still distinguish the lower neighbour.
for (const kind of ["same-world", "translated", "displaced"]) {
  test(`probes, labels and replay retain sub-voxel offsets on ${kind} grids`, () => {
    const affine = (step, x) => [[step, 0, 0, x], [0, 1, 0, 0], [0, 0, 1, 0]];
    const grid = (step, x) => createScalarImage({ dimensions: [4, 1, 1], affineMM: affine(step, x), read: i => i + 10 });
    for (const from of ["a", "b"]) for (const step of [.5 - 2 ** -54, .5, .5 + 2 ** -53]) {
      const to = from === "a" ? "b" : "a";
      const x = kind === "displaced" ? 0 : 1;
      const source = grid(step, 100);
      const target = grid(1, kind === "translated" ? 130 : 100);
      const volumes = { [from]: source, [to]: target };
      let registration = "same-world";
      if (kind === "translated") registration = { aToB: affine(1, from === "a" ? 30 : -30) };
      if (kind === "displaced") {
        const field = createDisplacementField({
          dimensions: [1, 1, 1], affineMM: affine(1, 100), vectorsMM: new Float64Array([step, 0, 0])
        });
        registration = { deformation: { id: "offset", revision: "1" }, aToB: field, bToA: field };
      }
      const position = { space: "storedVoxel", xyz: [x, 0, 0] };
      const nearest = { registration, from, frame: 0, interpolation: "nearest" };
      const plane = { origin: [100, 0, 0], column: [step, 0, 0], row: [0, 1, 0], width: 2, height: 1 };
      const probe = createComparison(volumes.a, volumes.b, { registration }).probe({ from, position, frameA: 0, frameB: 0 });
      const partner = Number(step >= .5);
      assert.equal(probe[to].value, 10 + partner);
      assert.equal(createGridSampler(source, target, nearest)(position.xyz), 10 + partner);
      assert.equal(reslice(target, plane, nearest).data[x], 10 + partner);
      const pair = capturePairedFinding(volumes.a, volumes.b, { ...options, registration, from,
        [from]: state(source, expected[from], x, 0), [to]: state(target, expected[to], partner, 0) });
      const saved = JSON.parse(JSON.stringify(pair));
      const verify = () => verifyPairedFinding(volumes.a, volumes.b, { ...expected, registration }, saved);
      assert.equal(verify()[to].value, 10 + partner);
      saved[to].state = state(target, expected[to], 1 - partner, 0);
      saved[to].value = 11 - partner;
      assert.throws(verify, /anchor/);
    }
  });
}

test("unrelated row and slice indices cannot change a translated label boundary", () => {
  const step = .5 - 2 ** -54;
  const grid = dx => createScalarImage({ dimensions: [4, 4, 4],
    affineMM: [[dx, 0, 0, 100], [0, 1, 0, 0], [0, 0, 1, 0]], read: i => i });
  const a = grid(step), b = grid(1);
  const request = { registration: "same-world", frame: 0, interpolation: "nearest" };
  const sample = createGridSampler(a, b, request);
  const probe = createComparison(a, b, request);
  const plane = { origin: [100, 0, 0], column: [step, 0, 0], row: [0, 1, 0], width: 2, height: 4 };
  for (const z of [0, 3]) {
    const { data } = reslice(b, { ...plane, origin: [100, 0, z] }, request);
    for (const y of [0, 1, 2, 3]) {
      assert.equal(data[2 * y + 1], 4 * y + 16 * z);
      const position = { space: "storedVoxel", xyz: [1, y, z] };
      assert.equal(sample(position.xyz), 4 * y + 16 * z);
      assert.equal(probe.probe({ from: "a", position, frameA: 0, frameB: 0 }).b.value, 4 * y + 16 * z);
    }
  }
});

test("a different Y origin cannot move a registered X label across a half voxel", () => {
  const grid = (step, x, y) => createScalarImage({ dimensions: [4, 4, 4], read: i => i,
    affineMM: [[step, 0, 0, x], [0, 1, 0, y], [0, 0, 1, 100]] });
  for (const from of ["a", "b"]) for (const shift of [0, 30]) {
    const to = from === "a" ? "b" : "a";
    const dx = from === "a" ? shift : -shift;
    const registration = shift ? { aToB: [[1, 0, 0, dx], [0, 1, 0, 0], [0, 0, 1, 0]] } : "same-world";
    for (const step of [.5 - 2 ** -54, .5, .5 + 2 ** -53]) {
      const first = grid(step, 100, 101), second = grid(1, 100 + shift, 100);
      const volumes = { [from]: first, [to]: second };
      const position = { space: "storedVoxel", xyz: [1, 2, 3] };
      const target = [Number(step >= .5), 3, 3];
      const request = { registration, from, interpolation: "nearest", frame: 0 };
      const label = 60 + target[0];
      assert.equal(createGridSampler(first, second, request)(position.xyz), label);
      const probe = createComparison(volumes.a, volumes.b, request).probe({ from, position, frameA: 0, frameB: 0 });
      assert.deepEqual(probe[to].location.nearestStoredVoxel, target);
      const pair = capturePairedFinding(volumes.a, volumes.b, { ...options, registration, from,
        [from]: captureViewerState(first, { source: expected[from], position }),
        [to]: captureViewerState(second, { source: expected[to], position: { ...position, xyz: target } }) });
      const saved = JSON.parse(JSON.stringify(pair));
      assert.equal(verifyPairedFinding(volumes.a, volumes.b, { ...expected, registration }, saved)[to].value, label);
    }
  }
});

test("a cropped NIfTI retains the stored cursor even when its world coordinate rounds to a tie", () => {
  const scan = z => decodeNifti(new Uint8Array(niftiFixture([8, 9, 10], [1, 1, 1], 1,
    [[1, 0, 0, 100], [0, 1, 0, 100], [0, 0, 1, z]], (i, j, k) => i + 8 * j + 72 * k)));
  const pair = createComparison(scan(101), scan(100), { registration: "same-world" });
  const probe = (space, xyz) => pair.probe({ from: "a", position: { space, xyz }, frameA: 0, frameB: 0 });
  for (const x of [.7 - .2, .5, .5 + 2 ** -53, 1.5 - 2 ** -52, 1.5, 1.5 + 2 ** -52]) {
    const { a, b } = probe("storedVoxel", [x, 0, 0]);
    assert.deepEqual(a.location.worldMM, [100.5 + Math.floor(x), 100, 101]);
    assert.deepEqual([a.value, b.value], [Math.round(x), 72 + Math.round(x)]);
  }
  assert.equal(probe("worldMM", [100.5, 100, 101]).b.value, 73);
});

test("decimal spacing, permuted sums and displacement addition keep exact half ties", () => {
  const diagonal = step => [[step, 0, 0, 100], [0, 1, 0, 0], [0, 0, 1, 0]];
  function check(first, second, xyz, voxel, dx) {
    const dimensions = [4, 4, 4];
    const grid = affineMM => createScalarImage({ dimensions, affineMM, read: i => i });
    const a = grid(first), b = grid(second);
    const registration = dx == null ? "same-world" : {
      deformation: { id: "shift", revision: "1" },
      aToB: createDisplacementField({ dimensions, affineMM: first,
        vectorsMM: Float64Array.from({ length: 3 * 64 }, (_, i) => i % 3 ? 0 : dx) })
    };
    const position = { space: "storedVoxel", xyz };
    const probe = createComparison(a, b, { registration }).probe({ from: "a", position, frameA: 0, frameB: 0 });
    assert.deepEqual(probe.b.location.nearestStoredVoxel, voxel);
    const label = voxel[0] + 4 * voxel[1] + 16 * voxel[2];
    assert.equal(createGridSampler(a, b, { registration, interpolation: "nearest", frame: 0 })(xyz), label);
    const pair = capturePairedFinding(a, b, { ...options, registration,
      a: captureViewerState(a, { source: sourceA, position }),
      b: captureViewerState(b, { source: sourceB, position: { ...position, xyz: voxel } }) });
    assert.equal(verifyPairedFinding(a, b, { ...expected, registration }, JSON.parse(JSON.stringify(pair))).b.value, label);
  }
  check(diagonal(1.2), diagonal(.8), [1, 0, 0], [2, 0, 0]);
  check(diagonal(.6), diagonal(1), [1, 0, 0], [1, 0, 0], -.1);
  check(diagonal(.4), diagonal(.8), [2, 0, 0], [2, 0, 0], .4);
  // X shares its origin but the shear also depends on Y. Relative to the
  // second grid, x - y/2 is .5 - 2^-54 + 2^-53, just above the boundary.
  check([[.5 - 2 ** -54, 0, 0, 100], [0, -1 - 2 ** -52, 0, 101], [0, 0, 1, 100]],
    [[1, .5, 0, 100], [0, 1, 0, 100], [0, 0, 1, 100]], [1, 1, 0], [1, 0, 0]);
  // Same X and Y origins, but a sum of two columns supplies Y.
  check([[.5 - 2 ** -54, 0, 0, 100], [1, -1 - 2 ** -52, 0, 100], [0, 0, 1, 101]],
    [[1, .5, 0, 100], [0, 1, 0, 100], [0, 0, 1, 100]], [1, 1, 0], [1, 0, 1]);
  // Half the same columns in a different order. Both X sums mean the
  // same thing, but .35 + .1 + .05 and .35 + .05 + .1 round differently.
  check([[.35, .1, .05, 100], [0, 0, .5, 0], [0, .5, 0, 0]],
    [[.7, .1, .2, 100], [0, 1, 0, 0], [0, 0, 1, 0]], [1, 1, 1], [1, 1, 1]);
});

test("inverse registration preserves the original cursor at oblique ties and adjacent world points", () => {
  const grid = (x, y, z) => createScalarImage({ dimensions: [16, 16, 2], read: i => 1 + i,
    affineMM: [[1, 0, 0, x], [0, 1, 0, y], [0, 0, 1, z]] });
  const left = grid(0, 0, 0);
  const registration = { aToB: [[1.125, -.5, 0, -80], [.5, 1.125, 0, 84], [0, 0, 1, 0]] };
  const request = { registration, from: "b", frame: 0, interpolation: "nearest" };
  const position = { space: "storedVoxel", xyz: [0, 0, 0] };
  function check(origin, voxel) {
    const right = grid(...origin);
    const value = voxel ? 1 + voxel[0] + 16 * voxel[1] : null;
    const { a } = createComparison(left, right, { registration }).probe({ from: "b", position, frameA: 0, frameB: 0 });
    assert.deepEqual(a.location.nearestStoredVoxel, voxel);
    assert.equal(a.value, value);
    assert.equal(createGridSampler(right, left, request)(position.xyz), value);
    const plane = { origin, column: [1, 0, 0], row: [0, 1, 0], width: 1, height: 1 };
    const { data, valid } = reslice(left, plane, request);
    assert.equal(valid[0] ? data[0] : null, value);
    if (!voxel) return;
    const stateA = xyz => captureViewerState(left, { source: sourceA, position: { ...position, xyz } });
    const pair = capturePairedFinding(left, right, { ...options, registration, from: "b",
      a: stateA(voxel), b: captureViewerState(right, { source: sourceB, position }) });
    const saved = JSON.parse(JSON.stringify(pair));
    assert.equal(verifyPairedFinding(left, right, { ...expected, registration }, saved).a.value, value);
    if (value === 194) {
      saved.a = { ...saved.a, state: stateA([0, 11, 0]), value: 177 };
      assert.throws(() => parsePairedFinding(saved), /anchor/);
    }
  }
  // A(.5, 11.5, .25) projects exactly to this point in B. One step here
  // is one representable number. The signs of the dot products with
  // (9,4) and (-4,9) determine the two nearest stored indices.
  const step = 2 ** -46;
  for (const u of [0, -step, step]) for (const v of [0, -step, step]) {
    check([-85.1875 + u, 97.1875 + v, .25], [9 * u + 4 * v < 0 ? 0 : 1, 9 * v - 4 * u < 0 ? 11 : 12, 0]);
  }
  check([-80.8125, 84.3125, .25], [0, 1, 0]);
  check([-80.8125 - step, 84.3125, .25], null);
  check([-62.8125, 92.3125, .25], null); // i = 15.5, the excluded upper edge.
});

test("opposite rotations leave the other boundary coordinate untouched", () => {
  const left = createScalarImage({ dimensions: [2, 2, 1], read: i => i + 1,
    affineMM: [[1.125, -.5, 0, -20], [.5, 1.125, 0, 30], [0, 0, 1, 0]] });
  const registration = { aToB: [[1.125, .5, 0, 0], [-.5, 1.125, 0, 0], [0, 0, 1, 0]] };
  // Together these maps scale X and Y by 97/64. At the lower-left
  // corner, stepping one binary64 number up in Y must leave X at -.5.
  const origin = [-8.2578125, 42.9921875 + 2 ** -47, .25];
  const plane = { origin, column: [1, 0, 0], row: [0, 1, 0], width: 1, height: 1 };
  const result = reslice(left, plane, { from: "b", registration, frame: 0, interpolation: "nearest" });
  assert.equal(result.data[0], 1);
});

test("a forward registration preserves adjacent points even when the mapped coordinates round together", () => {
  const aToB = [[1.125, -.5, 0, -80], [.5, 1.125, 0, 84], [0, 0, 1, 0]];
  const right = createScalarImage({ dimensions: [2, 2, 1], affineMM: aToB, read: i => i + 1 });
  const position = { space: "storedVoxel", xyz: [0, 0, 0] };
  const registration = { aToB };
  // The registration equals the partner's voxel-to-world affine, so the
  // original mm values are also the exact continuous partner indices.
  for (const [x, value] of [[-.5 - 2 ** -53, null], [-.5, 1], [-.5 + 2 ** -54, 1], [.5 - 2 ** -54, 1], [.5, 2]]) {
    const left = createScalarImage({ dimensions: [1, 1, 1], read: () => 1,
      affineMM: [[1, 0, 0, x], [0, 1, 0, -.5], [0, 0, 1, 1/3]] });
    const probe = createComparison(left, right, { registration }).probe({ from: "a", position, frameA: 0, frameB: 0 });
    assert.equal(probe.b.value, value);
    assert.equal(createGridSampler(left, right, { registration, interpolation: "nearest", frame: 0 })(position.xyz), value);
  }
});

test("oblique nearest samples agree from preview through paired replay on a resident image", async () => {
  const scan = scale => new Uint8Array(niftiFixture([16, 16, 2], [1, 1, 1], 2,
    [[1.125 * scale, -.5, 0, 0], [.5 * scale, 1.125, 0, 0], [0, 0, 1, 0]],
    (i, j, k, t) => i + 10 * j + 1000 * k + 2000 * t));
  const fine = decodeNifti(scan(.5));
  const bytes = scan(1);
  const resident = decodeNifti(bytes);
  const reader = { size: bytes.length, read: async (at, count) => bytes.slice(at, at + count) };
  const limits = { signal: new AbortController().signal, maxBytes: 3072, chunkBytes: 160 };
  const position = { space: "storedVoxel", xyz: [1, 15, 0] };
  // Exactly halfway between i=0 and i=1 at j=15 on the coarse image.
  const world = { space: "worldMM", xyz: [-6.9375, 17.125, 0] };
  const anchor = captureViewerState(fine, { position, source: sourceA });
  assert.deepEqual(anchor.worldMM, world.xyz);
  let preview;
  const full = await loadProgressiveNifti(reader, {
    ...limits, maxPreviewBytes: 1376, onPreview(image) { preview = image.sample(world); }
  });
  assert.equal(preview, 151);
  const series = await openNiftiSeries(reader, limits);
  try {
    await series.loadFrame(0);
    assert.deepEqual(await series.sampleSignal(world, { maxSamples: 2 }),
      [{ frame: 0, value: 151 }, { frame: 1, value: 2151 }]);
    for (const coarse of [resident, full, series]) {
      const partner = captureViewerState(coarse, { source: sourceB, position: world });
      assert.deepEqual(partner.storedVoxel, [1, 15, 0]);
      const probe = createComparison(fine, coarse, expected).probe({ from: "a", position, frameA: 0, frameB: 0 });
      assert.equal(probe.b.value, 151);
      const sample = createGridSampler(fine, coarse, { registration: "same-world", frame: 0, interpolation: "nearest" });
      assert.equal(sample(position.xyz), 151);
      const pair = capturePairedFinding(fine, coarse, { ...options, a: anchor, b: partner });
      const replay = JSON.parse(JSON.stringify(pair));
      assert.equal(verifyPairedFinding(fine, resident, expected, replay).b.value, 151);
      // A record made with the lower neighbour can have a self-consistent
      // partner position and value, yet disagree with the registered anchor.
      replay.b.state = captureViewerState(coarse, {
        source: sourceB, position: { space: "storedVoxel", xyz: [0, 15, 0] }
      });
      replay.b.value = 150;
      assert.throws(() => verifyPairedFinding(fine, resident, expected, replay), /anchor/);
    }
  } finally {
    series.dispose();
  }
});

for (const delta of [1e-7, 1e-12]) test(`capture checks a live partner shifted by ${delta} mm`, () => {
  const host = {
    ...a,
    locate(position) {
      const result = a.locate(position);
      const [x, y, z] = result.worldMM;
      return { ...result, worldMM: [x - delta, y, z] };
    }
  };
  // The canonical 3 mm rounds up to B(2). The live point selects B(1).
  const anchor = state(host, sourceA, 3, 1);
  assert.deepEqual(anchor.worldMM, [3, 0, 0]);
  for (const registration of ["same-world", { aToB: [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0]] }]) {
    const saved = capturePairedFinding(a, b, { ...options, registration });
    assert.throws(() => verifyPairedFinding(host, b, { ...expected, registration }, saved), /anchor/);
    assert.throws(() => capturePairedFinding(host, b, { ...options, a: anchor, registration }), /anchor/);
  }
});

test("a host cursor move before saving the pair cannot silently select another valid pair", () => {
  const left = structuredClone(a.locate({ space: "storedVoxel", xyz: [3, 0, 0] }));
  const right = structuredClone(b.locate({ space: "storedVoxel", xyz: [2, 0, 0] }));
  const selected = {
    ...options,
    a: state({ ...a, locate: () => left }, sourceA, 3, 1),
    b: state({ ...b, locate: () => right }, sourceB, 2, 0)
  };
  for (const cursor of [left, right]) {
    cursor.nearestStoredVoxel[0] = 0;
    cursor.worldMM[0] = 0;
  }
  const pair = capturePairedFinding(a, b, selected);
  assert.deepEqual([pair.a.value, pair.b.value], [9, 102]);
  assert.deepEqual(verifyPairedFinding(a, b, expected, JSON.parse(JSON.stringify(pair))), pair);
});

test("a pair cannot be saved or reopened if reading its partner invalidates the live anchor", () => {
  const pair = capturePairedFinding(a, b, { ...options, note: undefined });
  assert.equal(pair.note, "");
  let calibrated = true;
  const left = { ...a, locate(position) {
    const point = a.locate(position);
    return calibrated ? point : { ...point, worldMM: null };
  } };
  const right = { ...b, sample(position, frame) {
    calibrated = false;
    return b.sample(position, frame);
  } };
  assert.throws(() => capturePairedFinding(left, right, options), /anchor/);
  calibrated = true;
  assert.throws(() => verifyPairedFinding(left, right, expected, pair), /anchor/);
});

test("the live partner can reuse the host's world buffer without overwriting its input", () => {
  const world = [];
  const left = { ...a, locate(position) {
    const location = a.locate(position);
    Object.assign(world, location.worldMM);
    return { ...location, worldMM: world };
  } };
  const right = { ...b, locate(position) {
    world.fill(0);
    return b.locate(position);
  } };
  const pair = capturePairedFinding(left, right, options);
  assert.deepEqual([pair.a.value, pair.b.value], [9, 102]);
  assert.deepEqual(verifyPairedFinding(left, right, expected, pair), pair);
});

test("reverse anchor uses the inverse registration and retains a static boundary view", () => {
  const aToB = [[1, 0, 0, 1], [0, 1, 0, 0], [0, 0, 1, 0]];
  const pair = capturePairedFinding(a, b, {
    ...options, from: "b", registration: { aToB }, segmentation,
    view: { ...view, boundaries: true, mode: "flicker" }
  });
  aToB[0][3] = 8;
  assert.equal(pair.registration.aToB[0][3], 1);
  assert.ok(Object.isFrozen(pair.segmentation) && Object.isFrozen(pair.registration.aToB[0]));
  const trusted = { ...expected, registration: { aToB: [[1, 0, 0, 1], [0, 1, 0, 0], [0, 0, 1, 0]] } };
  assert.deepEqual(verifyPairedFinding(a, b, { ...trusted, segmentation }, JSON.parse(JSON.stringify(pair))), pair);
  assert.throws(() => verifyPairedFinding(a, b, trusted, pair), /Segmentation source/);
  for (const changed of [{ ...segmentation, id: "other" }, { ...segmentation, revision: "4" }]) {
    assert.throws(() => verifyPairedFinding(a, b, { ...trusted, segmentation: changed }, pair), /Segmentation source/);
  }
  const { segmentation: omitted, ...missing } = pair;
  assert.deepEqual(omitted, segmentation);
  assert.throws(() => parsePairedFinding(missing));
  assert.throws(() => parsePairedFinding({ ...pair, segmentation: { id: "labels" } }));
  assert.throws(() => parsePairedFinding({ ...pair, view: { ...pair.view, autoplay: true } }));
});

test("both sides must still match, even if the other sample is unchanged", () => {
  const pair = capturePairedFinding(a, b, options);
  const changed = { ...sourceB, revision: "3" };
  assert.throws(() => verifyPairedFinding(a, b, { ...expected, a: sourceB }, pair));
  assert.throws(() => verifyPairedFinding(a, b, { ...expected, b: changed }, pair));
  assert.throws(() => verifyPairedFinding(image(2), b, expected, pair));
  assert.throws(() => verifyPairedFinding(a, image(2, 101), expected, pair));
  assert.throws(() => verifyPairedFinding(a, b, expected,
    { ...pair, a: { ...pair.a, state: { ...pair.a.state, frame: 0 } } }));
  const unknown = image(1, 0, 0);
  assert.throws(() => capturePairedFinding(unknown, b, { ...options, a: state(unknown, sourceA, 3, 1) }));
});

test("strict fields, explicit registration and comparable units for difference mode", () => {
  const pair = capturePairedFinding(a, b, options);
  const difference = { ...view, mode: "difference" };
  assert.equal(capturePairedFinding(a, b, { ...options, view: difference, commonUnits: true }).view.mode,
    "difference");
  for (const patch of [
    { version: 2 }, { kind: "other" }, { registration: null }, { registration: { aToB: [] } },
    { registration: { aToB: [[1, 0, 0, 8], [0, 1, 0, 0], [0, 0, 1, 0]] } },
    { from: "unknown" }, { commonUnits: 1 }, { view: difference }, { segmentation },
    { view: { ...view, tileSize: 0 } }, { view: { ...view, mode: "script" } },
    { note: "x".repeat(2049) }, { pixels: [] }, { b: { ...pair.b, note: "unexpected" } }
  ]) {
    assert.throws(() => parsePairedFinding({ ...pair, ...patch }));
  }
});

test("a matching landmark cannot authorize a different registration or units policy", () => {
  const registration = { aToB: [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0]] };
  const pair = capturePairedFinding(a, b, { ...options, registration });
  const trusted = { ...expected, registration };
  // 3-row host matrix and canonical 4-row saved matrix are equivalent.
  assert.deepEqual(verifyPairedFinding(a, b, trusted, pair), pair);
  assert.throws(() => verifyPairedFinding(a, b, expected, pair), /Registration/);
  // A shear preserves every point on the sampled X axis but alters other rows.
  const changed = { ...pair, registration: { aToB: [[1, 1e-9, 0, 0], ...registration.aToB.slice(1)] } };
  assert.equal(parsePairedFinding(changed).b.value, pair.b.value);
  assert.throws(() => verifyPairedFinding(a, b, trusted, changed), /Registration/);
  assert.throws(() => verifyPairedFinding(a, b, trusted, { ...pair, commonUnits: true }), /Common units/);
});

function displacement(dx) {
  return createDisplacementField({
    dimensions: [3, 1, 1], affineMM: [[3, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0]],
    vectorsMM: Float32Array.of(0, 0, 0, dx, 0, 0, 1, 0, 0)
  });
}

const deformation = { id: "registration-47", revision: "v2" };

test("dense records carry only an opaque mapping reference and check the nearest partner on its own grid", () => {
  // A(3) maps to 3.25 mm. Its nearest B centre is 4 mm, a 0.75 mm difference.
  const registration = { deformation: { ...deformation }, aToB: displacement(.25) };
  const pair = capturePairedFinding(a, b, { ...options, registration });
  registration.deformation.revision = "v3";
  const saved = JSON.parse(JSON.stringify(pair));
  assert.deepEqual(saved.registration, { deformation });
  assert.ok(Object.isFrozen(pair.registration.deformation));
  assert.deepEqual(parsePairedFinding(saved), pair);
  const trusted = { ...expected, registration: { deformation, aToB: displacement(.25) } };
  assert.deepEqual(verifyPairedFinding(a, b, trusted, saved), pair);
  assert.throws(() => verifyPairedFinding(a, b, { ...expected, registration }, saved), /Registration/);
  assert.throws(() => verifyPairedFinding(a, b, expected, saved), /Registration/);
  assert.throws(() => verifyPairedFinding(a, b, { ...expected, registration: saved.registration }, saved), /live/);
  for (const changed of [
    { deformation, aToB: [] }, { deformation: { ...deformation, vectorsMM: [] } },
    { deformation: { ...deformation, id: "/a/scan" } }
  ]) assert.throws(() => parsePairedFinding({ ...saved, registration: changed }));
});

test("live deformation verification recomputes the link even for valid samples and matching IDs", () => {
  const registration = { deformation, aToB: displacement(.25) };
  const pair = capturePairedFinding(a, b, { ...options, registration });
  const trusted = { ...expected, registration };
  const changed = { ...trusted, registration: { deformation, aToB: displacement(-1) } };
  assert.throws(() => verifyPairedFinding(a, b, changed, pair), /anchor/);
  const other = capturePairedFinding(a, b, { ...options, registration: changed.registration,
    b: state(b, sourceB, 1, 0) });
  assert.throws(() => verifyPairedFinding(a, b, trusted, other), /anchor/);
  assert.throws(() => capturePairedFinding(a, b, { ...options, registration, b: other.b.state }), /anchor/);
  assert.throws(() => verifyPairedFinding(a, b, trusted, { ...pair, from: "b" }), /missing-direction/);
  assert.throws(() => capturePairedFinding(a, b, { ...options, registration, from: "b" }), /missing-direction/);
  const reverse = { deformation, bToA: displacement(-2) };
  const reversePair = capturePairedFinding(a, b, { ...options, from: "b", registration: reverse });
  assert.deepEqual(verifyPairedFinding(a, b, { ...expected, registration: reverse }, reversePair), reversePair);
});

test("equal partner intensities never substitute for the mapped voxel at parse or live verification", () => {
  const flat = { ...b, sample: () => 12 };
  const pair = capturePairedFinding(a, flat, options);
  const changed = { ...pair.b, state: state(flat, sourceB, 1, 0) };
  assert.throws(() => parsePairedFinding({ ...pair, b: changed }), /anchor/);
  const registration = { deformation, aToB: displacement(.25) };
  const dense = capturePairedFinding(a, flat, { ...options, registration });
  const decoded = parsePairedFinding({ ...dense, b: changed });
  assert.throws(() => verifyPairedFinding(a, flat, { ...expected, registration }, decoded), /anchor/);
});
