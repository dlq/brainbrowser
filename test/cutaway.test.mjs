// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import test from "node:test";
import { captureFinding, verifyFinding } from "../build/geometry/finding.mjs";
import { decodeNifti } from "../build/geometry/index.mjs";
import { captureSession, restoreSession, normalizeVolumeDisplay, captureSelection, prepareFindingRestore, prepareDisplayUpdate } from "../build/viewer/state.mjs";
import { defaultSliceDisplay } from "../build/viewer/slice-layout.mjs";
import { defaultVolumeDisplay } from "../build/viewer/volume3d.mjs";
import niftiFixture from "./nifti1-fixture.js";

const source = { id: "cutaway", revision: "1" };
const position = { space: "storedVoxel", xyz: [1, 2, 3] };
const settings = { ...defaultVolumeDisplay, cutaway: [1, -1, 1] };
const image = rows => decodeNifti(new Uint8Array(niftiFixture([5, 7, 9], [1, 1, 1], 1, rows, () => 1)));

test("world cuts retain the original session shape and native cuts keep their basis", () => {
  const grid = image([[0, -1, 0.75, 10], [1, 0, 0, 20], [0, 0, 1, 30]]);
  for (const cutawaySpace of ["worldMM", "rasVoxel"]) {
    const scene = { ...settings, cutawaySpace };
    const state = captureSession(grid, source, position, 0, defaultSliceDisplay, "only", scene);
    const saved = JSON.parse(JSON.stringify(state));
    const expected = cutawaySpace === "worldMM" ? settings : scene;
    assert.deepEqual(saved.volume.settings, expected);
    assert.deepEqual(restoreSession(grid, source, saved).scene.settings, expected);
  }
  for (const cutawaySpace of [null, "storedVoxel", "unknown", undefined]) {
    assert.throws(() => normalizeVolumeDisplay({ ...settings, cutawaySpace }), /cutaway space/);
  }
  assert.throws(() => normalizeVolumeDisplay({ ...settings, extra: true }), /session fields/);
});

test("an ambiguous orientation admits world cuts and rejects native cuts before restore", () => {
  const grid = image([[1, -1, 0, 0], [1, 1, 0, 0], [0, 0, 1, 0]]);
  assert.equal(grid.rasDimensions, null);
  const state = captureSession(grid, source, position, 0, defaultSliceDisplay, "only", settings);
  assert.deepEqual(restoreSession(grid, source, state).scene.settings, settings);
  const native = structuredClone(state);
  native.volume.settings.cutawaySpace = "rasVoxel";
  assert.throws(() => restoreSession(grid, source, native), /orientation unavailable/);
});

test("session restore rejects invalid displays without echoing private fields", () => {
  const grid = image([[1,0,0,0], [0,1,0,0], [0,0,1,0]]);
  const state = captureSession(grid, source, position, 0, defaultSliceDisplay, "only", settings);
  const privatePath = "private/scan.nii";
  const volume = changes => ({ volume: { ...state.volume, settings: { ...settings, ...changes } } });
  for (const change of [
    { version: 2 }, { kind: privatePath }, { path: privatePath },
    { lightbox: defaultSliceDisplay.lightbox }, { volume: { ...state.volume, mode: privatePath } },
    volume({ camera: { ...settings.camera, url: privatePath } }),
    volume({ camera: { ...settings.camera, pitch: 91 } }),
    volume({ camera: { ...settings.camera, zoom: 0 } }),
    volume({ cutaway: [1, 0, 1] }), volume({ cutaway: [1, 1] })
  ]) {
    assert.throws(() => restoreSession(grid, source, { ...state, ...change }),
      e => (e instanceof TypeError || e instanceof RangeError) && !e.message.includes(privatePath));
  }
  assert.deepEqual(restoreSession(grid, source, state).scene.settings, settings);
});

test("finding preparation validates the recorded location before reading the frame", () => {
  const grid = image([[1,0,0,0], [0,1,0,0], [0,0,1,0]]);
  const finding = captureFinding(grid, source, captureSelection(grid, source, position, 0, defaultSliceDisplay));
  const noSamples = { ...grid, sample() { assert.fail("read before frame seek"); } };
  const prepared = prepareFindingRestore(noSamples, source, finding);
  assert.deepEqual(prepared.saved, finding);
  assert.deepEqual(prepared.point, position);
  assert.deepEqual(prepared.settings, defaultSliceDisplay);
  assert.equal(prepared.frame, 0);
  assert.deepEqual(verifyFinding(grid, source, prepared.saved), finding);
  assert.throws(() => prepareFindingRestore(noSamples, { ...source, revision: "2" }, finding), /source or revision/i);
});

test("pending display validation preserves separate live settings and rejects invalid lightbox bounds", () => {
  const grid = image([[1,0,0,0], [0,1,0,0], [0,0,1,0]]);
  const pending = { ...defaultSliceDisplay, layout: "coronal", zoom: 2 };
  const update = { window: [-10, 50] };
  const visible = prepareDisplayUpdate(defaultSliceDisplay, update);
  const staged = prepareDisplayUpdate(pending, update, () => ({ image: grid, position }));
  assert.equal(visible.layout, "three");
  assert.equal(staged.layout, "coronal");
  assert.equal(staged.zoom, 2);
  assert.deepEqual(staged.window, visible.window);
  assert.equal(pending.window, null);
  assert.equal(defaultSliceDisplay.window, null);
  assert.throws(() => prepareDisplayUpdate(pending, {
    layout: "lightbox", lightbox: { ...pending.lightbox, first: 99 }
  }, () => ({ image: grid, position })), /First lightbox slice outside the image/);
  assert.throws(() => prepareDisplayUpdate(pending, { window: [5, 4] }), /increasing intensity window/);
});


test("pending display preparation resolves the current image and position after normalization", () => {
  const grid = image([[1,0,0,0], [0,1,0,0], [0,0,1,0]]);
  const disposed = new Error("Viewer disposed");
  let live = true;
  const pending = () => {
    if (!live) throw disposed;
    return { image: grid, position };
  };
  assert.throws(() => prepareDisplayUpdate(defaultSliceDisplay, {
    get zoom() { live = false; return 2; }
  }, pending), error => error === disposed);
  // Invalid display options fail before any live viewer lookup.
  assert.throws(() => prepareDisplayUpdate(defaultSliceDisplay, { zoom: 0 }, pending), /Invalid slice display/);
  let point = position;
  assert.throws(() => prepareDisplayUpdate(defaultSliceDisplay, {
    get zoom() { point = { space: "storedVoxel", xyz: [99, 2, 3] }; return 2; }
  }, () => ({ image: grid, position: point })), /Selection outside the image/);
});
