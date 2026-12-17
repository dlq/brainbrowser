// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import test from "node:test";
import { gzipSync } from "node:zlib";
import { reportFixture } from "./report.mjs";
import { readImage } from "../build/viewer/input.mjs";
import { createIndexedGzipReader } from "../build/viewer/index.mjs";
import { loadNiftiStream } from "../build/geometry/index.mjs";

const bytes = reportFixture();
const point = { space: "storedVoxel", xyz: [1, 2, 3] };
const gzip = gzipSync(bytes);
const noop = () => {};
const config = { chunkBytes: 48, maxBytes: 4096, maxCompressedBytes: gzip.length };

test("one-shot bodies handle arbitrary boundaries, require EOF and release locks", async t => {
  for (const compression of ["none", "gzip"]) {
    const data = compression === "gzip" ? gzip : bytes;
    for (const span of [1, 91, data.length]) {
      const body = ReadableStream.from((function* () {
        for (let n = 0; n < data.length; n += span) yield data.subarray(n, n + span);
      })());
      const events = [];
      const loaded = await readImage(body, { ...config, compression }, t.signal,
        preview => events.push(preview.sample(point)), info => events.push(info.totalBytes));
      assert.deepEqual(events, [1472, 321]);
      assert.equal(loaded.image.sample(point, 3), 3321);
      assert.equal(body.locked, false);
    }
    for (const bad of [data.slice(0, -1), Buffer.concat([data, Buffer.of(1)])]) {
      const body = new Response(bad).body;
      await assert.rejects(readImage(body, { ...config, compression }, t.signal, noop, noop));
      assert.equal(body.locked, false);
    }
  }
});

test("plain streaming core checks its own bounds even with an oversized host chunk", async t => {
  const options = { ...config, maxDecodedBytes: bytes.length, signal: t.signal, maxPreviewBytes: 632 };
  async function* invalid() { yield bytes; }
  await assert.rejects(loadNiftiStream(invalid(), options), /chunk/);
  await assert.rejects(loadNiftiStream(invalid(), { ...options, maxDecodedBytes: 351 }), RangeError);
  await assert.rejects(readImage(new Response(bytes).body, { mode: "paged" }, t.signal, noop, noop), /sequential/);
});

test("aborting a stalled single-request response cancels the source and unlocks it", { timeout: 3000 }, async () => {
  for (const compression of ["none", "gzip"]) {
    const controller = new AbortController();
    let cancelled = 0;
    const started = Promise.withResolvers();
    const body = new ReadableStream({
      pull() { started.resolve(); return new Promise(() => {}); },
      cancel() { cancelled++; }
    }, { highWaterMark: 0 });
    const task = readImage(body, { ...config, compression }, controller.signal, noop, noop);
    await started.promise;
    controller.abort();
    await assert.rejects(task, { name: "AbortError" });
    assert.equal(cancelled, 1);
    assert.equal(body.locked, false);
  }
});

function packed(parts) {
  const blocks = parts.map(data => gzipSync(data));
  const data = Buffer.concat(blocks);
  const requests = [];
  const source = {
    size: data.length,
    async read(offset, length, signal) {
      signal.throwIfAborted();
      requests.push([offset, length]);
      return data.subarray(offset, offset + length);
    }
  };
  const members = blocks.map((block, n) => ({ compressedBytes: block.length, decodedBytes: parts[n].length }));
  return { source, members, requests, data };
}

test("indexed gzip seeks directly from the first to the last frame with one frame resident", async t => {
  const { source, requests, members } = packed([bytes.slice(0, 352),
    ...[0, 1, 2, 3].map(i => bytes.slice(352 + 280 * i, 632 + 280 * i))]);
  const reader = createIndexedGzipReader(source, members);
  const { image, owned } = await readImage(reader, { mode: "paged", chunkBytes: 280, maxBytes: 704 },
    t.signal, noop, noop);
  try {
    assert.equal(image.sample(point), 321);
    assert.equal(owned.cachedBytes, 280);
    requests.length = 0;
    await owned.loadFrame(3);
    assert.deepEqual(requests, [[source.size - members[4].compressedBytes, members[4].compressedBytes]]);
    assert.equal(image.sample(point, 3), 3321);
    assert.equal(image.sample(point, 0), null);
    assert.equal(owned.cachedBytes, 280);
  } finally { owned.dispose(); }
});

test("indexed gzip verifies every contributing trailer, including a partial member", async t => {
  const { source, members, data } = packed([bytes.subarray(0, 357), bytes.subarray(357)]);
  const reader = createIndexedGzipReader(source, members, { chunkBytes: 7, maxRangeBytes: 400 });
  const valid = await reader.read(200, 320, t.signal);
  assert.deepEqual(valid, bytes.slice(200, 520));
  await assert.rejects(reader.read(0, 401, t.signal), RangeError);
  const wrong = members.map(entry => ({ ...entry }));
  wrong[1].decodedBytes--;
  await assert.rejects(createIndexedGzipReader(source, wrong).read(357, 1, t.signal), /Oversized/);
  wrong[1].decodedBytes += 2;
  await assert.rejects(createIndexedGzipReader(source, wrong).read(357, 1, t.signal), /Short/);
  data[data.length - 8] ^= 1;
  await assert.rejects(reader.read(0, 358, t.signal));
  assert.deepEqual(await reader.read(0, 357, t.signal), bytes.slice(0, 357));
});

test("bad indexes and source lengths fail closed before use", async t => {
  const { source, members, requests } = packed([bytes]);
  for (const bad of [[], [{ ...members[0], compressedBytes: 1 }], [{ ...members[0], decodedBytes: -1 }]]) {
    assert.throws(() => createIndexedGzipReader(source, bad), RangeError);
  }
  assert.throws(() => createIndexedGzipReader(source, members, { maxDecodedMemberBytes: 10 }), RangeError);
  assert.throws(() => createIndexedGzipReader(source, members, { maxCompressedMemberBytes: 10 }), RangeError);
  assert.deepEqual(requests, []);
  await assert.rejects(readImage(source, { ...config, maxCompressedBytes: 1, compression: "gzip" },
    t.signal, noop, noop), /limit/);
  assert.deepEqual(requests, []);
  const bad = { ...source, read: async () => gzip.slice(0, 1) };
  await assert.rejects(readImage(bad, { ...config, compression: "gzip" }, t.signal, noop, noop), /range/);
  await assert.rejects(createIndexedGzipReader(bad, members).read(0, 10, t.signal), /range/);
  const loaded = await readImage(source, { ...config, compression: "gzip" }, t.signal, noop, noop);
  assert.equal(loaded.image.sample(point), 321);
});

test("aborting an indexed request settles even when the host stalls", { timeout: 3000 }, async () => {
  const { source, members } = packed([bytes]);
  const controller = new AbortController();
  const started = Promise.withResolvers();
  const blocked = createIndexedGzipReader({
    size: source.size,
    read(_offset, _length, signal) {
      started.resolve(signal);
      return new Promise(() => {});
    }
  }, members);
  const task = blocked.read(10, 25, controller.signal);
  const signal = await started.promise;
  controller.abort();
  assert.equal(signal.aborted, true);
  await assert.rejects(task, { name: "AbortError" });
});

test("the native decoder receives small writes even for a single large transport read", async t => {
  const upstream = globalThis.DecompressionStream;
  const sizes = [];
  // Observe the browser adapter at the native codec boundary, then verify
  // the output using the real decoder, including its trailer handling.
  class ObservedDecoder {
    constructor(format) {
      const tap = new TransformStream({
        transform(chunk, controller) {
          sizes.push(chunk.length);
          controller.enqueue(chunk);
        }
      });
      this.writable = tap.writable;
      this.readable = tap.readable.pipeThrough(new upstream(format));
    }
  }
  t.after(() => { globalThis.DecompressionStream = upstream; });
  globalThis.DecompressionStream = ObservedDecoder;
  const raw = new Uint8Array(64000);
  let seed = 19;
  for (let n = 0; n < raw.length; n++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    raw[n] = seed >>> 24;
  }
  const { source, members, requests } = packed([raw]);
  const reader = createIndexedGzipReader(source, members, { chunkBytes: 128 * 1024 });
  assert.deepEqual(await reader.read(0, raw.length, t.signal), raw);
  assert.equal(requests.length, 1);
  assert.ok(sizes.length > 10 && sizes.every(size => size <= 4096));
  assert.equal(sizes.reduce((n, size) => n + size, 0), source.size);
});
