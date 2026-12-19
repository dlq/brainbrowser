// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { getEventListeners } from "node:events";
import test from "node:test";
import { constants, createGzip, gzipSync } from "node:zlib";
import { measureVoxel } from "../build/geometry/measurement.mjs";
import { createSnapshotReader, loadGzipNifti, loadNiftiStream } from "../build/geometry/stream.mjs";
import { openNiftiSeries } from "../build/geometry/progressive.mjs";
import { reportFixture, headlessReport } from "./report.mjs";

const point = { space: "storedVoxel", xyz: [1, 2, 3] };
const etag = '"revision-1"';
const bytes = reportFixture();

test("the snapshot reader sends exact ranges and fails before mixing revisions", async t => {
  const requests = [];
  let revision = etag;
  const reader = createSnapshotReader({
    size: bytes.length, etag,
    async request(headers, signal) {
      requests.push(headers);
      assert.equal(signal, t.signal);
      const [, start, end] = /^bytes=(\d+)-(\d+)$/.exec(headers.Range);
      return new Response(bytes.slice(Number(start), Number(end) + 1), {
        status: 206, headers: { ETag: revision, "Content-Range": "bytes " + start + "-" + end + "/" + bytes.length }
      });
    }
  });
  const series = await openNiftiSeries(reader, { signal: t.signal, maxBytes: 4096, chunkBytes: 352 });
  await series.loadFrame(0);
  revision = '"revision-2"';
  await assert.rejects(series.loadFrame(3), /snapshot revision/);
  assert.equal(series.sample(point, 0), 321);
  assert.equal(series.sample(point, 3), null);
  assert.deepEqual(requests, ["0-351", "352-631", "1192-1471"].map(span =>
    ({ Range: "bytes=" + span, "If-Match": etag })));
  series.dispose();
});

test("snapshot requests reject weak validators, invalid ranges and ambiguous responses", async t => {
  function reader(overrides = {}) {
    return createSnapshotReader({
      size: 10, etag, async request() { assert.fail("unexpected request"); }, ...overrides
    });
  }
  for (const bad of ["", "revision", "W/" + etag, '"a"\n', '"a","b"']) {
    assert.throws(() => reader({ etag: bad }), RangeError);
  }
  for (const [start, length] of [[-1, 2], [0, 0], [0, 2.5], [8, 3]]) {
    await assert.rejects(reader().read(start, length, t.signal), RangeError);
  }
  const headers = { ETag: etag, "Content-Range": "bytes 1-2/10", "Content-Length": "2" };
  const empty = reader({ async request() { return new Response(null, { status: 206, headers }); } });
  await assert.rejects(empty.read(1, 2, t.signal), /Missing snapshot response body/);
  for (const [status, changes] of [
    [200, {}], [412, {}], [206, { ETag: "" }], [206, { "Content-Range": "bytes 2-3/10" }],
    [206, { "Content-Range": "bytes 1-2/11" }], [206, { "Content-Length": "3" }],
    [206, { "Content-Encoding": "gzip" }]
  ]) {
    let cancelled = false;
    const source = reader({
      async request() {
        const body = new ReadableStream({ cancel() { cancelled = true; } });
        return new Response(body, { status, headers: { ...headers, ...changes } });
      }
    });
    await assert.rejects(source.read(1, 2, t.signal), /snapshot/);
    assert.equal(cancelled, true);
  }
  for (const size of [1, 2, 3]) {
    const source = reader({ async request() { return new Response(new Uint8Array(size), { status: 206, headers }); } });
    if (size === 2) assert.deepEqual(await source.read(1, 2, t.signal), new Uint8Array(2));
    else await assert.rejects(source.read(1, 2, t.signal), RangeError);
  }
});

test("snapshot failures before headers preserve the provider error and allow retry", async () => {
  const { signal } = new AbortController();
  const setup = new Error("request setup failed"), network = new Error("unavailable");
  let attempts = 0;
  const snapshot = createSnapshotReader({
    size: 1, etag, request() {
      if (++attempts === 1) throw setup;
      if (attempts === 2) return Promise.reject(network);
      return Promise.resolve(new Response(Uint8Array.of(47), {
        status: 206, headers: { ETag: etag, "Content-Range": "bytes 0-0/1" }
      }));
    }
  });
  for (const expected of [setup, network]) {
    await assert.rejects(snapshot.read(0, 1, signal), error => error === expected);
    assert.equal(getEventListeners(signal, "abort").length, 0);
  }
  assert.deepEqual(await snapshot.read(0, 1, signal), Uint8Array.of(47));
  assert.equal(attempts, 3);
  assert.equal(getEventListeners(signal, "abort").length, 0);
});

test("synchronous cancellation inside a snapshot request wins over setup and transport failures",
  { timeout: 3000 }, async () => {
    for (const synchronous of [true, false]) {
      const controller = new AbortController();
      const reason = new Error("superseded request"), failure = new Error("transport failed");
      const pending = Promise.withResolvers();
      const snapshot = createSnapshotReader({
        size: 1, etag, request() {
          controller.abort(reason);
          if (synchronous) throw failure;
          return pending.promise;
        }
      });
      await assert.rejects(snapshot.read(0, 1, controller.signal), error => error === reason);
      assert.equal(getEventListeners(controller.signal, "abort").length, 0);
      if (!synchronous) {
        pending.reject(failure);
        await new Promise(resolve => setImmediate(resolve));
      }
    }
  });

test("cancellation while acquiring the snapshot body closes it before the first read", async () => {
  const controller = new AbortController();
  const calls = [];
  const body = {
    getReader() {
      controller.abort();
      return {
        async read() { calls.push("read"); return { done: true }; },
        async cancel() { calls.push("cancel"); },
        releaseLock() { calls.push("release"); }
      };
    }
  };
  const snapshot = createSnapshotReader({
    size: 1, etag, async request() {
      return { status: 206, headers: new Headers({ ETag: etag, "Content-Range": "bytes 0-0/1" }), body };
    }
  });
  await assert.rejects(snapshot.read(0, 1, controller.signal), e => e === controller.signal.reason);
  assert.deepEqual(calls, ["cancel", "release"]);
  assert.equal(getEventListeners(controller.signal, "abort").length, 0);
});

test("snapshot cancellation closes a stalled body even if the host ignores the signal",
  { timeout: 3000 }, async () => {
    const controller = new AbortController();
    const { promise, resolve } = Promise.withResolvers();
    let cancelled = false;
    const snapshot = createSnapshotReader({
      size: 1, etag, async request() {
        return new Response(new ReadableStream({
          pull() { resolve(); }, cancel() { cancelled = true; }
        }, { highWaterMark: 0 }), {
          status: 206, headers: { ETag: etag, "Content-Range": "bytes 0-0/1" }
        });
      }
    });
    const read = snapshot.read(0, 1, controller.signal);
    await promise;
    controller.abort();
    await assert.rejects(read, { name: "AbortError" });
    assert.equal(cancelled, true);
  });

test("snapshot cancellation settles before headers arrive and closes the late response", async () => {
  const controller = new AbortController();
  const response = Promise.withResolvers();
  const snapshot = createSnapshotReader({
    size: 1, etag, request() { return response.promise; }
  });
  const reason = new Error("superseded transfer");
  let rejected = false;
  const read = snapshot.read(0, 1, controller.signal);
  const check = assert.rejects(read, error => {
    rejected = true;
    return error === reason;
  });
  controller.abort(reason);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(rejected, true);
  let cancelled = false;
  const body = new ReadableStream({ cancel() { cancelled = true; } });
  response.resolve(new Response(body, { status: 206 }));
  await check;
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(cancelled, true);
  assert.equal(body.locked, false);
});

test("snapshot abort releases a custom reader even when read and cancel never settle", { timeout: 3000 }, async () => {
  const controller = new AbortController();
  const started = Promise.withResolvers();
  const chunk = Promise.withResolvers();
  const calls = [];
  const reader = {
    read() { started.resolve(); return chunk.promise; },
    cancel() { calls.push("cancel"); return new Promise(() => {}); },
    releaseLock() { calls.push("release"); }
  };
  const snapshot = createSnapshotReader({
    size: 1, etag, async request() {
      const headers = new Headers({ ETag: etag, "Content-Range": "bytes 0-0/1" });
      return { status: 206, headers, body: { getReader: () => reader } };
    }
  });
  const task = snapshot.read(0, 1, controller.signal);
  await started.promise;
  controller.abort();
  await assert.rejects(task, { name: "AbortError" });
  assert.deepEqual(calls, ["cancel", "release"]);
  assert.equal(getEventListeners(controller.signal, "abort").length, 0);
  chunk.resolve({ done: true });
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(calls, ["cancel", "release"]);
});

test("reentrant snapshot abort wins over failures in both cleanup callbacks", async () => {
  const controller = new AbortController();
  const reason = new Error("superseded read");
  let releases = 0;
  const snapshot = createSnapshotReader({
    size: 1, etag, async request() {
      const headers = new Headers({ ETag: etag, "Content-Range": "bytes 0-0/1" });
      const body = { getReader: () => ({
        async read() {
          controller.abort(reason);
          throw new Error("late read failure");
        },
        async cancel() { throw new Error("cancel failed"); },
        releaseLock() { releases++; throw new Error("lock failed"); }
      }) };
      return { status: 206, headers, body };
    }
  });
  await assert.rejects(snapshot.read(0, 1, controller.signal), error => error === reason);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(releases, 1);
  assert.equal(getEventListeners(controller.signal, "abort").length, 0);
});

function options(signal) {
  return {
    signal, maxBytes: 8192, chunkBytes: 2048, maxPreviewBytes: 632,
    maxCompressedBytes: 4096, maxDecodedBytes: 4096,
    decompress(input, signal) {
      return ReadableStream.from(input).pipeThrough(new DecompressionStream("gzip"), { signal });
    }
  };
}

test("pre-cancelled reads preserve the reason without opening a transfer or decoder", async () => {
  const signal = AbortSignal.abort(new Error("replaced"));
  let calls = 0;
  const unexpected = () => { calls++; throw Error("Unexpected transfer"); };
  const snapshot = createSnapshotReader({ size: 1, etag, request: unexpected });
  const source = { [Symbol.asyncIterator]: unexpected };
  await assert.rejects(snapshot.read(0, 1, signal), e => e === signal.reason);
  await assert.rejects(loadNiftiStream(source, options(signal)), e => e === signal.reason);
  await assert.rejects(loadGzipNifti(source, { ...options(signal), decompress: unexpected }), e => e === signal.reason);
  assert.equal(calls, 0);
});

test("an abort scheduled by the host interrupts in-memory ranges and tiny forward chunks", async t => {
  const count = 4096;
  const data = new Uint8Array(352 + 2 * count);
  data.set(bytes);
  const view = new DataView(data.buffer);
  [1, 1, 1, count].forEach((n, i) => view.setInt16(42 + 2 * i, n, true));
  const settings = { ...options(t.signal), maxBytes: 32768, maxDecodedBytes: data.length };
  let reads = 0;
  const series = await openNiftiSeries({
    size: data.length,
    async read(start, length) {
      reads++;
      return data.subarray(start, start + length);
    }
  }, settings);
  t.after(() => series.dispose());
  async function* chunks() {
    for (let i = 0; i < data.length; i++) {
      reads++;
      yield data.subarray(i, i + 1);
    }
  }
  for (const start of [
    signal => series.sampleSignal({ space: "storedVoxel", xyz: [0, 0, 0] }, { maxSamples: count, signal }),
    signal => createSnapshotReader({ size: data.length, etag, async request() {
      const body = new ReadableStream({
        pull(stream) {
          if (reads === data.length) stream.close();
          else {
            stream.enqueue(data.subarray(reads, reads + 1));
            reads++;
          }
        }
      }, { highWaterMark: 0 });
      return new Response(body, { status: 206, headers: {
        ETag: etag, "Content-Range": `bytes 0-${data.length - 1}/${data.length}`
      } });
    } }).read(0, data.length, signal),
    signal => loadNiftiStream(chunks(), { ...settings, signal }),
    signal => loadGzipNifti(chunks(), { ...settings, signal, maxCompressedBytes: data.length,
      // Simulate a decoder consuming many tiny inputs before producing output.
      async *decompress(input) {
        for await (const _ of input) { /* consume */ }
        yield data;
      }, chunkBytes: data.length })
  ]) {
    reads = 0;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 0);
    try {
      await assert.rejects(start(controller.signal), { name: "AbortError" });
      assert.ok(reads > 0 && reads <= 1024, "too many reads before cancellation: " + reads);
    } finally {
      clearTimeout(timer);
    }
  }
  await series.loadFrame(0);
  assert.equal(series.cachedBytes, 2);
});

test("small page loads avoid timers and disposal clears a pending host turn", async t => {
  const started = Promise.withResolvers();
  let scheduled = 0, cleared = 0;
  const timer = {};
  t.mock.method(globalThis, "setTimeout", () => {
    scheduled++;
    started.resolve();
    return timer;
  });
  t.mock.method(globalThis, "clearTimeout", id => {
    assert.equal(id, timer);
    cleared++;
  });
  const series = await openNiftiSeries({
    size: bytes.length,
    async read(start, length) { return bytes.subarray(start, start + length); }
  }, options(t.signal));
  await series.loadFrame(0);
  assert.equal(scheduled, 0);
  const repeat = (async () => {
    for (let n = 0; n < 1024; n++) await series.loadFrame(0);
  })();
  await Promise.race([started.promise, repeat]);
  assert.equal(scheduled, 1);
  series.dispose();
  await assert.rejects(repeat, /disposed/);
  assert.equal(cleared, 1);
});

async function* chunks(data, size = 64) {
  for (let i = 0; i < data.length; i += size) yield data.subarray(i, i + size);
}

for (const [stage, load] of [
  ["plain input", loadNiftiStream],
  ["gzip input", loadGzipNifti],
  ["decoder output", (body, settings) =>
    loadGzipNifti(chunks(gzipSync(bytes)), { ...settings, decompress: () => body })]
]) {
  test("abort releases stalled " + stage + " without waiting for cancellation", { timeout: 3000 }, async () => {
    const controller = new AbortController();
    const started = Promise.withResolvers();
    let cancelled = 0;
    const body = new ReadableStream({
      pull() { started.resolve(); return new Promise(() => {}); },
      cancel() { cancelled++; return new Promise(() => {}); }
    }, { highWaterMark: 0 });
    const task = load(body, options(controller.signal));
    await started.promise;
    assert.equal(body.locked, true);
    controller.abort();
    await assert.rejects(task, { name: "AbortError" });
    assert.equal(cancelled, 1);
    assert.equal(body.locked, false);
  });
}

test("native streams unlock on clean EOF and cancel on a rejected header", async t => {
  let cancelled = 0;
  function source(data, end) {
    return new ReadableStream({
      start(stream) { stream.enqueue(data); if (end) stream.close(); },
      cancel() { cancelled++; throw new Error("cleanup failed"); }
    });
  }
  for (const [load, data] of [[loadNiftiStream, bytes], [loadGzipNifti, gzipSync(bytes)]]) {
    const body = source(data, true);
    const image = await load(body, options(t.signal));
    assert.equal(image.sample(point, 3), 3321);
    assert.equal(body.locked, false);
    assert.equal(cancelled, 0);
  }
  const invalid = source(new Uint8Array(352), false);
  await assert.rejects(loadNiftiStream(invalid, options(t.signal)), /header/);
  assert.equal(invalid.locked, false);
  assert.equal(cancelled, 1);
});

test("a gzip preview is usable while the producer withholds the tail", { timeout: 5000 }, async t => {
  const compressor = createGzip();
  t.after(() => compressor.destroy());
  compressor.write(bytes.subarray(0, 632));
  compressor.flush(constants.Z_SYNC_FLUSH);
  const image = await loadGzipNifti(compressor, {
    ...options(t.signal), onPreview(preview) {
      assert.equal(compressor.writableEnded, false);
      assert.equal(preview.sample(point), 321);
      compressor.end(bytes.subarray(632));
    }
  });
  assert.deepEqual(measureVoxel(image, point, [0, 3]), await headlessReport());
});

test("gzip bounds compressed and decoded bytes independently, including one-byte input", async t => {
  const data = gzipSync(bytes);
  const limits = { ...options(t.signal), maxCompressedBytes: data.length, maxDecodedBytes: bytes.length };
  const image = await loadGzipNifti(chunks(data, 1), limits);
  assert.equal(image.sample(point, 3), 3321);
  for (const changes of [{ maxCompressedBytes: data.length - 1 }, { maxDecodedBytes: bytes.length - 1 },
    { chunkBytes: 16 }, { maxBytes: 2048 }, { maxCompressedBytes: NaN }]) {
    await assert.rejects(loadGzipNifti(chunks(data, data.length), { ...limits, ...changes }), RangeError);
  }
});

test("a decoder cannot finalize a complete image without consuming input through EOF", async t => {
  let closed = false;
  async function* source() {
    try {
      yield gzipSync(bytes);
      yield Uint8Array.of(1);
    } finally {
      closed = true;
    }
  }
  await assert.rejects(loadGzipNifti(source(), {
    ...options(t.signal),
    async *decompress(input) {
      await input[Symbol.asyncIterator]().next();
      yield bytes;
    }
  }), /before input EOF/);
  assert.equal(closed, true);
});

test("a complete payload cannot mask late corruption, truncation or extra decoded data", { timeout: 5000 }, async t => {
  const full = gzipSync(bytes);
  const corrupt = Buffer.from(full);
  corrupt[corrupt.length - 8] ^= 1;
  const { promise: previewed, resolve: release } = Promise.withResolvers();
  async function* split() {
    yield full.subarray(0, full.length - 8);
    // The final sample has already arrived when the bad checksum is read.
    await previewed;
    yield corrupt.subarray(-8);
  }
  await assert.rejects(loadGzipNifti(split(), {
    ...options(t.signal), onPreview() { release(); }
  }));
  for (const bad of [full.subarray(0, -1), gzipSync(bytes.slice(0, -1)), gzipSync(Buffer.concat([bytes, bytes]))]) {
    await assert.rejects(loadGzipNifti(chunks(bad), options(t.signal)));
  }
});

test("aborting a blocked gzip decoder closes both iterators and suppresses late output",
  { timeout: 3000 }, async () => {
    const controller = new AbortController();
    const { promise, resolve } = Promise.withResolvers();
    let closed = 0;
    function blocked() {
      return {
        [Symbol.asyncIterator]() { return this; },
        async next() { resolve(); return new Promise(() => {}); },
        async return() { closed++; return { done: true }; }
      };
    }
    const result = loadGzipNifti(blocked(), {
      ...options(controller.signal), decompress: blocked, onHeader() { assert.fail("late header"); }
    });
    await promise;
    controller.abort();
    await assert.rejects(result, { name: "AbortError" });
    assert.equal(closed, 2);
  });
