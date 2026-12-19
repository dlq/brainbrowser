// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { getEventListeners } from "node:events";
import { open as openFile } from "node:fs/promises";
import test from "node:test";
import { openNiftiSeries } from "../build/geometry/progressive.mjs";
import { reportFixture } from "./report.mjs";

function fixture() {
  const controller = new AbortController();
  const data = reportFixture();
  const requests = [];
  const reader = {
    size: data.length,
    async read(offset, length) {
      requests.push([offset, length]);
      return data.slice(offset, offset + length);
    }
  };
  const open = (options = {}) => openNiftiSeries(reader, {
    signal: controller.signal, maxBytes: 840, chunkBytes: 280, ...options
  });
  return { data, requests, controller, reader, open };
}
const point = { space: "storedVoxel", xyz: [1, 2, 3] };

// Cross-check the repository examples without using the codec for the expected
// offsets or values. Read only the requested pages and 108 independent samples.
for (const [name, nx, ny, nz, frames, width] of [
  ["structural", 176, 256, 256, 1, 4],
  ["functional", 64, 64, 36, 137, 2]
]) {
  test("paged " + name + " samples match the file at corners and midpoints", async t => {
    const file = await openFile(new URL("../examples/models/" + name + ".nii", import.meta.url));
    t.after(() => file.close());
    const reader = {
      size: (await file.stat()).size,
      async read(position, length) {
        const bytes = Buffer.alloc(length);
        const { bytesRead } = await file.read(bytes, 0, length, position);
        assert.equal(bytesRead, length);
        return bytes;
      }
    };
    const series = await openNiftiSeries(reader, {
      signal: t.signal, maxBytes: 2 ** 21, chunkBytes: 2 ** 18
    });
    t.after(() => series.dispose());
    assert.equal(series.frames, frames);
    const positions = size => new Set([0, Math.floor(size / 2), size - 1]);
    for (const frame of positions(frames)) {
      for (const k of positions(nz)) {
        await series.loadSlice(frame, k);
        for (const j of positions(ny)) {
          for (const i of positions(nx)) {
            const index = i + nx * (j + ny * (k + nz * frame));
            const bytes = await reader.read(352 + index * width, width);
            const value = width === 4 ? bytes.readFloatLE() : bytes.readInt16LE();
            assert.equal(series.sample({ space: "storedVoxel", xyz: [i, j, k] }, frame), value);
          }
        }
      }
    }
  });
}

test("open reads only the header, jumping skips frames and the least recently requested page is recycled", async () => {
  const { open, requests } = fixture();
  const series = await open();
  assert.equal(series.frames, 4);
  assert.equal(series.cachedBytes, 0);
  assert.equal(series.capacityBytes, 560);
  assert.equal(series.sample(point, 0), null);
  assert.deepEqual(requests, [[0, 280], [280, 72]]);
  await series.loadFrame(0);
  assert.equal(series.sample({ ...point, xyz: [0, 0, 0] }), 0);
  await series.loadFrame(3);
  assert.equal(series.sample(point, 3), 3321);
  await series.loadSlice(0, 2);
  await series.loadFrame(2);
  assert.equal(series.sample(point, 3), null);
  assert.equal(series.sample(point, 0), 321);
  assert.equal(series.sample(point, 2), 2321);
  assert.equal(series.cachedBytes, 560);
  assert.deepEqual(requests.slice(2), [[352, 280], [1192, 280], [912, 280]]);
  series.dispose();
  series.dispose();
  assert.equal(series.cachedBytes, 0);
  assert.equal(series.sample(point, 0), null);
  await assert.rejects(series.loadFrame(3), /disposed/);
});

test("a single frame can exceed the memory budget while a stored slice remains usable", async () => {
  const { data: original, reader, requests, open } = fixture();
  const prefix = original.slice(0, 352);
  new DataView(prefix.buffer).setInt16(46, 32000, true);
  reader.size = 352 + 4 * 32000 * 70;
  reader.read = async (offset, length) => {
    requests.push([offset, length]);
    if (offset < 352) return prefix.slice(offset, offset + length);
    return new Uint8Array(length).fill(1);
  };
  const image = await open({ maxBytes: 512, chunkBytes: 80 });
  await assert.rejects(image.loadFrame(3), /capacity/);
  await image.loadSlice(3, 31999);
  assert.deepEqual(requests.at(-1), [reader.size - 70, 70]);
  assert.equal(image.sample({ ...point, xyz: [0, 0, 31999] }, 3), 257);
  assert.equal(image.sample(point, 3), null);
  assert.equal(image.cachedBytes, 70);
  assert.ok(image.capacityBytes + 70 <= 512);
  for (const pair of [[-1, 0], [0, -1], [4, 0], [0, 32000], [0, 2.2], [0, undefined]]) {
    await assert.rejects(image.loadSlice(...pair), RangeError);
  }
  image.dispose();
});

test("overlapping requests serialize, incomplete pages never publish and a retry succeeds", async () => {
  const { open, reader, requests } = fixture();
  const series = await open({ chunkBytes: 35, maxBytes: 420 });
  const read = reader.read;
  let pending = 0;
  reader.read = async (offset, length) => {
    assert.equal(++pending, 1);
    await new Promise(resolve => setImmediate(resolve));
    pending--;
    return read(offset, length);
  };
  const before = requests.length;
  await Promise.all([series.loadFrame(0), series.loadSlice(0, 0), series.loadFrame(0)]);
  assert.equal(requests.length - before, 8);
  assert.equal(series.sample(point), 321);
  reader.read = async (offset, length) => read(offset, length - 1);
  await assert.rejects(series.loadSlice(1, 3), /unexpected byte count/);
  assert.equal(series.isResident(1, 3), false);
  reader.read = read;
  await series.loadSlice(1, 3);
  assert.equal(series.sample(point, 1), 1321);
  series.dispose();
});

test("abort or disposal interrupts a blocked request and invalidates all queued work", async () => {
  for (const abort of [true, false]) {
    const { open, reader, controller } = fixture();
    const series = await open();
    await series.loadFrame(0);
    let release, started;
    const pending = new Promise(resolve => { started = resolve; });
    reader.read = () => new Promise(resolve => { release = resolve; started(); });
    const task = series.loadFrame(2);
    const queued = series.loadFrame(1);
    await pending;
    if (abort) controller.abort();
    else series.dispose();
    await Promise.all([task, queued].map(p => assert.rejects(p, abort ? { name: "AbortError" } : /disposed/)));
    release(new Uint8Array(280));
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(series.cachedBytes, 0);
    assert.equal(series.sample(point), null);
    assert.equal(series.sample(point, 2), null);
  }
});

test("series abort reaches a stalled frame, slice or probe with its own signal", { timeout: 3000 }, async () => {
  for (const start of [
    (series, signal) => series.loadFrame(1, signal),
    (series, signal) => series.loadSlice(1, 2, signal),
    (series, signal) => series.sampleSignal(point, { maxSamples: 2, signal })
  ]) {
    const { open, reader, controller } = fixture();
    const series = await open();
    const child = new AbortController();
    const started = Promise.withResolvers();
    reader.read = (_offset, _length, signal) => new Promise((_, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
      started.resolve(signal);
    });
    const task = start(series, child.signal);
    const active = await started.promise;
    const reason = new Error("closed scan");
    controller.abort(reason);
    await assert.rejects(task, error => error === reason);
    assert.equal(active.reason, reason);
    assert.equal(child.signal.aborted, false);
    assert.equal(series.cachedBytes, 0);
  }
});

test("a seek cancelled as its range resolves preserves the displayed frame", async () => {
  const { open, reader, requests } = fixture();
  const series = await open({ maxBytes: 704 });
  await series.loadFrame(0);
  requests.length = 0;
  const read = reader.read;
  const completed = Promise.withResolvers();
  reader.read = (offset, length) => {
    const result = read(offset, length);
    completed.resolve(result);
    return result;
  };
  const seek = new AbortController();
  const reason = new Error("changed frame");
  const interrupted = series.loadFrame(1, seek.signal);
  const next = series.loadFrame(0);
  await completed.promise;
  seek.abort(reason);
  await assert.rejects(interrupted, error => error === reason);
  await next;
  assert.deepEqual(requests, [[632, 280]], "the displayed frame should not need recovery");
  assert.equal(series.sample(point, 0), 321);
  assert.equal(series.sample(point, 1), null);
  series.dispose();
});

test("seek cancellation skips blocked and queued frames without poisoning the series", { timeout: 3000 }, async () => {
  const { open, reader } = fixture();
  const series = await open({ maxBytes: 704 });
  await series.loadFrame(0);
  const read = reader.read;
  const blocked = Promise.withResolvers();
  const first = new AbortController(), queued = new AbortController();
  reader.read = async (offset, length, signal) => {
    if (offset === 632) {
      blocked.resolve(signal);
      return new Promise(() => {});
    }
    assert.notEqual(offset, 912, "cancelled frame never reached provider");
    return read(offset, length);
  };
  const abandoned = series.loadFrame(1, first.signal);
  const active = await blocked.promise;
  assert.equal(series.sample(point, 0), 321);
  const waiting = series.loadSlice(2, 0, queued.signal);
  queued.abort();
  await assert.rejects(waiting, { name: "AbortError" });
  first.abort();
  await assert.rejects(abandoned, { name: "AbortError" });
  assert.equal(active.aborted, true);
  assert.equal(series.sample(point, 0), 321);
  assert.equal(series.cachedBytes, 280);
  await series.loadFrame(3);
  assert.equal(series.sample(point, 3), 3321);
  series.dispose();
});

test("a late split-page read cannot overwrite a reused slot after seek cancellation", { timeout: 3000 }, async () => {
  const { open, reader } = fixture();
  const series = await open({ maxBytes: 420, chunkBytes: 35 });
  await series.loadFrame(0);
  const read = reader.read;
  const started = Promise.withResolvers(), late = Promise.withResolvers();
  const seek = new AbortController();
  reader.read = (offset, length) => {
    if (offset === 352 + 280 + 3 * 70 + 35) {
      started.resolve();
      return late.promise;
    }
    return read(offset, length);
  };
  const interrupted = series.loadSlice(1, 3, seek.signal);
  await started.promise;
  assert.equal(series.sample(point, 1), null);
  const replacement = series.loadSlice(3, 3);
  seek.abort();
  await assert.rejects(interrupted, { name: "AbortError" });
  await replacement;
  late.resolve(new Uint8Array(35));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(series.cachedBytes, 280 + 70);
  assert.equal(series.isResident(1, 3), false);
  assert.equal(series.sample(point, 0), 321);
  assert.equal(series.sample(point, 3), 3321);
  assert.equal(series.sample({ space: "storedVoxel", xyz: [4, 6, 3] }, 3), 3364);
  series.dispose();
});

test("reentrant lifetime abort rejects active and queued loads with the host reason", async () => {
  const { open, reader, controller } = fixture();
  const series = await open();
  const reason = new Error("closed during read");
  let reads = 0;
  reader.read = async (_offset, length) => {
    reads++;
    controller.abort(reason);
    return new Uint8Array(length);
  };
  const child = new AbortController();
  await Promise.all([
    series.sampleSignal(point, { maxSamples: 4 }), series.loadSlice(1, 2, child.signal), series.loadFrame(0)
  ].map(task => assert.rejects(task, error => error === reason)));
  assert.equal(reads, 1);
  assert.equal(series.cachedBytes, 0);
  assert.equal(child.signal.aborted, false);
  await assert.rejects(series.loadFrame(0), /disposed/);
});

test("an explicit null abort reason survives active and queued reads, an absent reason uses AbortError", async () => {
  const { open, reader, controller } = fixture();
  const series = await open();
  const missing = Object.assign(new EventTarget(), { aborted: true });
  await assert.rejects(series.loadSlice(0, 0, missing), { name: "AbortError" });
  const seek = new AbortController();
  seek.abort(null);
  await assert.rejects(series.readVoxel(point, 0, seek.signal), error => error === null);
  reader.read = async () => {
    controller.abort(null);
    throw new Error("late response");
  };
  const active = series.loadFrame(0);
  const queued = series.sampleSignal(point, { maxSamples: 1 });
  await Promise.all([active, queued].map(task => assert.rejects(task, error => error === null)));
  assert.equal(series.cachedBytes, 0);
});

test("recovering a partially evicted frame only reads its missing pages", async () => {
  const { open, requests, reader } = fixture();
  const series = await open({ maxBytes: 422, chunkBytes: 70 });
  await series.loadFrame(0);
  const read = reader.read;
  reader.read = async (offset, length) => {
    if (offset === 772) throw new Error("failed third page");
    return read(offset, length);
  };
  await assert.rejects(series.loadFrame(1), /failed third page/);
  assert.equal(series.cachedBytes, 350);
  assert.deepEqual([0, 1, 2, 3].map(k => series.isResident(0, k)), [false, true, true, true]);
  requests.length = 0;
  await series.loadFrame(0);
  assert.deepEqual(requests, [[352, 70]]);
  assert.equal(series.sample(point), 321);
  assert.equal(series.cachedBytes, 350);
  series.dispose();
});

test("a capped signal reads missing scalars only and retains the displayed frame", async () => {
  const { open, requests } = fixture();
  const series = await open({ maxBytes: 704 });
  await series.loadFrame(0);
  requests.length = 0;
  const signal = await series.sampleSignal({ space: "worldMM", xyz: [12, 26, 42] }, { maxSamples: 3 });
  assert.deepEqual(signal, [
    { frame: 0, value: 321 }, { frame: 2, value: 2321 }, { frame: 3, value: 3321 }
  ]);
  // i=1, j=2, k=3 is 232 bytes into each 280-byte frame.
  assert.deepEqual(requests, [[1144, 2], [1424, 2]]);
  assert.equal(series.cachedBytes, 280);
  assert.equal(series.isResident(0, 3), true);
  assert.equal(series.isResident(3, 3), false);
  assert.equal(series.sample(point), 321);
  requests.length = 0;
  assert.deepEqual(await series.sampleSignal(point, { maxSamples: 1 }), [{ frame: 0, value: 321 }]);
  for (const maxSamples of [0, -1, 1.5, Infinity, NaN]) {
    await assert.rejects(series.sampleSignal(point, { maxSamples }), RangeError);
  }
  await assert.rejects(series.sampleSignal({ ...point, xyz: [5, 2, 3] }, { maxSamples: 2 }), /outside/);
  assert.deepEqual(requests, []);
  series.dispose();
});

test("readVoxel samples one stored value without evicting, promoting or caching a page", async () => {
  const { open, requests } = fixture();
  const series = await open({ maxBytes: 840 });
  await series.loadFrame(0);
  await series.loadFrame(1);
  requests.length = 0;
  assert.equal(await series.readVoxel(point, 0), 321);
  assert.equal(await series.readVoxel({ space: "worldMM", xyz: [12, 26, 42] }, 3), 3321);
  assert.equal(series.sample(point, 3), null);
  assert.equal(series.cachedBytes, 560);
  for (const frame of [-1, 1.5, 4]) await assert.rejects(series.readVoxel(point, frame), RangeError);
  await assert.rejects(series.readVoxel({ ...point, xyz: [-1, 2, 3] }, 1), /outside/);
  assert.deepEqual(requests, [[1424, 2]]);
  await series.loadFrame(2);
  assert.equal(series.isResident(0, 3), false, "frame zero is still the least recently loaded");
  assert.equal(series.sample(point, 1), 1321);
  series.dispose();
  await assert.rejects(series.readVoxel(point, 1), /disposed/);
});

test("cancelling a nonresident scalar releases the queue before the provider responds", { timeout: 3000 }, async () => {
  const { open, reader, data } = fixture();
  const series = await open();
  const stalled = Promise.withResolvers(), release = Promise.withResolvers();
  const stop = new AbortController();
  const reason = Error("moved to another frame");
  reader.read = async (offset, length, signal) => {
    if (length === 2) {
      stalled.resolve(signal);
      await release.promise;
      throw Error("late provider failure");
    }
    return data.slice(offset, offset + length);
  };
  const read = series.readVoxel(point, 1, stop.signal);
  const transfer = await stalled.promise;
  const pending = series.loadFrame(3);
  stop.abort(reason);
  assert.equal(transfer.reason, reason);
  await assert.rejects(read, error => error === reason);
  await pending;
  assert.equal(series.sample(point, 3), 3321);
  release.resolve();
  series.dispose();
});

test("one-byte transfers preserve frame indices and zero in a complete signal", async () => {
  const { open, requests } = fixture();
  const series = await open({ chunkBytes: 1, maxBytes: 353 });
  await series.loadFrame(0);
  requests.length = 0;
  const samples = await series.sampleSignal({ ...point, xyz: [0, 0, 0] }, { maxSamples: 8 });
  assert.deepEqual(samples, [0, 1, 2, 3].map(frame => ({ frame, value: 1000 * frame })));
  assert.ok(requests.every(([, length]) => length === 1));
  assert.equal(requests.length, 6);
  assert.equal(series.sample(point, 0), 321);
  assert.ok(series.cachedBytes <= series.capacityBytes);
  series.dispose();
});

test("a blocked signal can be cancelled without invalidating the series or issuing stale reads",
  { timeout: 3000 }, async () => {
    const { open, reader, requests } = fixture();
    const series = await open();
    const original = reader.read;
    const controller = new AbortController();
    const { promise: started, resolve: start } = Promise.withResolvers();
    let calls = 0, active;
    reader.read = (offset, length, signal) => {
      calls++;
      active ??= signal;
      assert.equal(signal, active);
      if (calls === 1) return original(offset, length, signal);
      start();
      return new Promise(() => {});
    };
    const work = series.sampleSignal(point, { maxSamples: 4, signal: controller.signal });
    await started;
    const reason = new Error("superseded probe");
    controller.abort(reason);
    await assert.rejects(work, reason);
    assert.equal(active.reason, reason);
    await assert.rejects(series.sampleSignal(point, { maxSamples: 4, signal: controller.signal }), reason);
    assert.equal(calls, 2);
    reader.read = original;
    requests.length = 0;
    await series.loadFrame(3);
    assert.deepEqual(requests, [[1192, 280]]);
    assert.equal(series.sample(point, 3), 3321);
    series.dispose();
  });

test("a structural cancellation signal reaches the provider unchanged", async () => {
  const { open, reader } = fixture();
  const series = await open();
  const signal = { aborted: false, addEventListener() {}, removeEventListener() {} };
  const read = reader.read;
  reader.read = (offset, length, request) => {
    assert.equal(request, signal);
    return read(offset, length);
  };
  await series.loadFrame(1, signal);
  assert.equal(series.sample(point, 1), 1321);
  series.dispose();
});

test("series abort interrupts a host signal that cannot be joined with AbortSignal.any", { timeout: 3000 }, async () => {
  const { open, reader, controller } = fixture();
  const series = await open();
  const signal = Object.assign(new EventTarget(), { aborted: false });
  const started = Promise.withResolvers();
  reader.read = (_offset, _length, request) => {
    started.resolve(request);
    return new Promise(() => {});
  };
  const probe = series.sampleSignal(point, { maxSamples: 1, signal });
  assert.equal(await started.promise, signal);
  const reason = new Error("closing scan");
  controller.abort(reason);
  await assert.rejects(probe, error => error === reason);
  assert.equal(signal.aborted, false);
  assert.equal(getEventListeners(signal, "abort").length, 0);
  assert.equal(series.cachedBytes, 0);
});

test("resident scalar reads still yield to cancellation without requesting remote data", { timeout: 3000 }, async () => {
  const { open, requests } = fixture();
  const series = await open();
  await series.loadFrame(0);
  requests.length = 0;
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), 0);
  let returned = 0;
  try {
    await assert.rejects((async () => {
      for (; returned < 2048; returned++) {
        assert.equal(await series.readVoxel(point, 0, stop.signal), 321);
      }
    })(), { name: "AbortError" });
    assert.ok(returned > 0 && returned <= 1024);
    assert.deepEqual(requests, []);
    assert.equal(series.sample(point, 0), 321);
  } finally {
    clearTimeout(timer);
    series.dispose();
  }
});

// A host can retire a request or tear down the whole scan synchronously
// when a transfer or queued request releases its abort listener.
class HandoffSignal extends EventTarget {
  aborted = false;
  constructor(handoff) {
    super();
    this.handoff = handoff;
  }
  removeEventListener(...args) {
    super.removeEventListener(...args);
    this.handoff?.();
    this.handoff = undefined;
  }
}

test("disposal revokes all pages before the host can inspect or reject listener removal", async () => {
  const { open } = fixture();
  const signal = new HandoffSignal();
  const series = await open({ signal });
  await series.loadFrame(0);
  const failure = Error("host cleanup");
  signal.handoff = () => {
    assert.equal(series.cachedBytes, 0);
    assert.equal(series.sample(point), null);
    assert.equal(series.isResident(0, 0), false);
    throw failure;
  };
  assert.throws(() => series.dispose(), error => error === failure);
  series.dispose();
  assert.equal(series.cachedBytes, 0);
  await assert.rejects(series.loadFrame(0), /disposed/);
});

test("cancelling before or after the short final read preserves the cached pages", async t => {
  // Each 280-byte frame has a three-slice page and a 70-byte final slice.
  // The cache fits one full frame plus one short page.
  for (const phase of ["cached prefix", "short read", "eviction"]) {
    const { open, requests } = fixture();
    const signal = new HandoffSignal();
    const series = await open({ signal, maxBytes: 562, chunkBytes: 210 });
    t.after(() => series.dispose());
    const full = phase === "eviction";
    if (full) {
      await series.loadSlice(1, 3);
      await series.loadSlice(2, 3);
    }
    await series.loadSlice(0, 0);
    requests.length = 0;
    const stop = new AbortController(), reason = Error("changed frame");
    const cancel = () => stop.abort(reason);
    const pending = series.loadFrame(0, stop.signal);
    if (phase === "cached prefix") queueMicrotask(cancel);
    else signal.handoff = cancel;
    const next = series.sampleSignal(point, { maxSamples: 2 });
    await assert.rejects(pending, error => error === reason);
    assert.deepEqual(await next, [{ frame: 0, value: 321 }, { frame: 3, value: 3321 }]);
    if (phase !== "cached prefix") assert.deepEqual(requests.shift(), [562, 70]);
    assert.deepEqual(requests, [[584, 2], [1424, 2]]);
    assert.equal(series.cachedBytes, full ? 350 : 210);
    assert.equal(series.sample(point, 1), full ? 1321 : null);
    assert.equal(series.sample(point, 0), null);
    requests.length = 0;
    await series.loadFrame(0);
    assert.deepEqual(requests, [[562, 70]]);
    assert.equal(series.sample(point, 0), 321);
    assert.equal(series.cachedBytes, full ? 350 : 280);
  }
});

test("a cancelled split scalar stops before the first or second byte and retries from the start", async t => {
  const { open, requests } = fixture();
  const signal = new HandoffSignal();
  const series = await open({ signal, maxBytes: 353, chunkBytes: 1 });
  t.after(() => series.dispose());
  await series.loadFrame(0);
  for (const afterFirst of [false, true]) {
    requests.length = 0;
    const stop = new AbortController(), reason = Error("changed voxel");
    const cancel = () => stop.abort(reason);
    const lookup = series.readVoxel(point, 1, stop.signal);
    if (afterFirst) signal.handoff = cancel;
    else queueMicrotask(cancel);
    await assert.rejects(lookup, error => error === reason);
    assert.deepEqual(requests, afterFirst ? [[864, 1]] : []);
    requests.length = 0;
    assert.equal(await series.readVoxel(point, 1), 1321);
    assert.deepEqual(requests, [[864, 1], [865, 1]]);
    assert.equal(series.sample(point, 0), 321);
    assert.equal(series.sample(point, 1), null);
  }
});

test("cancelling a resident lookup or slice at queue handoff does not cancel the next frame", async () => {
  for (const start of [
    (series, signal) => series.readVoxel(point, 0, signal),
    (series, signal) => series.loadSlice(0, 3, signal)
  ]) {
    const { open, requests } = fixture();
    const series = await open();
    await series.loadFrame(0);
    requests.length = 0;
    const stop = new AbortController();
    const reason = Error("request superseded");
    const active = start(series, stop.signal);
    const queued = series.loadFrame(1, new HandoffSignal(() => stop.abort(reason)));
    await assert.rejects(active, error => error === reason);
    await queued;
    assert.deepEqual(requests, [[632, 280]]);
    assert.equal(series.sample(point, 1), 1321);
    series.dispose();
  }
});

test("closing the series at queue handoff suppresses loaded frames and resident probe results", async () => {
  for (const abort of [true, false]) {
    for (const resident of [true, false]) {
      const { open, requests, controller } = fixture();
      const series = await open();
      if (resident) await series.loadFrame(0);
      requests.length = 0;
      const reason = new Error("closed during queue handoff");
      const active = resident ? series.sampleSignal(point, { maxSamples: 1 }) : series.loadFrame(0);
      const queued = series.loadFrame(1, new HandoffSignal(() => {
        if (abort) controller.abort(reason);
        else series.dispose();
      }));
      const expected = abort ? error => error === reason : /disposed/;
      await Promise.all([active, queued].map(task => assert.rejects(task, expected)));
      assert.deepEqual(requests, resident ? [] : [[352, 280]]);
      assert.equal(series.cachedBytes, 0);
    }
  }
});

test("a host can dispose a series while the queue checks its cancellation signal", async () => {
  const { open, requests } = fixture();
  const series = await open();
  const signal = {
    get aborted() { series.dispose(); return false; },
    addEventListener() {},
    removeEventListener() {}
  };
  await assert.rejects(series.loadSlice(0, 3, signal), { name: "Error", message: "NIfTI reader disposed" });
  assert.deepEqual(requests, [[0, 280], [280, 72]]);
});

test("cancelling a queued signal never waits for or interrupts active navigation", { timeout: 3000 }, async () => {
  const { open, reader, data } = fixture();
  const series = await open();
  const { promise: started, resolve: start } = Promise.withResolvers();
  const { promise: waiting, resolve: finish } = Promise.withResolvers();
  let calls = 0;
  reader.read = () => { calls++; start(); return waiting; };
  const navigation = series.loadFrame(0);
  await started;
  const controller = new AbortController();
  const probe = series.sampleSignal(point, { signal: controller.signal, maxSamples: 2 });
  controller.abort();
  await assert.rejects(probe, { name: "AbortError" });
  finish(data.slice(352, 632));
  await navigation;
  assert.equal(series.sample(point), 321);
  assert.equal(calls, 1);
  series.dispose();
});
