// SPDX-License-Identifier: AGPL-3.0-or-later
import test from "node:test";
import assert from "node:assert/strict";
import { createNiftiGeometry } from "../build/geometry/nifti-volume.mjs";
import { decodeNifti } from "../build/geometry/nifti-codec.mjs";
import { loadProgressiveNifti, openNiftiSeries } from "../build/geometry/progressive.mjs";
import niftiFixture from "./nifti1-fixture.js";
import { createScalarImage } from "../build/geometry/scalar-image.mjs";
import { createComparison } from "../build/geometry/comparison.mjs";
import { createGridSampler } from "../build/geometry/reslice.mjs";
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

test("capture checks the live partner even within the portable world-coordinate tolerance", () => {
  const host = {
    ...a,
    locate(position) {
      const result = a.locate(position);
      const [x, y, z] = result.worldMM;
      return { ...result, worldMM: [x - 1e-7, y, z] };
    }
  };
  // The canonical 3 mm rounds up to B(2). The live 2.9999999 mm selects B(1).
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
