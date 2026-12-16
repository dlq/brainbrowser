// SPDX-License-Identifier: AGPL-3.0-or-later
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { loadProgressiveNifti } from "../build/geometry/progressive.mjs";

// Reuse the exact phantom generator used by both browser pages.
const script = readFileSync(new URL("./nifti1-fixture.js", import.meta.url), "utf8");
const fixture = runInNewContext(script + "\nniftiFixture");
function bytes(frames = 4) {
  return new Uint8Array(fixture([5, 7, 4], [2, 3, 4], frames,
    [[0, -3, 0, 10], [2, 0, 0, 20], [0, 0, 4, 30]],
    (i, j, k, t) => 1000 * t + 100 * k + 10 * j + i));
}
function source(data = bytes()) {
  const requests = [];
  return {
    requests,
    size: data.length,
    async read(offset, length, signal) {
      assert.ok(!signal.aborted);
      requests.push([offset, length]);
      return data.slice(offset, offset + length);
    }
  };
}
function options() {
  return { signal: new AbortController().signal, chunkBytes: 352, maxBytes: 1472, maxPreviewBytes: 632 };
}
const point = { space: "worldMM", xyz: [4, 22, 42] };

test("preview is usable before any tail request and keeps the same selection on completion", async () => {
  const reader = source();
  let preview;
  const final = await loadProgressiveNifti(reader, {
    ...options(),
    onHeader(info) {
      assert.deepEqual(info, {
        dimensions: [5, 7, 4], frames: 4, offset: 352, frameBytes: 280, totalBytes: 1472
      });
      assert.deepEqual(reader.requests, [[0, 352]]);
    },
    async onPreview(image) {
      preview = image;
      assert.equal(image.frames, 1);
      assert.equal(image.sample(point), 321);
      assert.throws(() => image.sample(point, 1), RangeError);
      await new Promise(resolve => setImmediate(resolve));
      assert.deepEqual(reader.requests, [[0, 352], [352, 280]]);
    }
  });
  assert.deepEqual(reader.requests, [[0, 352], [352, 280], [632, 352], [984, 352], [1336, 136]]);
  assert.deepEqual(preview.locate(point), final.locate(point));
  assert.equal(final.frames, 4);
  assert.equal(final.sample(point, 3), 3321);
  assert.equal(preview.frames, 1);
  assert.equal(preview.sample(point), 321);
});

test("one-byte reads preserve signed data and consume a single contiguous range sequence", async () => {
  const data = bytes();
  new DataView(data.buffer).setInt16(352, -1337, true);
  const reader = source(data);
  const result = await loadProgressiveNifti(reader, { ...options(), chunkBytes: 1, maxBytes: 1121 });
  assert.equal(result.sample({ space: "storedVoxel", xyz: [0, 0, 0] }), -1337);
  assert.equal(reader.requests.length, data.length);
  assert.ok(reader.requests.every(([start, length], index) => start === index && length === 1));
});

test("no preview for a 3D scan or a preview above its separate budget", async () => {
  const single = bytes(1);
  new DataView(single.buffer).setInt16(40, 3, true);
  for (const data of [single, bytes()]) {
    const final = await loadProgressiveNifti(source(data), {
      ...options(), maxPreviewBytes: data === single ? 632 : 631,
      onPreview() { assert.fail("no preview expected"); }
    });
    assert.equal(final.sample(point), 321);
    assert.equal(final.frames, data === single ? 1 : 4);
  }
});

test("memory includes the active range and invalid limits fail early", async () => {
  for (const overrides of [{ maxBytes: 703 }, { maxBytes: Infinity }, { maxPreviewBytes: -1 },
    { chunkBytes: 0 }, { chunkBytes: 3.5 }]) {
    const reader = source();
    await assert.rejects(loadProgressiveNifti(reader, { ...options(), ...overrides }), RangeError);
    assert.equal(reader.requests.length, 0);
  }
  const reader = source();
  await assert.rejects(loadProgressiveNifti(reader, { ...options(), maxBytes: 1471 }), /budget/);
  assert.deepEqual(reader.requests, [[0, 352]]);
});

test("reject unsupported encodings and invalid headers before requesting any voxel bytes", async () => {
  const changes = [
    h => h.setInt32(0, 348, false), h => h.setInt32(0, 540, true), h => h.setUint8(344, 0),
    h => h.setUint8(348, 1), h => h.setFloat32(108, 368, true), h => h.setInt16(40, 5, true),
    h => h.setInt16(42, -1, true), h => h.setInt16(48, 0, true), h => h.setInt16(70, 512, true),
    h => h.setInt16(72, 8, true), h => h.setFloat32(112, 2, true), h => h.setFloat32(116, -7, true),
    h => h.setInt16(252, 1, true), h => h.setInt16(254, 0, true), h => h.setUint8(123, 0),
    h => h.setFloat32(284, 0, true), h => h.setFloat32(284, NaN, true),
    h => [42, 44, 46, 48].forEach(offset => h.setInt16(offset, 32767, true))
  ];
  for (const change of changes) {
    const data = bytes();
    change(new DataView(data.buffer));
    const reader = source(data);
    await assert.rejects(loadProgressiveNifti(reader, options()), RangeError);
    assert.deepEqual(reader.requests, [[0, 352]]);
  }
});

test("reject mismatched declared sizes and short or long ranges including late truncation", async () => {
  for (const size of [0, 1471, 1473, Number.MAX_VALUE]) {
    await assert.rejects(loadProgressiveNifti({ ...source(), size }, options()), RangeError);
  }
  for (const badOffset of [0, 352, 1336]) {
    for (const delta of [-1, 1]) {
      const reader = source();
      let seen = false;
      const changed = async (offset, length, signal) => offset === badOffset
        ? new Uint8Array(length + delta) : reader.read(offset, length, signal);
      await assert.rejects(loadProgressiveNifti({ ...reader, read: changed }, {
        ...options(), onPreview() { seen = true; }
      }), /unexpected byte count/);
      assert.equal(seen, badOffset === 1336);
    }
  }
});

test("cancellation before loading or during a blocked read prevents later publication", async () => {
  const controller = new AbortController();
  const reader = source();
  const cancelled = new Error("cancelled by host");
  const pending = loadProgressiveNifti({
    ...reader,
    read(offset, length, signal) {
      assert.equal(signal, controller.signal);
      setImmediate(() => controller.abort(cancelled));
      return new Promise(() => {});
    }
  }, { ...options(), signal: controller.signal, onHeader() { assert.fail("late header"); } });
  await assert.rejects(pending, cancelled);
  await assert.rejects(loadProgressiveNifti(reader, { ...options(), signal: controller.signal }), cancelled);
  assert.equal(reader.requests.length, 0);
});

test("aborting from the preview or rejecting a callback never starts the tail", async () => {
  const reader = source();
  const controller = new AbortController();
  await assert.rejects(loadProgressiveNifti(reader, {
    ...options(), signal: controller.signal, onPreview() { controller.abort(); }
  }), { name: "AbortError" });
  assert.deepEqual(reader.requests, [[0, 352], [352, 280]]);
  const other = source();
  await assert.rejects(loadProgressiveNifti(other, {
    ...options(), onPreview() { throw new Error("host failed"); }
  }), /host failed/);
  assert.deepEqual(other.requests, reader.requests);
});
