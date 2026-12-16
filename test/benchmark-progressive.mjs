// SPDX-License-Identifier: AGPL-3.0-or-later
// Run one case per process so the OS high-water mark belongs to one load.
import assert from "node:assert/strict";
import { endianness, release } from "node:os";
import { loadProgressiveNifti, openNiftiSeries } from "../build/geometry/progressive.mjs";

const scenario = process.argv[2];
if (process.argv.length !== 3 || !["volume", "series", "paged"].includes(scenario)) {
  console.error("Usage: node test/benchmark-progressive.mjs volume|series|paged");
  process.exit(2);
}

const dimensions = scenario === "volume" ? [256, 256, 256] : [128, 128, 64];
const frames = scenario === "volume" ? 1 : 120;
const headerBytes = 352;
const frameBytes = 2 * dimensions[0] * dimensions[1] * dimensions[2];
const payloadBytes = frameBytes * frames;
const chunkBytes = 1024 * 1024;
const paged = scenario === "paged";
const limits = {
  chunkBytes, maxBytes: (paged ? frameBytes : payloadBytes) + chunkBytes,
  maxPreviewBytes: headerBytes + frameBytes
};

let bytesRead = 0;
let ranges = 0;
const sampledPeakBytes = {};
function memory() {
  const bytes = process.memoryUsage();
  for (const [key, value] of Object.entries(bytes)) {
    sampledPeakBytes[key] = Math.max(sampledPeakBytes[key] ?? 0, value);
  }
  return bytes;
}
function snapshot() {
  return { bytesRead, ranges, memoryBytes: memory() };
}
const stages = { start: snapshot(), header: null, preview: null, full: null };

// The sequential reader copies each range before requesting the next one.
// Reuse one buffer so the synthetic source never materializes a second image.
const chunk = new Uint8Array(chunkBytes);
const view = new DataView(chunk.buffer);
function writeHeader() {
  view.setInt32(0, 348, true);
  [frames === 1 ? 3 : 4, ...dimensions, frames, 1, 1, 1].forEach((n, index) => {
    view.setInt16(40 + 2 * index, n, true);
    view.setFloat32(76 + 4 * index, 1, true);
  });
  view.setInt16(70, 4, true); // signed int16
  view.setInt16(72, 16, true);
  view.setFloat32(108, headerBytes, true);
  view.setFloat32(112, 1, true);
  view.setUint8(123, 10); // millimetres and seconds
  view.setInt16(254, 1, true);
  for (let axis = 0; axis < 3; axis++) view.setFloat32(280 + 20 * axis, 1, true);
  chunk.set([110, 43, 49, 0], 344); // n+1
}

const reader = {
  size: headerBytes + payloadBytes,
  async read(offset, length, signal) {
    signal.throwIfAborted();
    if (!paged) assert.equal(offset, bytesRead);
    assert.ok(length > 0 && length <= chunkBytes && offset + length <= reader.size);
    if (offset === 0) {
      assert.equal(length, headerBytes);
      writeHeader();
    } else {
      assert.equal(length % 2, 0);
      const first = (offset - headerBytes) / 2;
      // A signed ramp whose period does not divide a chunk or a frame.
      for (let i = 0; i < length / 2; i++) {
        view.setInt16(2 * i, (first + i) % 40001 - 20000, true);
      }
    }
    bytesRead += length;
    ranges++;
    memory();
    return chunk.subarray(0, length);
  }
};

function verify(image, count, expectedLast) {
  assert.equal(image.frames, count);
  const first = image.sample({ space: "storedVoxel", xyz: [0, 0, 0] }, 0);
  const last = image.sample({ space: "storedVoxel", xyz: dimensions.map(n => n - 1) }, count - 1);
  assert.equal(first, -20000);
  assert.equal(last, expectedLast);
  return { first, last };
}

const options = {
  ...limits,
  signal: new AbortController().signal,
  onHeader(info) {
    assert.equal(stages.header, null);
    assert.equal(bytesRead, headerBytes);
    assert.deepEqual(info, { dimensions, frames, offset: headerBytes, frameBytes, totalBytes: reader.size });
    stages.header = snapshot();
  },
  onPreview(first) {
    assert.ok(stages.header && !stages.preview && frames > 1);
    assert.equal(bytesRead, headerBytes + frameBytes);
    stages.preview = { ...snapshot(), voxels: verify(first, 1, -11451) };
  }
};
if (paged) {
  const series = await openNiftiSeries(reader, options);
  const point = { space: "storedVoxel", xyz: [0, 0, 0] };
  assert.equal(series.cachedBytes, 0);
  await series.loadFrame(0);
  assert.equal(series.sample(point, 0), -20000);
  assert.equal(bytesRead, headerBytes + frameBytes);
  stages.preview = { ...snapshot(), cachedBytes: series.cachedBytes };
  await series.loadFrame(frames - 1);
  assert.equal(series.sample(point, 0), null);
  assert.equal(series.sample({ ...point, xyz: dimensions.map(n => n - 1) }, frames - 1), 5974);
  assert.equal(bytesRead, headerBytes + 2 * frameBytes);
  stages.jump = { ...snapshot(), cachedBytes: series.cachedBytes };
  // Touch all the intermediate frames without retaining a second image.
  for (let t = 1; t < frames - 1; t++) {
    await series.loadFrame(t);
    assert.equal(series.cachedBytes, frameBytes);
    assert.equal(series.sample(point, t), (t * frameBytes / 2) % 40001 - 20000);
  }
  stages.full = { ...snapshot(), cachedBytes: series.cachedBytes };
  series.dispose();
  assert.equal(series.cachedBytes, 0);
} else {
  const image = await loadProgressiveNifti(reader, options);
  stages.full = { ...snapshot(), voxels: verify(image, frames, scenario === "volume" ? -3204 : 5974) };
}
assert.ok(stages.header);
assert.equal(Boolean(stages.preview), frames > 1);
assert.equal(bytesRead, reader.size);
assert.equal(ranges, 1 + payloadBytes / chunkBytes);

console.log(JSON.stringify({
  environment: {
    node: process.version, platform: process.platform, release: release(),
    arch: process.arch, endianness: endianness()
  },
  scenario, dimensions, frames, payloadBytes, limits, stages, sampledPeakBytes,
  peakRSSBytes: process.resourceUsage().maxRSS * 1024
}, null, 2));
