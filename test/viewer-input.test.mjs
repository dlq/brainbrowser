// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { getEventListeners } from "node:events";
import test from "node:test";
import { gzipSync } from "node:zlib";
import { reportFixture } from "./report.mjs";
import { mghFixture } from "./mgh-fixture.mjs";
import niftiFixture from "./nifti1-fixture.js";
import { readerChunks } from "../build/viewer/byte-stream.mjs";
import { readImage } from "../build/viewer/input.mjs";
import { createIndexedGzipReader, readScalarImage } from "../build/viewer/index.mjs";
import { loadNiftiStream } from "../build/geometry/index.mjs";

const bytes = reportFixture();
const point = { space: "storedVoxel", xyz: [1, 2, 3] };
const gzip = gzipSync(bytes);
const noop = () => {};
const config = { chunkBytes: 48, maxBytes: 4096, maxCompressedBytes: gzip.length };

const mgh = { format: "mgh", chunkBytes: 13, maxBytes: 1024 };

test("sequential openers receive the load signal and release their body", async t => {
  for (const compression of ["none", "gzip"]) {
    const body = new Response(compression === "gzip" ? gzip : bytes).body;
    let calls = 0;
    const scan = await readScalarImage(async signal => {
      assert.ok(signal instanceof AbortSignal && !signal.aborted);
      calls++;
      return body;
    }, { ...config, compression, signal: t.signal });
    assert.equal(calls, 1);
    assert.equal(scan.sample(point, 3), 3321);
    assert.equal(body.locked, false);
  }
  const data = await readScalarImage(() => new Response(gzipSync(mghFixture())).body,
    { ...mgh, compression: "gzip" });
  assert.deepEqual(data.surfaceToWorld, (await readScalarImage(mghFixture(), mgh)).surfaceToWorld);
  let calls = 0;
  const open = () => { calls++; return new Response(bytes).body; };
  await assert.rejects(readImage(open, { mode: "paged" }, t.signal), /sequential/);
  await assert.rejects(readScalarImage(open, { signal: AbortSignal.abort() }), { name: "AbortError" });
  assert.equal(calls, 0);
});

test("invalid stream options neither start a transfer nor disturb an existing response", async t => {
  const response = new Response(bytes);
  let calls = 0;
  const open = () => { calls++; throw Error("unexpected transfer"); };
  for (const compression of ["none", "gzip"]) {
    for (const invalid of [
      { maxBytes: 512, chunkBytes: 512 },
      { maxBytes: 352 + 2 * 48 - 1, chunkBytes: 48 },
      { maxBytes: 352 + 352 + 512 - 1, chunkBytes: 512 },
      { format: "mgh", maxBytes: 284 + 512 - 1, chunkBytes: 512 },
      { maxPreviewBytes: -1 }, { maxPreviewBytes: 0.5 }, { preference: "unknown" }
    ]) {
      const options = { ...invalid, compression };
      await assert.rejects(readImage(open, options, t.signal), RangeError);
      await assert.rejects(readImage(response.body, options, t.signal), RangeError);
      assert.equal(response.bodyUsed, false);
      assert.equal(response.body.locked, false);
    }
    await assert.rejects(readScalarImage(open, { ...mgh, compression, chunkBytes: 1024 }), RangeError);
  }
  assert.equal(calls, 0);
  assert.equal((await readScalarImage(response.body)).sample(point, 3), 3321);
});

test("sequential header and staging budgets accept their exact lower bounds", async t => {
  const tiny = new Uint8Array(niftiFixture([1, 1, 1], [1, 1, 1], 1,
    [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0]], () => 42));
  for (const compression of ["none", "gzip"]) {
    const open = data => () => new Response(compression === "gzip" ? gzipSync(data) : data).body;
    for (const chunkBytes of [48, 512]) {
      const maxBytes = 352 + Math.min(352, chunkBytes) + chunkBytes;
      const { image } = await readImage(open(tiny), { compression, chunkBytes, maxBytes, maxPreviewBytes: 0 },
        t.signal, assert.fail);
      assert.equal(image.sample({ space: "storedVoxel", xyz: [0, 0, 0] }, 0), 42);
    }
    const raw = mghFixture();
    const image = await readScalarImage(open(raw), { ...mgh, compression, maxBytes: raw.length + mgh.chunkBytes });
    assert.deepEqual(image.surfaceToWorld, (await readScalarImage(raw, mgh)).surfaceToWorld);
  }
});

test("abort before headers rejects promptly, then cancels a late body exactly once", { timeout: 3000 }, async () => {
  for (const immediate of [true, false]) {
    const controller = new AbortController();
    const pending = Promise.withResolvers();
    const reason = new Error("closed tab");
    let request, cancelled = 0;
    const reading = readScalarImage(signal => {
      request = signal;
      if (immediate) controller.abort(reason);
      return pending.promise;
    }, { signal: controller.signal });
    if (!immediate) controller.abort(reason);
    await assert.rejects(reading, error => error === reason);
    assert.ok(request.aborted);
    const body = new ReadableStream({ cancel() { cancelled++; throw Error("already closed"); } });
    pending.resolve(body);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(cancelled, 1);
    assert.equal(body.locked, false);
  }
});

test("cancelling a file read releases the load during gzip detection or the first data range", { timeout: 3000 }, async () => {
  for (const [data, options] of [
    [bytes, config], [bytes, { ...config, mode: "paged" }], [gzip, config],
    [mghFixture(), mgh], [gzipSync(mghFixture()), mgh]
  ]) for (const stall of [1, 2]) {
    const file = new File([data], "scan");
    const slice = file.slice.bind(file);
    const controller = new AbortController();
    const started = Promise.withResolvers(), pending = Promise.withResolvers();
    let calls = 0;
    file.slice = (start, end) => {
      const part = slice(start, end);
      if (++calls === stall) part.arrayBuffer = () => {
        started.resolve();
        return pending.promise;
      };
      return part;
    };
    const load = readImage(file, options, controller.signal, assert.fail, assert.fail);
    await started.promise;
    const reason = stall === 1 ? new Error("file replaced") : null;
    controller.abort(reason);
    await assert.rejects(load, error => error === reason);
    // Native file I/O can still finish after its consumer is gone.
    if (stall === 1) pending.resolve(await slice(0, 2).arrayBuffer());
    else pending.reject(new Error("late file error"));
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(calls, stall);
    assert.equal(getEventListeners(controller.signal, "abort").length, 0);
  }
});

test("opening or decoding failure stops the transfer without aborting the caller", async () => {
  const controller = new AbortController();
  for (const open of [() => { throw Error("offline"); }, () => Promise.reject(Error("timeout")),
    () => null, () => new Response(bytes.slice(0, 200)).body]) {
    let request;
    await assert.rejects(readScalarImage(signal => { request = signal; return open(); },
      { signal: controller.signal }), /offline|timeout|stream|Truncated/);
    assert.ok(request.aborted);
    assert.equal(controller.signal.aborted, false);
  }
});

test("invalid decoding options leave the source available for a corrected request", async t => {
  const body = new Response(bytes).body;
  const read = (source, options) => readImage(source, options, t.signal, assert.fail, noop);
  for (const invalid of [{ mode: "other" }, { compression: "zip" }, { chunkBytes: 0 },
    { maxBytes: Infinity }, { maxCompressedBytes: 1.5 }]) {
    await assert.rejects(read(body, invalid), RangeError);
    assert.equal(body.locked, false);
  }
  const { image } = await read(body, { maxPreviewBytes: 0 });
  await assert.rejects(read(image, mgh), /Already decoded/);
  await assert.rejects(read(image, { compression: "gzip" }), /Already decoded/);
  assert.equal(image.sample(point, 3), 3321);
  await assert.rejects(read(gzip, { mode: "paged" }), /sequential/);
  await assert.rejects(read(gzipSync(mghFixture()), { ...mgh, maxBytes: 295 }), /staging/);
});

test("explicit byte-array encoding overrides detection without charging raw images for stream buffers", async () => {
  const raw = await readScalarImage(bytes, { compression: "none", maxBytes: bytes.length });
  const compressed = await readScalarImage(gzip, { ...config, compression: "gzip" });
  assert.equal(raw.sample(point, 3), 3321);
  assert.equal(compressed.sample(point, 3), 3321);
  await assert.rejects(readScalarImage(gzip, { compression: "none" }), RangeError);
  await assert.rejects(readScalarImage(bytes, { compression: "gzip" }));
});

test("gzip accepts a shared input view without reading adjacent host bytes", async () => {
  const data = new Uint8Array(new SharedArrayBuffer(gzip.length + 8)).fill(255);
  data.set(gzip, 4);
  const body = new ReadableStream({
    start(controller) { controller.enqueue(data.subarray(4, -4)); controller.close(); }
  });
  const image = await readScalarImage(body, { ...config, compression: "gzip" });
  assert.equal(image.sample(point, 3), 3321);
  assert.equal(body.locked, false);
});

test("a failed first frame can be retried without reusing a partial page", async t => {
  let reads = 0;
  const source = { size: bytes.length, async read(offset, length) {
    if (offset === 352 && ++reads === 1) throw new Error("first frame unavailable");
    return bytes.slice(offset, offset + length);
  } };
  const load = () => readImage(source, { mode: "paged", chunkBytes: 280, maxBytes: 704 },
    t.signal, assert.fail, noop);
  await assert.rejects(load(), /first frame unavailable/);
  const { image, owned } = await load();
  try {
    assert.equal(reads, 2);
    assert.equal(image.sample(point), 321);
    assert.equal(owned.cachedBytes, 280);
  } finally { owned.dispose(); }
});

test("MGH and MGZ accept borrowed arrays, Blob, range and forward inputs without a NIfTI preview", async t => {
  const raw = mghFixture();
  for (const compression of ["none", "gzip"]) {
    const data = compression === "gzip" ? gzipSync(raw) : raw;
    const remote = { size: data.length, async read(offset, length) {
      assert.ok(length <= mgh.chunkBytes);
      return data.subarray(offset, offset + length);
    } };
    const body = ReadableStream.from((function* () {
      for (let n = 0; n < data.length; n++) yield data.subarray(n, n + 1);
    })());
    for (const input of [data, new Blob([data]), remote, body]) {
      const headers = [];
      const options = input === body || input === remote ? { ...mgh, compression } : mgh;
      const { image } = await readImage(input, options, t.signal, assert.fail, info => headers.push(info));
      assert.deepEqual(headers, input === raw ? [] : [
        { dimensions: [3, 4, 5], frames: 2, offset: 284, frameBytes: 120, totalBytes: 524 }
      ]);
      const position = { space: "worldMM", xyz: [9, -8, 7] };
      assert.equal(image.sample(position), -26);
      assert.equal(image.sample(position, 1), 34);
      assert.equal(image.transform.selected, "affine");
    }
    assert.equal(body.locked, false);
  }
  assert.deepEqual(raw, mghFixture());
});

test("MGH blocks cross frame and transport boundaries without reserving the whole payload", async t => {
  const count = 65537;
  const data = new Uint8Array(284 + 2 * count * 4);
  data.set(mghFixture(3).subarray(0, 284));
  const view = new DataView(data.buffer);
  [count, 1, 1].forEach((n, axis) => view.setInt32(4 + 4 * axis, n));
  const indices = [0, count - 2, count - 1, count, 2 * count - 2, 2 * count - 1];
  for (const n of indices) view.setFloat32(284 + n * 4, n + 0.5);
  const allocations = [];
  const Original = Uint8Array;
  globalThis.Uint8Array = new Proxy(Original, {
    construct(target, args) {
      if (typeof args[0] === "number") allocations.push(args[0]);
      return Reflect.construct(target, args);
    }
  });
  t.after(() => { globalThis.Uint8Array = Original; });
  const source = { size: data.length, async read(offset, length) {
    return data.subarray(offset, offset + length);
  } };
  const { image } = await readImage(source, { ...mgh, chunkBytes: 20003, maxBytes: data.length + 20003 },
    t.signal, assert.fail, () => assert.deepEqual(allocations, [284]));
  assert.equal(allocations.reduce((sum, size) => sum + size, 0), data.length);
  assert.ok(allocations.every(size => size <= 256 * 1024));
  for (const n of indices) assert.equal(image.sample({ space: "storedVoxel", xyz: [n % count, 0, 0] },
    Math.floor(n / count)), n + 0.5);
});

test("MGH budgets include staging, decoded metadata and encoded bytes through the gzip trailer", async t => {
  const raw = mghFixture(), mgz = gzipSync(raw);
  const load = (source, options) => readImage(source, { ...mgh, ...options }, t.signal, assert.fail, noop);
  for (const invalid of [{ mode: "paged" }, { maxPreviewBytes: 12 }, { preference: "sform" }, { format: "other" }]) {
    await assert.rejects(load(raw, invalid), RangeError);
  }
  await assert.rejects(load(raw, { maxBytes: raw.length - 1 }), RangeError);
  await assert.rejects(load(mgz, { maxCompressedBytes: mgz.length - 1 }), /compressed/);
  for (const size of [NaN, 0, Number.MAX_SAFE_INTEGER + 1]) {
    await assert.rejects(load({ size, read: assert.fail }), RangeError);
  }
  // Voxel extent plus staging would fit. The optional footer still counts.
  await assert.rejects(load(mgz, { maxBytes: raw.length - 1 }), /decoded/);
  await assert.rejects(load(new Blob([raw]), { maxBytes: raw.length, chunkBytes: 21 }), /budget/);
  await assert.rejects(load(new Blob([raw.subarray(0, 523)])), /Truncated/);
  await assert.rejects(load(new Response(mgz).body, { compression: "gzip", maxCompressedBytes: mgz.length - 1 }), /compressed/);
  await assert.rejects(load(mgz.subarray(0, -1)));
  mgz[mgz.length - 8] ^= 1;
  await assert.rejects(load(mgz));
});

test("MGH abort releases stalled range and body inputs even when the host never returns", { timeout: 3000 }, async () => {
  for (const compression of ["none", "gzip"]) for (const stream of [true, false]) {
    const stop = new AbortController();
    const started = Promise.withResolvers();
    const stall = () => { started.resolve(); return new Promise(() => {}); };
    let cancelled = false;
    const input = stream ? new ReadableStream({ pull: stall, cancel() { cancelled = true; } }, { highWaterMark: 0 })
      : { size: 512, read(_offset, _length, signal) { assert.equal(signal, stop.signal); return stall(); } };
    const load = readImage(input, { ...mgh, compression }, stop.signal, assert.fail, assert.fail);
    await started.promise;
    stop.abort();
    await assert.rejects(load, { name: "AbortError" });
    if (stream) assert.ok(cancelled && !input.locked);
  }
});

test("a range iterator closes on reentrant abort before a late host failure", { timeout: 3000 }, async () => {
  const controller = new AbortController();
  const { signal } = controller;
  const stalled = Promise.withResolvers();
  const reason = new Error("scan replaced");
  const chunks = readerChunks({
    size: 2,
    read(offset) {
      if (offset === 0) return Promise.resolve(bytes.slice(0, 1));
      controller.abort(reason);
      return stalled.promise;
    }
  }, 1, signal);
  assert.deepEqual((await chunks.next()).value, bytes.slice(0, 1));
  assert.equal(getEventListeners(signal, "abort").length, 0);
  await assert.rejects(chunks.next(), error => error === reason);
  assert.equal(getEventListeners(signal, "abort").length, 0);
  stalled.reject(new Error("late transport error"));
  assert.equal((await chunks.next()).done, true);
});

test("MGH and MGZ yield to abort timers during immediately available input and output", async () => {
  const raw = new Uint8Array(284 + 2 * 4096);
  raw.set(mghFixture(0).subarray(0, 284));
  const view = new DataView(raw.buffer);
  [4096, 1, 1].forEach((n, axis) => view.setInt32(4 + 4 * axis, n));
  for (const compression of ["none", "gzip"]) for (const stream of [false, true]) {
    const bytes = compression === "gzip" ? gzipSync(raw) : raw;
    const input = stream ? new Response(bytes).body : {
      size: bytes.length, async read(start, length) { return bytes.subarray(start, start + length); }
    };
    const controller = new AbortController();
    let timer;
    try {
      const load = readImage(input, { ...mgh, compression, chunkBytes: 1, maxBytes: raw.length + 1 },
        controller.signal, assert.fail, () => { timer = setTimeout(() => controller.abort(), 0); });
      await assert.rejects(load, { name: "AbortError" });
      if (stream) assert.equal(input.locked, false);
    } finally {
      clearTimeout(timer);
    }
  }
});

test("MGZ can cancel tiny encoded ranges before the decoder produces a block", async t => {
  // A decoder may buffer an arbitrary number of header or input bytes.
  const encoded = gzipSync(new Uint8Array(8192), { level: 0 });
  t.mock.property(globalThis, "DecompressionStream", class {
    constructor() { return new TransformStream({ transform() {}, flush(c) { c.enqueue(mghFixture()); } }); }
  });
  let reads = 0;
  const input = { size: encoded.length, async read(start, length) {
    reads++;
    return encoded.subarray(start, start + length);
  } };
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), 0);
  try {
    await assert.rejects(readImage(input, { ...mgh, chunkBytes: 1, compression: "gzip",
      maxCompressedBytes: encoded.length }, stop.signal, assert.fail, assert.fail), { name: "AbortError" });
    assert.ok(reads > 0 && reads <= 1024);
  } finally {
    clearTimeout(timer);
  }
});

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

test("a transport cleanup failure preserves the original error and unlocks the body", async t => {
  for (const options of [config, mgh]) {
    let cancelled = 0;
    const body = new ReadableStream({
      start(controller) { controller.enqueue(new Uint8Array(0)); },
      async cancel() { cancelled++; throw new Error("cleanup failed"); }
    });
    await assert.rejects(readImage(body, options, t.signal, noop, noop), /nonempty byte chunk/);
    assert.equal(cancelled, 1);
    assert.equal(body.locked, false);
  }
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
