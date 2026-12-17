// SPDX-License-Identifier: AGPL-3.0-or-later
import test from "node:test";
import assert from "node:assert/strict";
import { createNiftiGeometry } from "../build/geometry/nifti-volume.mjs";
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
