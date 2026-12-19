// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import test from "node:test";
import { gzipSync } from "node:zlib";
import {
  createNiftiSampler, decodeNifti, niftiHeaderSize, parseNiftiHeader
} from "../build/geometry/nifti-codec.mjs";
import { loadProgressiveNifti, openNiftiSeries } from "../build/geometry/progressive.mjs";
import { loadGzipNifti } from "../build/geometry/stream.mjs";

// Write literal .nii fields independently of the reader. The file starts
// three bytes into its backing allocation to expose accidental buffer reads.
function fixture({
  version = 1, little = true, code = 4, bits = 16, shape = [2, 3, 4, 2], extra = 0
} = {}) {
  const second = version === 2;
  const prefix = second ? 544 : 352;
  const offset = prefix + extra;
  const count = shape.reduce((a, b) => a * b);
  const bytes = new Uint8Array(3 + offset + count * bits / 8).subarray(3);
  const view = new DataView(bytes.buffer, 3);
  const real = (at, x) => second ? view.setFloat64(at, x, little) : view.setFloat32(at, x, little);
  const form = (at, n) => second ? view.setInt32(at, n, little) : view.setInt16(at, n, little);
  view.setInt32(0, prefix - 4, little);
  if (second) {
    bytes.set([110, 43, 50, 0, 13, 10, 26, 10], 4);
    view.setBigInt64(168, BigInt(offset), little);
    view.setInt32(500, 10, little);
  } else {
    bytes.set([110, 43, 49, 0], 344);
    view.setFloat32(108, offset, little);
    bytes[123] = 10;
  }
  view.setInt16(second ? 12 : 70, code, little);
  view.setInt16(second ? 14 : 72, bits, little);
  [shape.length, ...shape].forEach((n, i) => {
    if (second) view.setBigInt64(16 + 8 * i, BigInt(n), little);
    else view.setInt16(40 + 2 * i, n, little);
  });
  form(second ? 344 : 252, 1);
  form(second ? 348 : 254, 2);
  [-1, 2, 3, 4, 1].forEach((n, i) => real(second ? 104 + 8 * i : 76 + 4 * i, n));
  [0.5, 0.5, 0.5, 10, 20, 30].forEach((n, i) => real(second ? 352 + 8 * i : 256 + 4 * i, n));
  [0, -3, 0, 10, 2, 0, 0, 20, 0, 0, 4, 30].forEach((n, i) =>
    real(second ? 400 + 8 * i : 280 + 4 * i, n));
  if (extra) {
    bytes[prefix - 4] = 1;
    view.setInt32(prefix, extra, little);
    view.setInt32(prefix + 4, 6, little);
    bytes.fill(0x7f, prefix + 8, offset);
  }
  return { bytes, view, prefix, offset };
}

const stored = (...xyz) => ({ space: "storedVoxel", xyz });
const world = (...xyz) => ({ space: "worldMM", xyz });

test("NIfTI-2 preserves rotations close to a half-turn at double precision", () => {
  const { bytes, view } = fixture({ version: 2, shape: [1001, 1, 1] });
  const angle = Math.PI - 0.0006;
  view.setFloat64(112, 1, true);
  [0, 0, Math.sin(angle / 2), 0, 0, 0].forEach((value, i) => view.setFloat64(352 + i * 8, value, true));
  const [, y] = decodeNifti(bytes, "qform").locate(stored(1000, 0, 0)).worldMM;
  assert.ok(Math.abs(y - 1000 * Math.sin(angle)) < 1e-8);
});

for (const version of [1, 2]) {
  test(`NIfTI-${version} isolates invalid qform fields from the sform and stored samples`, () => {
    // pixdim[0] (handedness), pixdim[1] (spacing), quatern_b (norm and finiteness).
    for (const [at1, at2, value] of [[76, 104, 2], [80, 112, 0], [256, 352, 1], [256, 352, NaN]]) {
      const { bytes, view, offset } = fixture({ version });
      if (version === 1) view.setFloat32(at1, value, true);
      else view.setFloat64(at2, value, true);
      view.setInt16(offset + 2, 37, true); // stored [1, 0, 0]
      const image = decodeNifti(bytes);
      assert.equal(image.transform.qform.valid, false);
      assert.equal(image.transform.selected, "sform");
      assert.equal(image.sample(world(10, 22, 30)), 37);
      const strict = decodeNifti(bytes, "qform");
      assert.equal(strict.locate(stored(1, 0, 0)).worldMM, null);
      assert.equal(strict.sample(stored(1, 0, 0)), 37);
    }
  });
  for (const little of [true, false]) {
    const name = `NIfTI-${version} ${little ? "little" : "big"}-endian`;
    test(`${name} rejects a dependent sform even when the three rows look different`, () => {
      const { bytes, view, offset } = fixture({ version, little });
      // All entries are exact in binary32. Row 2 is twice row 1 minus row 0.
      const step = 2 ** -20;
      for (let i = 0; i < 3; i++) {
        [1, 1 + i * step, 1 + 2 * i * step, 0].forEach((v, j) => {
          const index = 4 * i + j;
          if (version === 1) view.setFloat32(280 + 4 * index, v, little);
          else view.setFloat64(400 + 8 * index, v, little);
        });
      }
      view.setInt16(offset + 8, 20, little); // [0, 2, 0] on a 2 × 3 × 4 grid
      const image = decodeNifti(bytes);
      assert.equal(image.transform.sform.valid, false);
      assert.equal(image.transform.selected, "qform");
      assert.equal(image.sample(world(10, 20, 36)), 20);
      const strict = decodeNifti(bytes, "sform");
      assert.equal(strict.transform.selected, null);
      assert.equal(strict.sample(stored(0, 2, 0)), 20);
      assert.throws(() => strict.locate(world(10, 20, 36)), RangeError);
    });
    test(`${name} maps all stored centres through independent qform and sform, skipping extensions`, () => {
      const { bytes, view, prefix, offset } = fixture({ version, little, extra: 32 });
      if (version === 2) {
        view.setFloat64(176, -0.5, little);
        view.setFloat64(184, 9, little);
      } else {
        view.setFloat32(112, -0.5, little);
        view.setFloat32(116, 9, little);
      }
      for (let index = 0; index < 48; index++) view.setInt16(offset + 2 * index, index - 24, little);
      const before = bytes.slice();
      assert.equal(niftiHeaderSize(bytes.subarray(0, 4)), prefix);
      const header = parseNiftiHeader(bytes.subarray(0, prefix), bytes.length);
      assert.equal(header.version, version);
      assert.equal(header.littleEndian, little);
      assert.equal(header.nifti.qform.qfac, -1);
      assert.deepEqual(header.info, {
        dimensions: [2, 3, 4], frames: 2, offset, frameBytes: 48, totalBytes: offset + 96
      });
      const s = decodeNifti(bytes);
      const q = decodeNifti(bytes, "qform");
      assert.equal(s.transform.selected, "sform");
      assert.equal(s.transform.conflict, true);
      assert.equal(q.transform.selected, "qform");
      for (let index = 0; index < 48; index++) {
        const i = index % 2, j = Math.floor(index / 2) % 3, k = Math.floor(index / 6) % 4;
        const t = Math.floor(index / 24);
        const value = 21 - index / 2;
        const sPoint = world(10 - 3*j, 20 + 2*i, 30 + 4*k);
        const qPoint = world(10 - 4*k, 20 + 2*i, 30 + 3*j);
        assert.deepEqual(s.locate(stored(i, j, k)).worldMM, sPoint.xyz);
        assert.deepEqual(q.locate(stored(i, j, k)).worldMM, qPoint.xyz);
        assert.equal(s.sample(stored(i, j, k), t), value);
        assert.equal(s.sample(sPoint, t), value);
        assert.equal(q.sample(qPoint, t), value);
      }
      assert.deepEqual(bytes, before);
    });

    test(`${name} handles each scalar width, signedness, NaN and disabled scaling`, () => {
      for (const [code, type, bits, values] of [
        [2, "Uint8", 8, [0, 128, 255]],
        [256, "Int8", 8, [-128, 0, 127]],
        [4, "Int16", 16, [-32768, 1, 32767]],
        [512, "Uint16", 16, [0, 32768, 65535]],
        [8, "Int32", 32, [-2147483648, -1, 2147483647]],
        [768, "Uint32", 32, [0, 2147483648, 4294967295]],
        [16, "Float32", 32, [NaN, -0, 1.125]],
        [64, "Float64", 64, [1 + Number.EPSILON, Infinity, -Infinity]]
      ]) {
        const { bytes, view, offset } = fixture({ version, little, code, bits, shape: [3, 1, 1] });
        if (version === 2) view.setFloat64(184, NaN, little);
        else view.setFloat32(116, 999, little);
        values.forEach((v, i) => view[`set${type}`](offset + i * bits / 8, v, little));
        const image = decodeNifti(bytes);
        assert.equal(image.frames, 1);
        assert.deepEqual(values.map((_, i) => image.sample(stored(i, 0, 0))), values, type);
      }
    });
  }
}

test("big-endian NIfTI-2 gzip previews preserve geometry before the CRC arrives", { timeout: 5000 }, async t => {
  const { bytes, view, offset } = fixture({ version: 2, little: false, extra: 32 });
  view.setFloat64(176, -0.5, false);
  view.setFloat64(184, 9, false);
  for (let i = 0; i < 48; i++) view.setInt16(offset + 2 * i, i - 24, false);
  const data = gzipSync(bytes);
  const point = world(4, 22, 42);
  for (const corrupt of [false, true]) {
    const { promise: previewed, resolve: release } = Promise.withResolvers();
    let preview;
    async function* chunks() {
      // Hold the eight-byte gzip trailer until the first frame is usable.
      const trailer = data.length - 8;
      for (let i = 0; i < data.length; i++) {
        if (i === trailer) await previewed;
        yield Uint8Array.of(corrupt && i === trailer ? data[i] ^ 1 : data[i]);
      }
    }
    const pending = loadGzipNifti(chunks(), {
      signal: t.signal, maxBytes: 8192, chunkBytes: 1024, maxPreviewBytes: offset + 48,
      maxCompressedBytes: data.length, maxDecodedBytes: bytes.length,
      decompress(input, signal) {
        return ReadableStream.from(input).pipeThrough(new DecompressionStream("gzip"), { signal });
      },
      onPreview(image) {
        preview = {
          frames: image.frames, worldMM: image.locate(stored(1, 2, 3)).worldMM, value: image.sample(point)
        };
        release();
      }
    });
    if (corrupt) await assert.rejects(pending);
    else assert.equal((await pending).sample(point, 1), -2.5);
    assert.deepEqual(preview, { frames: 1, worldMM: point.xyz, value: 9.5 });
  }
});

test("single-voxel reads preserve scaled zero and report nonfinite measurements as missing", async t => {
  for (const version of [1, 2]) for (const little of [true, false]) {
    const { bytes, view, offset } = fixture({ version, little, code: 16, bits: 32, shape: [3, 1, 1] });
    const start = version === 1 ? 112 : 176;
    const put = version === 1 ? "setFloat32" : "setFloat64";
    view[put](start, 2, little);
    view[put](start + (version === 1 ? 4 : 8), -3, little);
    [1.5, NaN, Infinity].forEach((v, i) => view.setFloat32(offset + 4 * i, v, little));
    const series = await openNiftiSeries({
      size: bytes.length, async read(at, n) { return bytes.slice(at, at + n); }
    }, { signal: t.signal, maxBytes: 1024, chunkBytes: 3 });
    try {
      for (const resident of [false, true]) {
        if (resident) await series.loadFrame(0);
        assert.equal(await series.readVoxel(stored(0, 0, 0), 0), 0);
        assert.equal(await series.readVoxel(stored(1, 0, 0), 0), null);
        assert.equal(await series.readVoxel(stored(2, 0, 0), 0), null);
        assert.equal(series.cachedBytes, resident ? 12 : 0);
      }
    } finally {
      series.dispose();
    }
  }
});

test("a page is borrowed and indexed locally, including when the backing offset is unaligned", () => {
  const { bytes, offset, view } = fixture({ code: 768, bits: 32 });
  view.setFloat32(112, 2, true);
  view.setFloat32(116, -3, true);
  const header = parseNiftiHeader(bytes, bytes.length);
  const page = bytes.subarray(offset + 4, offset + 12);
  const read = createNiftiSampler(header, page);
  const image = decodeNifti(bytes);
  // Deliberate mutation proves there is no second, decoded storage array.
  view.setUint32(offset + 4, 4294967295, true);
  assert.equal(read(0), 8589934587);
  assert.equal(read(1), -3);
  assert.equal(image.sample(stored(1, 0, 0)), read(0));
  for (const index of [-1, 0.5, 2, Infinity]) assert.throws(() => read(index), RangeError);
  for (const invalid of [page.subarray(1), new Uint8Array(0), bytes]) {
    assert.throws(() => createNiftiSampler(header, invalid), RangeError);
  }
});

test("qform fallback handles half turns, zero qfac and spatial units without inventing a transform", () => {
  const { bytes, view } = fixture();
  view.setFloat32(284, 0, true); // singular sform
  view.setFloat32(76, 0, true);
  [0, 0, 1].forEach((n, i) => view.setFloat32(256 + 4 * i, n, true));
  const point = stored(1, 2, 3);
  for (const [unit, factor] of [[1, 1000], [2, 1], [3, 0.001]]) {
    bytes[123] = unit | 8;
    const image = decodeNifti(bytes);
    assert.equal(image.transform.selected, "qform");
    const xyz = image.locate(point).worldMM;
    [8, 14, 42].forEach((n, i) => assert.ok(Math.abs(xyz[i] - n * factor) < 1e-10));
  }
  bytes[123] = 0;
  assert.equal(decodeNifti(bytes).locate(point).worldMM, null);
  bytes[123] = 10;
  bytes.fill(0, 280, 328); // sform declared but all three rows left blank
  assert.equal(decodeNifti(bytes).transform.selected, "qform");
  view.setInt16(252, 0, true);
  const image = decodeNifti(bytes);
  assert.equal(image.transform.selected, null);
  assert.equal(image.sample(point), 0);
  assert.throws(() => image.sample(world(0, 0, 0)), RangeError);
});

test("malformed headers and non-scalar or inconsistent files fail before sampling", () => {
  for (const change of [
    h => h.setInt32(0, 0, true), h => h.setUint8(345, 105), h => h.setUint8(348, 1),
    h => h.setInt16(40, 5, true), h => h.setInt16(42, -1, true), h => h.setInt16(48, 0, true),
    h => h.setInt16(70, 128, true), h => h.setInt16(70, 1024, true), h => h.setInt16(72, 32, true),
    h => h.setFloat32(108, 351, true), h => h.setFloat32(108, 352.5, true),
    h => h.setFloat32(112, NaN, true),
    h => { h.setFloat32(112, 1, true); h.setFloat32(116, Infinity, true); }
  ]) {
    const { bytes, view } = fixture();
    change(view);
    assert.throws(() => decodeNifti(bytes), RangeError);
  }
  const { bytes, view } = fixture({ version: 2 });
  assert.throws(() => decodeNifti(view), TypeError);
  for (const end of [0, 3, 540, 543, bytes.length - 1]) {
    assert.throws(() => decodeNifti(bytes.subarray(0, end)), RangeError);
  }
  assert.throws(() => decodeNifti(new Uint8Array([...bytes, 0])), RangeError);
  view.setUint8(11, 0);
  assert.throws(() => decodeNifti(bytes), /magic/);
});

test("NIfTI-2 accepts exact large dimensions and offsets, rejects unsafe fields and products", () => {
  const { bytes, view } = fixture({ version: 2, shape: [1, 1, 1] });
  const prefix = bytes.subarray(0, 544);
  const parse = size => parseNiftiHeader(prefix, size);
  view.setBigInt64(24, 65537n, true);
  view.setBigInt64(168, 2n ** 32n, true);
  const length = 2 ** 32 + 2 * 65537;
  assert.equal(parse(length).info.frameBytes, 131074);
  assert.equal(parse(length).info.offset, 4294967296);
  for (const i of [24, 32, 40, 168]) {
    const original = view.getBigInt64(i, true);
    for (const invalid of [-1n, 0n, 2n ** 53n + 1n]) {
      view.setBigInt64(i, invalid, true);
      assert.throws(() => parse(length), /dimension or offset/);
    }
    view.setBigInt64(i, original, true);
  }
  view.setBigInt64(168, 545n, true);
  assert.throws(() => parse(545 + 131074), /misaligned/);
  view.setBigInt64(168, 544n, true);
  view.setBigInt64(32, 2n ** 40n, true);
  assert.throws(() => parse(length), /Unsafe/);
});

const interval = (start, end) => Array.from({ length: end - start }, (_, i) => start + i);
function trackedSource(bytes) {
  const visited = [];
  // Reuse an unaligned range buffer. Only the latest read remains valid.
  const staging = new Uint8Array(3 + 17).subarray(3);
  return {
    size: bytes.length, visited,
    async read(start, length, signal) {
      signal.throwIfAborted();
      assert.ok(start >= 0 && length > 0 && length <= staging.length && start + length <= bytes.length);
      visited.push(...interval(start, start + length));
      staging.fill(0xa5);
      staging.set(bytes.subarray(start, start + length));
      return staging.subarray(0, length);
    }
  };
}

for (const version of [1, 2]) {
  test(`NIfTI-${version} sequential and paged reads match direct scaled uint32 qform samples with a reused buffer`, async () => {
    const little = version === 1;
    const { bytes, view, prefix, offset } = fixture({ version, little, code: 768, bits: 32, extra: 32 });
    if (version === 1) {
      // Both forms present. Choosing qform must override a conflicting sform.
      view.setFloat32(112, -0.5, true);
      view.setFloat32(116, 7, true);
    } else {
      view.setInt32(348, 0, false); // big-endian, qform only
      view.setFloat64(176, -0.5, false);
      view.setFloat64(184, 7, false);
    }
    for (let n = 0; n < 48; n++) view.setUint32(offset + n * 4, 0xfffffff0 - n, little);
    const direct = decodeNifti(bytes, "qform");
    const last = world(-2, 22, 36);
    const options = {
      signal: new AbortController().signal, preference: "qform",
      maxBytes: 1024, chunkBytes: 17, maxPreviewBytes: offset + 96
    };
    const sequential = trackedSource(bytes);
    let previewCount = 0;
    const full = await loadProgressiveNifti(sequential, {
      ...options,
      onPreview(image) {
        previewCount++;
        assert.equal(image.frames, 1);
        assert.equal(image.sample(last), -2147483633 + 23 / 2);
        assert.deepEqual(sequential.visited, interval(0, offset + 96));
      }
    });
    assert.equal(previewCount, 1);
    assert.deepEqual(sequential.visited, interval(0, bytes.length));

    const source = trackedSource(bytes);
    const paged = await openNiftiSeries(source, options);
    try {
      assert.deepEqual(source.visited, interval(0, prefix));
      assert.equal(paged.sample(last, 1), null);
      await paged.loadSlice(1, 3);
      // A stored 2 × 3 slice is 24 bytes. Skip all extensions and preceding slices.
      const firstRead = [...interval(0, prefix), ...interval(offset + 168, bytes.length)];
      assert.deepEqual(source.visited, firstRead);
      assert.equal(paged.sample(last, 1), -2147483633 + 47 / 2);
      assert.equal(paged.sample(last, 0), null);
      await paged.loadFrame(0);
      await paged.loadFrame(1);
      assert.deepEqual(source.visited, [...firstRead, ...interval(offset, offset + 168)]);
      for (const image of [direct, full, paged]) {
        assert.equal(image.transform.selected, "qform");
        for (let n = 0; n < 48; n++) {
          const i = n % 2, j = Math.floor(n / 2) % 3, k = Math.floor(n / 6) % 4;
          const p = world(10 - 4*k, 20 + 2*i, 30 + 3*j);
          assert.equal(image.sample(p, Math.floor(n / 24)), -2147483633 + n / 2);
        }
      }
    } finally {
      paged.dispose();
    }
  });
}

test("the NIfTI-2 prefix must fit before either reader fetches the extended header", async t => {
  const { bytes } = fixture({ version: 2, little: false });
  for (const open of [loadProgressiveNifti, openNiftiSeries]) {
    // Promotion holds the initial 352 bytes and the 544-byte header together.
    for (const [size, maxBytes] of [[543, 896], [bytes.length, 895]]) {
      const source = trackedSource(bytes.subarray(0, size));
      await assert.rejects(open(source, {
        signal: t.signal, maxBytes, chunkBytes: 17, maxPreviewBytes: 0,
        onHeader() { assert.fail("announced an unreadable header"); }
      }), /Truncated NIfTI-2 header or insufficient/);
      assert.deepEqual(source.visited, interval(0, 352));
    }
    const source = trackedSource(bytes);
    const image = await open(source, { signal: t.signal, maxBytes: 896, chunkBytes: 17, maxPreviewBytes: 0 });
    assert.equal(image.frames, 2);
    assert.deepEqual(source.visited, interval(0, open === openNiftiSeries ? 544 : bytes.length));
    image.dispose?.();
  }
});

test("a sparse two-byte signal cannot evict a displayed slice to make room for staging", async t => {
  const { bytes, view, offset } = fixture({ shape: [16, 16, 2, 2] });
  // Voxel (2,3,0) starts at byte 100 of each 1024-byte frame.
  view.setInt16(offset + 100, -27, true);
  view.setInt16(offset + 1124, 32001, true);
  const source = trackedSource(bytes);
  const open = maxBytes => openNiftiSeries(source, { signal: t.signal, chunkBytes: 1, maxBytes });
  await assert.rejects(open(512), /One stored slice/);
  assert.deepEqual(source.visited, interval(0, 352));
  for (const budget of [514, 515]) {
    const series = await open(budget);
    await series.loadSlice(0, 0);
    source.visited.length = 0;
    const signal = series.sampleSignal(stored(2, 3, 0), { maxSamples: 2 });
    if (budget === 514) {
      await assert.rejects(signal, /Insufficient staging/);
      assert.deepEqual(source.visited, []);
    } else {
      assert.deepEqual(await signal, [{ frame: 0, value: -27 }, { frame: 1, value: 32001 }]);
      assert.deepEqual(source.visited, [offset + 1124, offset + 1125]);
    }
    assert.equal(series.cachedBytes, 512);
    assert.equal(series.sample(stored(2, 3, 0)), -27);
    series.dispose();
  }
});

test("both bounded readers reject bad NIfTI-2 magic without requesting extensions or samples", async () => {
  const { bytes, prefix } = fixture({ version: 2, little: false, extra: 32 });
  bytes[11] = 0;
  for (const open of [loadProgressiveNifti, openNiftiSeries]) {
    const source = trackedSource(bytes);
    await assert.rejects(open(source, {
      signal: new AbortController().signal, maxBytes: 1024, chunkBytes: 17, maxPreviewBytes: 1024
    }), /magic/);
    assert.deepEqual(source.visited, interval(0, prefix));
  }
});

test("an odd depth uses a short last page without crossing frames or losing cache capacity", async t => {
  const depth = 65537, chunkBytes = 32768;
  const { bytes, offset } = fixture({ version: 2, code: 2, bits: 8, shape: [1, 1, depth, 2] });
  for (let n = 0; n < depth * 2; n++) bytes[offset + n] = n % 251;
  const reads = [];
  const series = await openNiftiSeries({
    size: bytes.length,
    async read(start, length) {
      reads.push([start, length]);
      return bytes.slice(start, start + length);
    }
  }, { signal: t.signal, chunkBytes, maxBytes: depth + chunkBytes });
  t.after(() => series.dispose());
  assert.equal(series.pageBytes, chunkBytes);
  assert.equal(series.capacityBytes, depth);
  const last = stored(0, 0, depth - 1);
  for (const frame of [0, 1]) {
    const at = offset + frame * depth;
    reads.length = 0;
    await series.loadFrame(frame);
    assert.deepEqual(reads, [[at, chunkBytes], [at + chunkBytes, chunkBytes], [at + 2 * chunkBytes, 1]]);
    assert.equal(series.cachedBytes, depth);
    for (const k of [0, chunkBytes - 1, chunkBytes, depth - 2, depth - 1]) {
      assert.equal(series.sample(stored(0, 0, k), frame), (frame * depth + k) % 251);
    }
    assert.equal(series.sample(last, 1 - frame), null);
  }
  reads.length = 0;
  await series.loadSlice(0, depth - 1);
  assert.deepEqual(reads, [[offset + depth - 1, 1]]);
  assert.equal(series.cachedBytes, chunkBytes + 2);
  assert.deepEqual(await series.sampleSignal(last, { maxSamples: 2 }), [
    { frame: 0, value: (depth - 1) % 251 }, { frame: 1, value: (depth * 2 - 1) % 251 }
  ]);
  await series.loadFrame(1);
  assert.deepEqual(reads, [[offset + depth - 1, 1], [offset + depth, chunkBytes]]);
  assert.equal(series.cachedBytes, depth);
  assert.equal(series.sample(last), null);
});

test("several short pages can make room for a larger page without publishing a cancelled read", async t => {
  const { bytes, offset } = fixture({ shape: [11, 11, 5, 6] });
  const slice = 242, frameBytes = 5 * slice;
  const held = Promise.withResolvers(), started = Promise.withResolvers();
  const series = await openNiftiSeries({
    size: bytes.length,
    async read(start, length, signal) {
      if (start === offset + slice && signal !== t.signal) {
        started.resolve();
        await held.promise;
      }
      return bytes.slice(start, start + length);
    }
  }, { signal: t.signal, chunkBytes: 2 * slice, maxBytes: frameBytes + slice });
  t.after(() => series.dispose());
  // Five clipped, one-slice pages fill the cache. A full page takes two reads.
  for (let i = 0; i < 5; i++) await series.loadSlice(i, 4);
  assert.equal(series.cachedBytes, frameBytes);
  const controller = new AbortController();
  const pending = series.loadSlice(0, 0, controller.signal);
  await started.promise;
  controller.abort();
  await assert.rejects(pending, { name: "AbortError" });
  assert.equal(series.cachedBytes, 3 * slice);
  assert.equal(series.sample(stored(0, 0, 0)), null);
  for (let i = 0; i < 5; i++) assert.equal(series.isResident(i, 4), i >= 2);
  await series.loadFrame(5);
  held.resolve();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(series.cachedBytes, frameBytes);
  assert.equal(series.sample(stored(0, 0, 0)), null);
  assert.equal(series.sample(stored(0, 0, 0), 5), 0);
});

test("tiny transfers bound page metadata without preventing a fitting frame", async t => {
  for (const [depth, frames] of [[1, 8193], [8193, 1]]) {
    const { bytes } = fixture({ version: 2, shape: [1, 1, depth, frames], code: 2, bits: 8 });
    const series = await openNiftiSeries({
      size: bytes.length,
      async read(start, length) { return bytes.slice(start, start + length); }
    }, { signal: t.signal, chunkBytes: 2, maxBytes: 16384 });
    t.after(() => series.dispose());
    assert.ok(series.capacityBytes / series.pageBytes <= 4096);
    assert.ok(series.capacityBytes >= depth);
    await series.loadFrame(0);
    assert.equal(series.cachedBytes, depth);
    assert.equal(series.sample(stored(0, 0, depth - 1)), 0);
  }
});

test("regular NIfTI time axes preserve offsets and do not assume units or playback speed", () => {
  for (const version of [1, 2]) for (const little of [false, true]) {
    const { bytes, view } = fixture({ version, little });
    function timed(unit, interval, offset) {
      if (version === 1) {
        view.setUint8(123, 2 | unit);
        view.setFloat32(92, interval, little);
        view.setFloat32(136, offset, little);
      } else {
        view.setInt32(500, 2 | unit, little);
        view.setFloat64(136, interval, little);
        view.setFloat64(216, offset, little);
      }
      return decodeNifti(bytes).timing;
    }
    for (const [unit, factor] of [[8, 1], [16, 1000], [24, 1000000]]) {
      const timing = timed(unit, 1.25 * factor, -0.5 * factor);
      assert.deepEqual(timing, { stepSeconds: 1.25, offsetSeconds: -0.5 });
      assert(Object.isFrozen(timing));
    }
    for (const unit of [0, 32, 40, 48, 56]) assert.equal(timed(unit, 1, 0), null);
    for (const invalid of [0, -1, NaN, Infinity]) assert.equal(timed(8, invalid, 0), null);
    assert.equal(timed(8, 1, NaN), null);
    assert.equal(timed(8, 1, 1e30), null);
    assert.equal(decodeNifti(fixture({ version, little, shape: [2, 3, 4] }).bytes).timing, null);
  }
});
