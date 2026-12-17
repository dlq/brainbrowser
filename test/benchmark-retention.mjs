// SPDX-License-Identifier: AGPL-3.0-or-later
// Run with node --expose-gc after building geometry. Keep this process isolated.
import assert from "node:assert/strict";
import { loadProgressiveNifti, openNiftiSeries } from "../build/geometry/progressive.mjs";
import { reportFixture } from "./report.mjs";

if (!global.gc) throw new Error("Run this check with node --expose-gc");
const frameBytes = 128 * 128 * 8 * 2;
const frames = 128;
const payload = frameBytes * frames;

// An in-memory host deliberately owns a separate 32 MiB source. A reader or
// callback retained by a completed/disposed image would also retain this array.
async function load(mode) {
  const bytes = new Uint8Array(352 + payload);
  bytes.set(reportFixture().subarray(0, 352));
  const view = new DataView(bytes.buffer);
  [128, 128, 8, frames].forEach((n, i) => view.setInt16(42 + 2 * i, n, true));
  view.setInt16(352, 47, true);
  view.setInt16(bytes.length - 2, -73, true);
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
    if (mode === "aborted") controller.abort();
    else series.dispose();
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

await measure("preview", frameBytes);
await measure("complete", payload);
await measure("disposed", 0);
await measure("aborted", 0);
