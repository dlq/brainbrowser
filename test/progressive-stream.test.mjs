// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import test from "node:test";
import { constants, createGzip, createGunzip } from "node:zlib";
import { loadProgressiveNifti, measureVoxel } from "../build/geometry/index.mjs";
import { reportFixture, headlessReport } from "./report.mjs";

// A host can expose a sequential decompressed stream through the range API.
// Deliberately withhold the rest of the gzip member until the first sample.
test("preview is usable while a gzip provider withholds the tail", { timeout: 5000 }, async t => {
  const bytes = reportFixture();
  const compressor = createGzip();
  const stream = compressor.pipe(createGunzip());
  t.after(() => { compressor.destroy(); stream.destroy(); });
  const chunks = stream[Symbol.asyncIterator]();
  const controller = new AbortController();
  const firstEnd = 352 + 280;
  let received = 0;
  let pending = new Uint8Array(0);
  const reader = {
    size: bytes.length,
    async read(offset, length, signal) {
      assert.equal(offset, received);
      const result = new Uint8Array(length);
      for (let n = 0; n < length;) {
        signal.throwIfAborted();
        if (!pending.length) {
          const chunk = await chunks.next();
          assert.ok(!chunk.done);
          pending = chunk.value;
        }
        const count = Math.min(length - n, pending.length);
        result.set(pending.subarray(0, count), n);
        pending = pending.subarray(count);
        n += count;
      }
      received += length;
      return result;
    }
  };
  compressor.write(bytes.subarray(0, firstEnd));
  compressor.flush(constants.Z_SYNC_FLUSH);
  const point = { space: "storedVoxel", xyz: [1, 2, 3] };
  const image = await loadProgressiveNifti(reader, {
    signal: controller.signal, chunkBytes: 64, maxBytes: 2048, maxPreviewBytes: firstEnd,
    onPreview(preview) {
      assert.equal(received, firstEnd);
      assert.equal(compressor.writableEnded, false);
      assert.equal(preview.sample(point), 321);
      compressor.end(bytes.subarray(firstEnd));
    }
  });
  assert.ok((await chunks.next()).done);
  assert.equal(received, bytes.length);
  assert.deepEqual(measureVoxel(image, point, [0, 3]), await headlessReport());
});
