// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import test from "node:test";
import { decodeNifti } from "../build/geometry/index.mjs";
import { captureSession, restoreSession, normalizeVolumeDisplay } from "../build/viewer/state.mjs";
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
