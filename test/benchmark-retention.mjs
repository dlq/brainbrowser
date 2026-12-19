// SPDX-License-Identifier: AGPL-3.0-or-later
// Run with node --expose-gc after building the viewer. Keep this process isolated.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { loadProgressiveNifti, openNiftiSeries } from "../build/geometry/progressive.mjs";
import { createSnapshotReader, loadNiftiStream } from "../build/geometry/stream.mjs";
import { imageAccess } from "../build/viewer/image-access.mjs";
import { createIndexedGzipReader, createViewer, readScalarImage } from "../build/viewer/index.mjs";
import { createScalarImage } from "../build/geometry/scalar-image.mjs";
import { reportFixture } from "./report.mjs";

if (!global.gc) throw new Error("Run this check with node --expose-gc");
const frameBytes = 128 * 128 * 8 * 2;
const frames = 128;
const payload = frameBytes * frames;

// An in-memory host deliberately owns a separate 32 MiB source. A reader or
// callback retained by a completed/disposed image would also retain this array.
function newSource() {
  const bytes = new Uint8Array(352 + payload);
  bytes.set(reportFixture().subarray(0, 352));
  const view = new DataView(bytes.buffer);
  [128, 128, 8, frames].forEach((n, i) => view.setInt16(42 + 2 * i, n, true));
  view.setInt16(352, 47, true);
  view.setInt16(bytes.length - 2, -73, true);
  return bytes;
}

async function load(mode) {
  const bytes = newSource();
  const source = new WeakRef(bytes);
  const controller = new AbortController();
  const reader = {
    size: bytes.length,
    async read(start, length) { return bytes.slice(start, start + length); }
  };
  const options = {
    signal: controller.signal, maxBytes: 2 * payload, chunkBytes: frameBytes,
    onHeader(info) { assert.equal(info.totalBytes, bytes.length); }
  };
  if (mode === "disposed" || mode === "aborted") {
    const series = await openNiftiSeries(reader, options);
    await series.loadFrame(0);
    assert.equal(series.cachedBytes, frameBytes);
    // The lifetime signal can also own the host's data.
    if (mode === "aborted") controller.abort(bytes);
    else {
      controller.signal.addEventListener("abort", () => bytes[0]++);
      series.dispose();
    }
    assert.equal(series.cachedBytes, 0);
    return { source, image: series };
  }
  let preview;
  const full = await loadProgressiveNifti(reader, {
    ...options, maxPreviewBytes: 352 + frameBytes, onPreview(image) { preview = image; }
  });
  return { source, image: mode === "preview" ? preview : full };
}

async function collectedBytes() {
  // Let settled promises and WeakRef targets leave the current job before GC.
  for (let n = 0; n < 5; n++) {
    await new Promise(resolve => setImmediate(resolve));
    global.gc();
  }
  return process.memoryUsage().arrayBuffers;
}

async function measure(mode, expectedBytes) {
  const baseline = await collectedBytes();
  const { source, image } = await load(mode);
  const retainedBytes = await collectedBytes() - baseline;
  // Use the image after collection so it remains live during the measurement.
  const first = image.sample({ space: "storedVoxel", xyz: [0, 0, 0] });
  assert.equal(first, expectedBytes === 0 ? null : 47);
  if (mode === "complete") {
    assert.equal(image.sample({ space: "storedVoxel", xyz: [127, 127, 7] }, frames - 1), -73);
  }
  const sourceReleased = source.deref() === undefined;
  console.log(JSON.stringify({ mode, expectedBytes, retainedBytes, sourceReleased }));
  // Leave headroom for unrelated runtime allocations. A retained tail or
  // source exceeds this by more than an order of magnitude.
  if (!sourceReleased || retainedBytes > expectedBytes + 1024 * 1024) process.exitCode = 1;
}

// Hold both the public view and its methods after revocation. Neither
// sampling nor a host-supplied DICOM padding callback can pin the bytes.
function revoked() {
  const data = new Uint8Array(1024 * 1024);
  const { image, release } = imageAccess({
    ...createScalarImage({ dimensions: [1,1,1], affineMM: [[1,0,0,0],[0,1,0,0],[0,0,1,0]], read: i => data[i] }),
    presentation: { window: [0, 1], inverted: true, isPadding: () => data[0] === 0 }
  });
  const { sample, presentation: { isPadding } } = image;
  const point = { space: "storedVoxel", xyz: [0,0,0] };
  assert.equal(sample(point), 0);
  assert.equal(isPadding(point, 0), true);
  release();
  return { image, sample, isPadding, data: new WeakRef(data) };
}
const old = revoked();
await collectedBytes();
assert.equal(old.data.deref(), undefined);
for (const read of [old.sample, old.isPadding, () => old.image.frames, () => old.image.presentation.window]) {
  assert.throws(read, { name: "InvalidStateError" });
}

await measure("preview", frameBytes);
await measure("complete", payload);
await measure("disposed", 0);
await measure("aborted", 0);

// Hold provider promises open through GC. Reader cancellation must release
// both the host callback and the partially assembled range or stream block.
async function stalled(mode, pending) {
  const bytes = newSource();
  const started = Promise.withResolvers(), controller = new AbortController();
  const { signal } = controller;
  function block() {
    started.resolve();
    return pending;
  }
  let task;
  if (mode === "range") {
    const series = await openNiftiSeries({
      size: bytes.length,
      read(start, length) {
        return start < 352 ? Promise.resolve(bytes.slice(start, start + length)) : block();
      }
    }, { signal, maxBytes: 2 * frameBytes, chunkBytes: frameBytes });
    task = series.loadFrame(1);
  } else if (mode === "stream") {
    let first = true;
    const stream = {
      [Symbol.asyncIterator]() { return this; },
      next() {
        if (!first) return block();
        first = false;
        return Promise.resolve({ done: false, value: bytes.slice(0, 352) });
      },
      return() { return pending; }
    };
    task = loadNiftiStream(stream, {
      signal, maxBytes: 4 * payload, chunkBytes: payload, maxPreviewBytes: 0, maxDecodedBytes: bytes.length
    });
  } else if (mode === "opener") {
    task = readScalarImage(() => { bytes[0]++; return block(); }, { signal });
  } else if (mode === "file") {
    // A native file operation can still be pending after the viewer closes.
    // Hold only its promise while checking release of the host and abort reason.
    const file = new File([bytes.subarray(0, 352)], "fixture.nii");
    file.slice = () => ({ arrayBuffer() { bytes[0]++; return block(); } });
    task = readScalarImage(file, { signal });
  } else if (mode === "headers" || mode === "snapshot") {
    const size = bytes.length, etag = '"scan"';
    const reader = createSnapshotReader({
      size, etag, request() {
        if (mode === "headers") return block();
        const headers = new Headers({ ETag: etag, "Content-Range": "bytes 0-" + (size - 1) + "/" + size });
        const body = { getReader: () => ({
          read: block, cancel: () => pending, releaseLock() { bytes[0]++; }
        }) };
        return Promise.resolve({ status: 206, headers, body });
      }
    });
    task = reader.read(0, size, signal);
  } else {
    // Keep the range promise alive independently of the host's backing store.
    // The decoder must release the reader even if its first read never returns.
    const reader = { size: frameBytes, read() { bytes[0]++; return block(); } };
    if (mode === "indexed-gzip") {
      const member = { compressedBytes: reader.size, decodedBytes: frameBytes };
      task = createIndexedGzipReader(reader, [member]).read(0, frameBytes, signal);
    } else {
      task = readScalarImage(reader, {
        signal, format: mode === "nifti-gzip" ? "nifti" : "mgh",
        compression: mode === "mgh" ? "none" : "gzip"
      });
    }
  }
  await started.promise;
  controller.abort(bytes);
  await assert.rejects(task, reason => reason === bytes);
  return new WeakRef(bytes);
}

for (const mode of ["range", "headers", "snapshot", "stream", "opener", "file", "mgh", "mgz", "nifti-gzip", "indexed-gzip"]) {
  const baseline = await collectedBytes();
  const held = Promise.withResolvers();
  const source = await stalled(mode, held.promise);
  const retainedBytes = await collectedBytes() - baseline;
  const sourceReleased = source.deref() === undefined;
  console.log(JSON.stringify({ mode, retainedBytes, sourceReleased }));
  held.resolve({ done: true });
  if (!sourceReleased || retainedBytes > 1024 * 1024) process.exitCode = 1;
}

// A blocked transfer can outlive many superseded slider and probe requests.
// Their abort reasons can hold arbitrary host state. Check collection while
// the queue is still blocked, with surviving requests on either side.
async function cancelQueued(series, n) {
  const controller = new AbortController();
  const { signal } = controller;
  const task = n % 2 ? series.loadFrame(3, signal) :
    series.sampleSignal({ space: "storedVoxel", xyz: [1, 2, 3] }, { maxSamples: 4, signal });
  const reason = new Error("superseded");
  reason.bytes = new Uint8Array(1024 * 1024);
  controller.abort(reason);
  await assert.rejects(task, error => error === reason);
  return new WeakRef(reason.bytes);
}

async function queuedRetention() {
  const bytes = reportFixture();
  const held = Promise.withResolvers(), started = Promise.withResolvers();
  const ranges = [];
  const series = await openNiftiSeries({
    size: bytes.length,
    async read(offset, length) {
      ranges.push(offset);
      if (offset === 352) {
        started.resolve();
        await held.promise;
      }
      return bytes.slice(offset, offset + length);
    }
  }, { signal: new AbortController().signal, maxBytes: 704, chunkBytes: 352 });
  const active = series.loadFrame(0);
  await started.promise;
  const next = series.loadFrame(2);
  const refs = [];
  for (let n = 0; n < 32; n++) refs.push(await cancelQueued(series, n));
  const last = series.loadFrame(1);
  await collectedBytes();
  const retained = refs.filter(ref => ref.deref() !== undefined).length;
  console.log(JSON.stringify({ mode: "queued", cancelled: refs.length, retained }));
  assert.equal(retained, 0);
  assert.deepEqual(ranges, [0, 352]);
  held.resolve();
  await Promise.all([active, next, last]);
  assert.deepEqual(ranges, [0, 352, 912, 632]);
  assert.equal(series.sample({ space: "storedVoxel", xyz: [1, 2, 3] }, 1), 1321);
  series.dispose();
}

await queuedRetention();

// A host may keep unsubscribe functions in a cleanup stack long after
// removing a panel. Exercise real viewer listeners without mounting canvases.
async function subscriptions() {
  const element = () => ({ appendChild(child) { return child; }, remove() {} });
  const ownerDocument = Object.assign(new EventTarget(), {
    defaultView: new EventTarget(), createElement: element
  });
  const viewer = createViewer({ ...element(), ownerDocument });
  function subscribe() {
    const bytes = new Uint8Array(1024 * 1024);
    const stop = viewer.on("selection", event => { bytes[event.frame]++; });
    return { stop, data: new WeakRef(bytes) };
  }
  const manual = subscribe(), automatic = subscribe();
  manual.stop();
  await collectedBytes();
  assert.ok(!manual.data.deref(), "Unsubscribed callback retained its buffer");
  assert.ok(automatic.data.deref(), "Active listener lost its buffer");
  viewer.dispose();
  return { manual, automatic, document: new WeakRef(ownerDocument) };
}

const stale = await subscriptions();
await collectedBytes();
assert.ok(!stale.automatic.data.deref(), "Disposal retained a callback buffer");
assert.ok(!stale.document.deref(), "Stale unsubscribe retained the document");
stale.manual.stop();
stale.automatic.stop();

// A retained unsubscribe must also release the classic panel itself,
// including when another listener on the same panel captures the owner.
const classic = {};
runInNewContext(readFileSync(new URL("../src/brainbrowser/lib/events.js", import.meta.url), "utf8"),
  { BrainBrowser: classic, __coverage__: globalThis.__coverage__ });
function classicSubscription(mode) {
  const panel = { frame: 0 };
  classic.events.addEventModel(panel);
  panel.addEventListener("zoom", () => panel.frame++);
  const stop = panel.addEventListener("draw", () => panel.frame++);
  if (mode === "manual") stop();
  else panel.disposeEventModel();
  const handle = mode === "late" ? panel.addEventListener("draw", () => {}) : stop;
  return { mode, handle, panel: new WeakRef(panel) };
}
const handles = ["manual", "disposed", "late"].map(classicSubscription);
await collectedBytes();
for (const { mode, handle, panel } of handles) {
  assert.ok(!panel.deref(), mode + " unsubscribe retained a classic panel");
  handle();
}
