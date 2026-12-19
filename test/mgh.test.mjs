// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import test from "node:test";
import {
  captureFinding, captureViewerState, createClassicImage, createScalarImage, createSurfaceLink,
  decodeMgh, measureVoxel, parseViewerState, restoreViewerState, verifyFinding
} from "../build/geometry/index.mjs";
import { mghFixture } from "./mgh-fixture.mjs";

const source = { id: "cortex", revision: "1" };
const world = xyz => ({ space: "worldMM", xyz });
const stored = xyz => ({ space: "storedVoxel", xyz });

test("MGH scanner and tkregister coordinates agree at all stored centres across four scalar types", () => {
  for (const type of [0, 1, 3, 4]) {
    const bytes = mghFixture(type);
    const original = bytes.slice();
    const image = decodeMgh(bytes);
    assert.deepEqual(image.dimensions, [3, 4, 5]);
    assert.deepEqual(image.rasDimensions, [5, 3, 4]);
    assert.equal(image.frames, 2);
    assert.equal(image.timing, null);
    const vertices = [];
    for (let n = 0; n < 120; n++) {
      const i = n % 3, j = Math.floor(n / 3) % 4, k = Math.floor(n / 12) % 5;
      const xyz = [11 + 4 * (k - 2.5), -7 + 2 * (i - 1.5), 10 - 3 * (j - 2)];
      const frame = Math.floor(n / 60);
      if (!frame) vertices.push(3 - 2 * i, 4 * k - 10, 6 - 3 * j);
      assert.deepEqual(image.locate(world(xyz)).nearestStoredVoxel, [i, j, k]);
      assert.deepEqual(image.locate(stored([i, j, k])).worldMM, xyz);
      const expected = type === 0 ? n + 128 : type === 1 ? n - 70000 : type === 3 ? n / 8 - 1 : n - 60;
      assert.equal(image.sample(world(xyz), frame), expected);
    }
    const link = createSurfaceLink({ vertices }, image, {
      registration: { surfaceToWorld: image.surfaceToWorld }, maxDistanceMM: 0
    });
    for (let n = 0; n < 60; n++) {
      const p = link.probeVertex(n);
      assert.deepEqual(p.location.nearestStoredVoxel, [n % 3, Math.floor(n / 3) % 4, Math.floor(n / 12)]);
      assert.equal(link.probeVolume(world(p.worldMM)).vertex, n);
    }
    assert.equal(image.sample(stored([0, 0, 5])), null);
    assert.throws(() => image.sample(stored([0, 0, 0]), 2), RangeError);
    assert.deepEqual(bytes, original);
  }
});

test("MGH and host-provided affine images preserve findings without inventing NIfTI forms", () => {
  const bytes = mghFixture();
  const image = decodeMgh(bytes);
  const position = world([9, -8, 7]);
  const state = captureViewerState(image, { source, position, frame: 1 });
  assert.equal(state.grid.form, "affine");
  assert.equal(state.grid.code, null);
  assert.deepEqual(state.storedVoxel, [1, 3, 2]);
  const record = JSON.parse(JSON.stringify(captureFinding(image, source, state)));
  assert.equal(verifyFinding(image, source, record).value, 34);
  assert.deepEqual(measureVoxel(image, position, [0, 1]).samples.map(s => s.value), [-26, 34]);
  const options = { dimensions: image.dimensions, frames: 2, affineMM: image.transform.affineMM,
    read: n => n - 60 };
  assert.equal(verifyFinding(createScalarImage(options), source, record).value, 34);
  for (const change of [{ units: "m" }, { code: 1 }, { form: "qform" }, { affine: null }]) {
    assert.throws(() => parseViewerState({ ...state, grid: { ...state.grid, ...change } }), /transform/);
  }
  new DataView(bytes.buffer, bytes.byteOffset).setFloat32(78, 12);
  assert.throws(() => restoreViewerState(decodeMgh(bytes), source, state), /geometry/);
  bytes[284 + 2 * 94 + 1] = 21;
  assert.throws(() => verifyFinding(image, source, record), /value/);
  assert.throws(() => createScalarImage({ ...options, frames: 0 }), RangeError);
  assert.throws(() => createScalarImage({ ...options, affineMM: [] }), RangeError);
  assert.throws(() => createScalarImage({ ...options, read: null }), TypeError);
});

test("reject ambiguous, malformed or truncated MGH before exposing a sampler", () => {
  const data = mghFixture();
  for (const end of [0, 283, 284 + 2 * 120 - 1]) assert.throws(() => decodeMgh(data.subarray(0, end)), RangeError);
  assert.ok(decodeMgh(data.subarray(0, 284 + 2 * 120)));
  for (const [offset, value] of [[0, 2], [4, -1], [12, 0x7fffffff], [16, 0], [20, 2], [28, 0],
    [30, 0], [34, -1], [38, NaN], [46, 0], [78, Infinity]]) {
    const raw = data.slice();
    const view = new DataView(raw.buffer);
    if (offset < 28) view.setInt32(offset, value);
    else if (offset === 28) view.setInt16(offset, value);
    else view.setFloat32(offset, value);
    assert.throws(() => decodeMgh(raw), RangeError);
  }
});

test("classic scalar bridge rejects colour, bad strides, missing units and wrong source types", () => {
  const axis = { space_length: 2, step: 1, direction_cosines: [1, 0, 0], offset: 1 };
  const volume = { type: "minc", data: new Uint8Array(8), header: { order: ["zspace", "yspace", "xspace"],
    xspace: axis, yspace: axis, zspace: axis } };
  assert.throws(() => createClassicImage(volume, {}), /millimetres/);
  const adapt = v => createClassicImage(v, { units: "mm" });
  assert.throws(() => adapt(volume), /strides/);
  for (const order of [["xspace", "yspace"], ["xspace", "yspace", "xspace"], ["xspace", "yspace", "time"]]) {
    assert.throws(() => adapt({ ...volume, header: { ...volume.header, order } }), /axis order/);
  }
  assert.throws(() => adapt({ ...volume, type: "nifti" }), /scalar/);
  assert.throws(() => adapt({ ...volume, header: { ...volume.header, datatype: "rgb8" } }), /scalar/);
});

function singleVoxelHeader() {
  const axis = direction_cosines => ({ space_length: 1, step: 1, direction_cosines, offset: 1 });
  return {
    order: ["zspace", "yspace", "xspace"], voxel_origin: { x: 0, y: 0, z: 0 },
    xspace: axis([1,0,0]), yspace: axis([0,1,0]), zspace: axis([0,0,1])
  };
}

test("classic DICOM distinguishes a width-one threshold from a collapsed or invalid window", () => {
  const volume = { type: "dicom", data: Int16Array.of(-10), header: singleVoxelHeader() };
  const adapt = (window, photometric = "MONOCHROME1") =>
    createClassicImage({ ...volume, dicom: { window, photometric } }, { units: "mm" });
  const threshold = adapt({ center: -10, width: 1 });
  assert.deepEqual(threshold.presentation.window, [-10.5, -10.5]);
  assert.equal(threshold.sample(stored([0,0,0])), -10);
  assert.throws(() => adapt(null, "RGB"), /monochrome/);
  for (const window of [null, { center: 0, width: 0 }, { center: NaN, width: 2 }, { center: 1e30, width: 2 }]) {
    assert.throws(() => adapt(window), /display window/);
  }
});

test("a resident MINC NaN remains distinct from an unavailable voxel", () => {
  const volume = { type: "minc", data: Float32Array.of(NaN), header: singleVoxelHeader() };
  const image = createClassicImage(volume, { units: "mm" });
  assert.ok(Number.isNaN(image.sample(stored([0,0,0]))));
  assert.equal(image.sample(stored([1,0,0])), null);
  assert.equal(measureVoxel(image, stored([0,0,0]), [0]).samples[0].value, null);
});
