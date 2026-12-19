// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createContext, runInContext } from "node:vm";

const read = path => readFileSync(new URL(path, import.meta.url));
const source = [
  "lib/pako", "lib/utils", "lib/loader", "volume-viewer/lib/utils",
  ...["minc", "netcdf", "hdf5"].map(name => "volume-viewer/volume-loaders/" + name)
].map(path => "../src/brainbrowser/" + path + ".js");
const bundle = ["../build/brainbrowser-2.5.6/brainbrowser.volume-viewer.min.js"];

function load(files) {
  const context = createContext({
    __coverage__: globalThis.__coverage__,
    document: { createElement: () => ({ getContext: () => null }) },
    BrainBrowser: { VolumeViewer: { volume_loaders: {} } }, TextDecoder, TextEncoder
  });
  runInContext("this.window = this; delete Array.prototype.find", context);
  for (const file of files) runInContext(read(file).toString(), context, { filename: file });
  const utils = context.BrainBrowser.VolumeViewer.utils;
  function decode(fixture, limit) {
    context.bytes = typeof fixture === "string" ? read("./formats/" + fixture + ".mnc") : fixture;
    const input = runInContext("Uint8Array.from(bytes).buffer", context);
    const result = utils.hdf5Loader(input, limit);
    assert.deepEqual(Buffer.from(input), context.bytes, "preserve original bytes");
    return result;
  }
  return { context, utils, decode };
}

if (process.env.BB_H5PY) {
  test("h5py edited MINC 2 indexes preserve samples and fill values in both builds", t => {
    const dir = mkdtempSync(join(tmpdir(), "bb-minc-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    execFileSync(process.env.BB_H5PY, [join(import.meta.dirname, "formats/minc-layouts.py"), dir]);
    const scans = readdirSync(dir).filter(file => file.endsWith(".mnc"));
    assert.equal(scans.length, 16);
    for (const files of [source, bundle]) {
      const { decode } = load(files);
      let samples = 0;
      for (const file of scans) {
        const { header_text, raw_data } = decode(readFileSync(join(dir, file)));
        const bits = Number(file.split("-")[1]);
        assert.equal(JSON.parse(header_text).datatype, "float" + bits);
        assert.deepEqual(Buffer.from(raw_data), readFileSync(join(dir, file.replace(/\.mnc$/, ".raw"))), file);
        samples += raw_data.byteLength * 8 / bits;
      }
      assert.equal(samples, 48000);
    }
  });
}

for (const [name, files] of Object.entries({ source, bundle })) {
  test(name + " draws every plane of a two-frame MINC ramp under all 48 axis layouts", () => {
    const { context } = load(files);
    const lengths = { x: 2, y: 3, z: 4 };
    for (const order of ["xyz", "xzy", "yxz", "yzx", "zxy", "zyx"]) {
      for (let mask = 0; mask < 8; mask++) {
        const names = [...order].map(axis => axis + "space");
        const header = { order: ["time", ...names], time: { space_length: 2 }, datatype: "uint16" };
        // Always encode 1000t + 100z + 10y + x at displayed (x, y, z).
        const samples = new Uint16Array(48);
        for (const [i, axis] of [...order].entries()) {
          const step = mask & (1 << i) ? -1 : 1;
          const size = lengths[axis];
          const start = step < 0 ? size - 1 : 0;
          header[names[i]] = { start, step, space_length: size };
        }
        for (let index = 0; index < samples.length; index++) {
          let n = index;
          const point = {};
          for (let i = 2; i >= 0; i--) {
            const { start, step, space_length } = header[names[i]];
            point[order[i]] = start + step * (n % space_length);
            n = Math.floor(n / space_length);
          }
          samples[index] = 1000 * n + 100 * point.z + 10 * point.y + point.x;
        }
        let volume;
        context.BrainBrowser.VolumeViewer.volume_loaders.minc({
          header_source: JSON.stringify(header), raw_data_source: samples.buffer
        }, result => { volume = result; });
        for (let t = 0; t < 2; t++) {
          for (let z = 0; z < 4; z++) for (let y = 0; y < 3; y++) for (let x = 0; x < 2; x++) {
            const expected = 1000 * t + 100 * z + 10 * y + x;
            assert.equal(volume.slice("xspace", x, t).data[(3 - z) * 3 + y], expected);
            assert.equal(volume.slice("yspace", y, t).data[(3 - z) * 2 + x], expected);
            assert.equal(volume.slice("zspace", z, t).data[(2 - y) * 2 + x], expected);
          }
        }
      }
    }
  });

  test(name + " reads a sole MINC 1 record variable without inter-frame padding", () => {
    const { utils } = load(files);
    // libnetcdf 4.10.1, CDF-1, short image(time = UNLIMITED, xspace = 3).
    // The header reserves eight bytes per record but each frame occupies six.
    const file = Buffer.from(
      "Q0RGAQAAAAIAAAAKAAAAAgAAAAR0aW1lAAAAAAAAAAZ4c3BhY2UAAAAAAAMAAAAAAAAAAAAAAAsAAAAB" +
      "AAAABWltYWdlAAAAAAAAAgAAAAAAAAABAAAAAAAAAAAAAAADAAAACAAAAGgACwAMAA0AFQAWABc=", "base64");
    assert.equal(file.readUInt32BE(96), 8);
    for (const size of [8, 6]) { // SciPy writes the unpadded size.
      file.writeUInt32BE(size, 96);
      const image = utils.netcdfReader(Uint8Array.from(file).buffer).children[0];
      assert.deepEqual([...image.dims], [2, 3]);
      assert.deepEqual([...image.array], [11, 12, 13, 21, 22, 23]);
    }
  });

  test(name + " validates MINC 1 record strides before reading later frames", () => {
    const { decode } = load(files);
    const original = read("./formats/records.mnc");
    const values = new Float32Array(decode(original).raw_data);
    assert.deepEqual([values[0], values[24], values[47]], [-5, 95, 140]);
    const size = original.indexOf("unsigned") + 12;
    assert.equal(original.readUInt32BE(size), 48);
    const file = Buffer.from(original);
    file.writeUInt32BE(40, size);
    assert.throws(() => decode(file), /NetCDF variable size/);
    file.writeUInt32BE(48, size);
    file.writeUInt32BE(original.readUInt32BE(size + 4) - 4, size + 4);
    assert.throws(() => decode(file), /NetCDF record offset/);
    assert.throws(() => decode(original.subarray(0, -1)), /Incomplete NetCDF records/);
  });

  test(name + " rejects MINC 1 samples inside the header and aliased calibration tables", () => {
    const { decode } = load(files);
    const file = read("./formats/limits1.mnc");
    const maximum = file.indexOf("image-max") + 36;
    const minimum = file.indexOf("image-min") + 36;
    assert.equal(file.readUInt32BE(maximum), file.readUInt32BE(minimum) + 16);
    file.writeUInt32BE(file.readUInt32BE(minimum), maximum);
    assert.throws(() => decode(file), /NetCDF variable offset/);
    const original = read("./formats/limits1.mnc");
    assert.throws(() => decode(original.subarray(0, -1)), /Incomplete NetCDF data/);
    // First variable is a 32-byte coordinate array at the end of the header.
    assert.equal(original.readUInt32BE(0xc8), 0x2a8);
    original.writeUInt32BE(0, 0xc8);
    assert.throws(() => decode(original), /NetCDF variable offset/);
  });

  test(name + " rejects malformed MINC 1 field lengths, types and tags", () => {
    const { utils, decode } = load(files);
    const original = read("./formats/limits1.mnc");
    const attr = original.indexOf("valid_min");
    for (const [offset, value, reason] of [
      [attr - 4, 0xffffffff, /NetCDF name length/],
      [attr - 4, 10, /NetCDF name/], // declared name would include a null byte
      [original.indexOf("xspace") - 4, 5, /NetCDF name padding/],
      [attr + 12, 7, /NetCDF type/],
      [attr + 16, 65535, /Incomplete NetCDF data/],
      [8, 11, /NetCDF list/],
      [0xc4, 16, /NetCDF variable size/]
    ]) {
      const file = Buffer.from(original);
      file.writeUInt32BE(value, offset);
      assert.throws(() => decode(file), reason);
    }
    const oversized = Buffer.from(original);
    for (const axis of ["xspace", "yspace"]) oversized.writeUInt32BE(0x7fffffff, oversized.indexOf(axis) + 8);
    assert.throws(() => decode(oversized), /NetCDF variable size/);
    for (const header of ["CDF\x02", "bad!"]) {
      assert.throws(() => utils.netcdfReader(new TextEncoder().encode(header).buffer), /NetCDF file/);
    }
  });

  test(name + " rejects duplicate MINC 1 attributes, variables and dimensions", () => {
    const { decode } = load(files);
    for (const [from, to] of [["valid_min", "valid_max"], ["image-min", "image-max"], ["xspace", "yspace"]]) {
      const file = read("./formats/limits1.mnc");
      file.write(to, file.indexOf(from));
      assert.throws(() => decode(file), /Duplicate NetCDF/, from);
    }
  });

  test(name + " never substitutes a regular grid for an irregular MINC spatial axis", () => {
    const { utils, decode } = load(files);
    const file = read("./formats/float32.mnc");
    const x = utils.netcdfReader(Uint8Array.from(file).buffer).children[0];
    assert.equal(x.name, "xspace");
    assert.equal(x.attributes.spacing, "regular__");
    // At x = 5, explicit coordinates [11, 9, 5, 4] select sample -3
    // at index 2. Using start = 11 and step = -2 would select -2 at 3.
    file.write("irregular", file.indexOf("regular__"));
    file.writeDoubleBE(5, x.begin + 16);
    file.writeDoubleBE(4, x.begin + 24);
    assert.throws(() => decode(file), /irregular MINC spacing for xspace/);

    // Replace the first MINC 2 step with a scalar spacing attribute.
    // A fixed-width 24-byte string fits the same v1 message.
    const hdf = read("./formats/limits2.mnc");
    const step = hdf.indexOf("step");
    assert.equal(hdf.readUInt16LE(step - 14), 56);
    const attribute = Buffer.alloc(56);
    attribute.set([1, 0, 8, 0, 8, 0, 8, 0]);
    attribute.write("spacing", 8);
    attribute.set([0x13, 0, 0, 0, 24], 16);
    attribute[24] = 1;
    attribute.write("irregular", 32);
    hdf.set(attribute, step - 8);
    assert.throws(() => decode(hdf), /irregular MINC spacing for zspace/);
  });

  test(name + " rejects invalid MINC spatial values before serializing the header", () => {
    const { decode } = load(files);
    for (const [field, offset, original, value] of [
      ["step", 12, -2, 0], ["start", 16, 11, Infinity], ["direction_cosines", 28, 1, NaN]
    ]) {
      const file = read("./formats/float32.mnc");
      const valueAt = file.indexOf(field) + offset;
      assert.equal(file.readDoubleBE(valueAt), original);
      file.writeDoubleBE(value, valueAt);
      assert.throws(() => decode(file), /Invalid MINC .*xspace/, field);
    }

    // A v3 numeric attribute with a null dataspace has no scalar to read.
    const file = read("./formats/attributes2.mnc");
    const space = file.indexOf("step") + 5 + 20;
    assert.deepEqual([...file.subarray(space, space + 4)], [2, 0, 0, 0]);
    file[space + 3] = 2;
    assert.throws(() => decode(file), /Invalid MINC step for zspace/);
  });

  test(name + " rejects unknown HDF5 attribute versions before assuming a padding rule", () => {
    const { decode } = load(files);
    const file = read("./formats/limits2.mnc");
    const version = file.indexOf("step") - 8;
    assert.equal(file[version], 1);
    for (const value of [0, 4]) {
      file[version] = value;
      assert.throws(() => decode(file), /HDF5 attribute version/);
    }
  });

  test(name + " requires a single leading record dimension in MINC 1 variables", () => {
    const { decode } = load(files);
    const file = read("./formats/records.mnc");
    const axis = file.indexOf("image") + 16;
    assert.equal(file.readUInt32BE(axis), 1);
    file.writeUInt32BE(99, axis);
    assert.throws(() => decode(file), /dimension id/);
    file.writeUInt32BE(0, axis);
    assert.throws(() => decode(file), /NetCDF record dimension/);
    file.writeUInt32BE(0, file.indexOf("zspace") + 8);
    assert.throws(() => decode(file), /Multiple NetCDF record dimensions/);
  });

  test(name + " reads past dense MINC 2 link padding and rejects damaged metadata", () => {
    const { decode } = load(files);
    const file = read("./formats/dense2.mnc");
    assert.deepEqual(decode(file).raw_data, decode("unsigned32").raw_data);

    // Each link has a three-byte prefix, eight-byte name and eight-byte address.
    const padding = file.indexOf("entry024") + 16;
    const last = file.indexOf("entry025") - 3;
    assert.equal(file.subarray(padding, padding + 16).equals(Buffer.alloc(16)), true);
    assert.deepEqual([...file.subarray(last, last + 3)], [1, 0, 8]);
    file[padding + 8] = 1;
    assert.throws(() => decode(file), /link padding/);
    file[padding + 8] = 0;
    file.fill(0, last, last + 19);
    assert.throws(() => decode(file), /Missing HDF5 links/);
  });

  for (const [fixture, layout] of [
    ["chunks2", "padded big-endian blocks"], ["attributes2", "dense attribute indexes"],
    ["symbols2", "nested symbol tables with four-byte addresses"],
    ["deep2", "three levels of attributes with four-byte lengths"],
    ["pyramid2", "a compact image after a lower-resolution level"]
  ]) {
    test(name + " reads MINC 2 geometry and per-slice calibration from " + layout, () => {
      const { context, decode } = load(files);
      const { header_text, raw_data } = decode(fixture);
      let volume;
      context.BrainBrowser.VolumeViewer.volume_loaders.minc(
        { header_source: header_text, raw_data_source: raw_data }, result => { volume = result; });
      assert.equal(volume.header.datatype, "float64");
      assert.equal(volume.data.length, 24);
      for (let i = 0; i < 24; i++) {
        const x = i % 4, y = Math.floor(i / 4) % 3, z = Math.floor(i / 12);
        const minimum = i < 12 ? -(2 ** 30) : 2 ** 30;
        const expected = minimum + Math.max(0, Math.min(8, i % 12 - 1)) / 2;
        volume.setWorldCoords(11 - 2 * x, -20 + 3 * y, 30 + 4 * z);
        assert.deepEqual({ ...volume.getVoxelCoords() }, { i: z, j: y, k: x });
        assert.equal(volume.getIntensityValue(), expected, "stored sample " + i);
      }
    });
  }

  test(name + " never inflates a MINC thumbnail or borrows its calibration", () => {
    const { context, decode } = load(files);
    const file = read("./formats/pyramid2.mnc");
    const expected = decode("limits2").raw_data;
    context.BrainBrowser.loader.inflate = () => assert.fail("decoded an unused resolution");
    // Only the lower-resolution image is chunked. The full-size data
    // and both calibration tables fit directly in the file.
    assert.deepEqual(decode(file, 0).raw_data, expected);
    file.write("other-min", file.lastIndexOf("image-min"));
    assert.throws(() => decode(file), /Incomplete MINC calibration tables/);
    // When both tables are absent the primary level uses [0, 1].
    file.write("other-max", file.lastIndexOf("image-max"));
    const values = new Float32Array(decode(file).raw_data);
    assert.deepEqual([values[0], values[2], values[11]], [0, 0.125, 1]);
  });

  test(name + " bounds a compact MINC 2 image within its layout message", () => {
    const { decode } = load(files);
    const file = read("./formats/pyramid2.mnc");
    // Version 3, compact, 24 signed 16-bit samples.
    const layout = file.indexOf(Buffer.from([3, 0, 48, 0]));
    assert.ok(layout > 0);
    file.writeUInt16LE(50, layout + 2);
    assert.throws(() => decode(file), /Incomplete HDF5 compact data/);
  });

  test(name + " requires an intact direct heap for the primary MINC 2 attributes", () => {
    const { decode } = load(files);
    const file = read("./formats/pyramid2.mnc");
    const root = file.indexOf("FHDB");
    assert.ok(root > 0 && !file.includes("FHIB"));
    assert.ok(file.lastIndexOf("dimorder") > root && file.lastIndexOf("valid_range") > root);
    assert.deepEqual(decode(file).raw_data, decode("limits2").raw_data);
    file[root] = 0;
    assert.throws(() => decode(file), /Invalid HDF5 direct block/);
  });

  test(name + " keeps MINC 2 metadata inside the declared HDF5 file", () => {
    const { decode } = load(files);
    const file = read("./formats/pyramid2.mnc");
    const header = file.indexOf("BTHD");
    const root = Number(file.readBigUInt64LE(header + 16));
    const size = file.readUInt32LE(header + 6);
    assert.equal(file.readBigUInt64LE(28), BigInt(file.length));
    assert.equal(file.toString("ascii", root, root + 4), "BTLF");
    // Extra bytes in a host buffer are harmless until the index asks
    // the reader to use them as part of the image's calibration.
    const padded = Buffer.concat([file, file.subarray(root, root + size)]);
    const expected = decode("limits2").raw_data;
    assert.deepEqual(decode(padded).raw_data, expected);
    padded.writeBigUInt64LE(BigInt(file.length), header + 16);
    assert.throws(() => decode(padded), /Invalid HDF5 attribute index node/);
    assert.deepEqual(decode(file).raw_data, expected, "a valid retry retains the calibration");
  });

  test(name + " checks that each MINC 2 attribute block belongs to its heap and slot", () => {
    const { decode } = load(files);
    const file = read("./formats/attributes2.mnc");
    const root = file.indexOf("FHIB");
    const owner = file.readBigUInt64LE(root + 5);
    // The eight-byte owner address and five-byte logical offset follow
    // the signature and version of both kinds of heap block.
    const first = root + 18;
    const direct = Number(file.readBigUInt64LE(first));
    assert.equal(file.toString("ascii", direct, direct + 4), "FHDB");
    assert.equal(file.readBigUInt64LE(direct + 5), owner);
    for (const block of [root, direct]) {
      const other = Buffer.from(file);
      other.writeBigUInt64LE(owner + 1n, block + 5);
      assert.throws(() => decode(other), /Invalid HDF5 heap owner/);
      const shifted = Buffer.from(file);
      shifted[block + 13]++;
      assert.throws(() => decode(shifted), /Invalid HDF5 block offset/);
    }
    const reversed = Buffer.from(file);
    file.copy(reversed, first, first + 8, first + 16);
    file.copy(reversed, first + 8, first, first + 8);
    assert.throws(() => decode(reversed), /Invalid HDF5 block offset/);
  });

  test(name + " rejects a nested MINC 2 attribute heap before interpreting its child as data", () => {
    const { decode } = load(files);
    const file = read("./formats/deep2.mnc");
    const heap = file.indexOf("FRHP");
    // Four columns, 1 KiB initial blocks and a 64 KiB direct block limit.
    const table = heap + 70;
    assert.ok(heap > 0 && file.includes("FHIB"));
    assert.equal(file.readUInt16LE(table), 4);
    assert.equal(file.readUInt32LE(table + 2), 1024);
    assert.equal(file.readUInt32LE(table + 6), 65536);
    // Limit direct blocks to the first two rows. Row three now needs a subtable.
    file.writeUInt32LE(1024, table + 6);
    assert.throws(() => decode(file), /Unsupported nested HDF5 heap/);
  });

  test(name + " rejects unsupported MINC 2 filters, layouts and truncated blocks before inflation", () => {
    const { context, decode } = load(files);
    const original = read("./formats/chunks2.mnc");
    // The v1 filter descriptor has four 16-bit fields before its name.
    const filter = original.indexOf("deflate") - 8;
    assert.equal(original.readUInt16LE(filter), 1);
    const layout = original.indexOf(Buffer.from([3, 2, 4]), filter);
    const tree = Number(original.readBigUInt64LE(layout + 3));
    assert.equal(original.toString("ascii", tree, tree + 6), "TREE\x01\x00");
    context.BrainBrowser.loader.inflate = () => assert.fail("inflated malformed data");
    for (const [offset, value, reason] of [
      [filter, 2, /Unsupported HDF5 filter pipeline/], // shuffle
      [layout, 4, /Unsupported HDF5 layout version/],
      [layout + 1, 3, /Unsupported HDF5 storage layout/]
    ]) {
      const file = Buffer.from(original);
      file[offset] = value;
      assert.throws(() => decode(file), reason);
    }
    // The first raw chunk follows the tree prefix and two sibling pointers.
    const size = tree + 8 + 2 * original[13];
    original.writeUInt32LE(original.length, size);
    assert.throws(() => decode(original), /Invalid HDF5 chunk length/);
  });

  test(name + " reads older MINC 2 chunk layouts with a trailing element width", () => {
    const { decode } = load(files);
    const original = read("./formats/chunks2.mnc");
    const layout = original.indexOf(Buffer.from([8, 0, 32, 0, 0, 0, 0, 0, 3, 2, 4])) + 8;
    assert.ok(layout >= 8);
    // The generator independently verifies these v1 and v2 messages
    // with NiBabel. Only the prefix changes, not the four dimensions.
    const expected = decode("limits2").raw_data;
    for (const version of [1, 2]) {
      const file = Buffer.from(original);
      file.set([version, 4, 2, 0, 0, 0, 0, 0], layout);
      original.copy(file, layout + 8, layout + 3, layout + 27);
      assert.deepEqual(decode(file, 96).raw_data, expected);
    }
  });

  test(name + " reads legacy contiguous MINC 2 calibration using the dataspace and scalar width", () => {
    const { decode } = load(files);
    const original = read("./formats/limits2.mnc");
    // image-max is a table of two doubles. Legacy layouts have an
    // eight-byte prefix and dimensions in place of the v3 byte count.
    const layout = original.lastIndexOf(Buffer.from("08001800000000000301", "hex")) + 8;
    assert.ok(layout >= 8);
    assert.equal(original.readBigUInt64LE(layout + 10), 16n);
    const expected = decode("limits1").raw_data;
    for (const version of [1, 2]) {
      const file = Buffer.from(original);
      file.set([version, 1, 1, 0, 0, 0, 0, 0], layout);
      original.copy(file, layout + 8, layout + 2, layout + 10);
      file.writeUInt32LE(2, layout + 16);
      assert.deepEqual(decode(file).raw_data, expected);
      file[layout + 1] = 2;
      file.writeUInt32LE(8, layout + 20);
      assert.deepEqual(decode(file).raw_data, expected);
    }
  });

  test(name + " keeps contiguous MINC 2 data inside the declared file extent", () => {
    const { decode } = load(files);
    const original = read("./formats/double2.mnc");
    const file = Buffer.concat([original, Buffer.alloc(8)]);
    assert.equal(file.readBigUInt64LE(40), BigInt(original.length));
    assert.deepEqual(decode(file).raw_data, decode(original).raw_data);
    const layout = file.lastIndexOf(Buffer.from("08001800000000000301", "hex"), file.indexOf("dimorder"));
    assert.ok(layout > 0);
    const length = file.readBigUInt64LE(layout + 18);
    // The final double now falls entirely in the trailing bytes.
    file.writeBigUInt64LE(BigInt(file.length) - length, layout + 10);
    assert.throws(() => decode(file), /HDF5 numeric data length/);
  });

  test(name + " checks the primary header and continuation message boundaries", () => {
    const { decode } = load(files);
    const old = read("./formats/limits2.mnc");
    const root = Number(old.readBigUInt64LE(64));
    assert.equal(old[root], 1);
    old.writeUInt32LE(8, root + 8); // space for the prefix but no body
    assert.throws(() => decode(old), /Invalid HDF5 message size/);
    const modern = read("./formats/rgb2.mnc");
    assert.throws(() => decode(modern.subarray(0, -1)), /Invalid HDF5 file extent/);
    const block = modern.indexOf("OCHK");
    assert.ok(block > 0);
    const length = modern.readUInt16LE(block + 5);
    // The last four bytes are the block checksum, outside the payload.
    modern.writeUInt16LE(length + 4, block + 5);
    assert.throws(() => decode(modern), /Invalid HDF5 message size/);
  });

  test(name + " validates MINC 2 chunk width even for an unwritten calibration table", () => {
    const { decode } = load(files);
    const file = read("./formats/sparse2.mnc");
    // The unallocated double table has one extent and one element width.
    const layout = file.indexOf(Buffer.from("030202ffffffffffffffff0200000008000000", "hex"));
    assert.ok(layout > 0);
    file.writeUInt32LE(4, layout + 15);
    assert.throws(() => decode(file), /Invalid HDF5 chunk shape/);
  });

  test(name + " bounds the MINC 2 calibration fill by its message and element width", () => {
    const { decode } = load(files);
    const file = read("./formats/sparse2.mnc");
    // The unallocated image-min table has a double fill of -8.
    const fill = file.indexOf(Buffer.from("040010000100000008000000c020000000000000", "hex"));
    assert.ok(fill > 0);
    file.writeUInt32LE(16, fill + 8);
    assert.throws(() => decode(file), /Incomplete HDF5 fill value/);
    file.writeUInt32LE(4, fill + 8);
    assert.throws(() => decode(file), /Invalid HDF5 fill width/);
  });

  test(name + " reconstructs three MINC 2 frames from a split raw chunk index", () => {
    const { context, decode } = load(files);
    const file = read("./formats/tree2.mnc");
    // Type 1, level 1 identifies the parent of the raw chunk leaves.
    const root = file.indexOf("TREE\x01\x01");
    assert.ok(root > 0 && file.readUInt16LE(root + 6) > 1);
    const { header_text, raw_data } = decode(file);
    let volume;
    context.BrainBrowser.VolumeViewer.volume_loaders.minc(
      { header_source: header_text, raw_data_source: raw_data }, result => { volume = result; });
    assert.equal(volume.header.datatype, "float32");
    assert.equal(volume.header.time.space_length, 3);
    assert.equal(volume.header.time.step, 1.5);
    assert.equal(volume.data.length, 72);
    for (let t = 0; t < 3; t++) {
      volume.current_time = t;
      for (let n = 0; n < 24; n++) {
        const x = n % 4, y = Math.floor(n / 4) % 3, z = Math.floor(n / 12);
        const ramp = n % 12 === 11 ? 15 : n % 12;
        const expected = (z ? 10 + 2 * ramp : ramp - 5) + 100 * t;
        volume.setWorldCoords(11 - 2 * x, -20 + 3 * y, 30 + 4 * z);
        assert.deepEqual({ ...volume.getVoxelCoords() }, { i: z, j: y, k: x });
        assert.equal(volume.getIntensityValue(), expected, "frame " + t + " sample " + n);
      }
    }
  });

  test(name + " checks the level and identity of each MINC 2 symbol tree node", () => {
    const { decode } = load(files);
    const file = read("./formats/symbols2.mnc");
    const root = file.indexOf("TREE\x00\x01");
    assert.ok(root > 0);
    // Eight-byte key, four-byte child address. The root has two children.
    const first = root + 16 + 8;
    const child = file.readUInt32LE(first);
    assert.equal(file.toString("ascii", child, child + 6), "TREE\x00\x00");
    const wrongTree = Buffer.from(file);
    wrongTree[child + 4] = 1;
    assert.throws(() => decode(wrongTree), /HDF5 tree type/);
    file.writeUInt32LE(child, first + 12);
    assert.throws(() => decode(file), /HDF5 tree node/);
    file[child + 5]++;
    assert.throws(() => decode(file), /HDF5 tree level/);
  });

  test(name + " rejects a MINC 2 chunk index that silently drops a leaf", () => {
    const { decode } = load(files);
    const file = read("./formats/tree2.mnc");
    const root = file.indexOf("TREE\x01\x01");
    assert.equal(file.readUInt16LE(root + 6), 3);
    const broken = Buffer.from(file);
    broken.writeBigUInt64LE(0n, file.indexOf("TREE\x01\x00") + 8); // left sibling
    assert.throws(() => decode(broken), /HDF5 tree sibling/);
    // The second leaf still points to a third. Treating those seven chunks
    // as unwritten would change the last voxel from 240 to the fill value.
    file.writeUInt16LE(2, root + 6);
    assert.throws(() => decode(file), /HDF5 tree sibling/);
    file.writeUInt16LE(0, root + 6);
    assert.throws(() => decode(file), /HDF5 tree node/);
  });

  test(name + " rejects shortened MINC 2 leaves instead of returning fill values", () => {
    const { decode } = load(files);
    const file = read("./formats/tree2.mnc");
    const root = file.indexOf("TREE\x01\x01");
    assert.equal(file.readUInt16LE(root + 6), 3);
    // Each key contains a size, mask and five coordinates before its pointer.
    const leaves = [0, 1, 2].map(i => Number(file.readBigUInt64LE(root + 24 + i * 56 + 48)));
    const values = new Float32Array(decode(file).raw_data);
    assert.deepEqual([values[64], values[71]], [218, 240]);
    for (const leaf of leaves) {
      const truncated = Buffer.from(file);
      const count = file.readUInt16LE(leaf + 6);
      truncated.writeUInt16LE(count - 1, leaf + 6);
      assert.throws(() => decode(truncated), /HDF5 chunk boundary/);
    }
    // A boundary describes the next origin. Rewriting a compressed chunk
    // can change its byte count without updating the preceding leaf's copy.
    file.writeUInt32LE(77, leaves[0] + 24 + 56 * file.readUInt16LE(leaves[0] + 6));
    assert.deepEqual(new Float32Array(decode(file).raw_data), values);

    const sparse = read("./formats/sparse2.mnc");
    const leaf = sparse.indexOf("TREE\x01\x00");
    assert.equal(sparse.readUInt16LE(leaf + 6), 1);
    sparse.writeUInt16LE(0, leaf + 6);
    assert.throws(() => decode(sparse), /HDF5 chunk boundary/);
  });

  test(name + " never substitutes default calibration for duplicate MINC 2 symbols", () => {
    const { decode } = load(files);
    const file = read("./formats/limits2.mnc");
    const first = file.lastIndexOf("SNOD") + 8;
    // The last symbol table contains image, image-max and image-min.
    // Alias both table names to image without changing their datasets.
    assert.deepEqual([0, 40, 80].map(i => file.readBigUInt64LE(first + i)), [8n, 32n, 16n]);
    file.writeBigUInt64LE(8n, first + 40);
    file.writeBigUInt64LE(8n, first + 80);
    // Match the final key so the duplicate check remains independent.
    const key = file.lastIndexOf("TREE\x00\x00") + 24 + 16;
    assert.equal(file.readBigUInt64LE(key), 16n);
    file.writeBigUInt64LE(8n, key);
    assert.throws(() => decode(file), /Duplicate HDF5 link/);
  });

  test(name + " never drops both MINC 2 calibration tables from a shortened symbol list", () => {
    const { decode } = load(files);
    const file = read("./formats/limits2.mnc");
    const table = file.lastIndexOf("SNOD");
    assert.equal(file.readUInt16LE(table + 6), 3);
    assert.equal(new Float64Array(decode(file).raw_data).at(-1), 1073741828);
    // Keeping only image would apply [0, 1] and report 1 for the last voxel.
    file.writeUInt16LE(1, table + 6);
    assert.throws(() => decode(file), /HDF5 symbol boundary/);
  });

  test(name + " rejects damaged MINC 2 heap and index signatures", () => {
    const { decode } = load(files);
    for (const [fixture, signature, reason] of [
      ["limits2", "HEAP", /HEAP signature/], ["limits2", "SNOD", /SNOD signature/],
      ["chunks2", "TREE\x01", /HDF5 tree type/], ["attributes2", "FRHP", /FRHP signature/],
      ["attributes2", "BTHD", /BTHD signature/], ["attributes2", "BTIN", /index signature/],
      ["attributes2", "BTLF\x00\x08", /index signature/]
    ]) {
      const file = read("./formats/" + fixture + ".mnc");
      const start = file.lastIndexOf(signature);
      assert.ok(start > 0);
      file[start] = 0;
      assert.throws(() => decode(file), reason);
    }
  });

  test(name + " verifies MINC 2 subtree counts separately from internal record counts", () => {
    const { decode } = load(files);
    const file = read("./formats/deep2.mnc");
    const index = file.indexOf("BTHD");
    assert.equal(file.readUInt16LE(index + 12), 2);
    const root = Number(file.readBigUInt64LE(index + 16));
    // Each pointer holds the child address, one local count byte and
    // two bytes for the child and all its descendants.
    const first = root + 6 + 17 * file.readUInt16LE(index + 24);
    assert.ok(file.readUInt16LE(first + 9) > 255);
    file.writeUInt16LE(703, first + 9);
    assert.throws(() => decode(file), /HDF5 attribute subtree count/);
  });

  test(name + " rejects invalid HDF5 widths and unsupported numeric layouts", () => {
    const { decode } = load(files);
    const scalar = read("./formats/chunks2.mnc");
    const type = scalar.indexOf(Buffer.from("100900000400000000002000", "hex"));
    assert.ok(type > 0);
    for (const [offset, value, reason] of [
      [13, 3, /offset size/], [14, 0, /length size/],
      [type + 8, 1, /integer precision/], [type + 10, 31, /integer precision/]
    ]) {
      const file = Buffer.from(scalar);
      file[offset] = value;
      assert.throws(() => decode(file), reason);
    }
    const floating = read("./formats/double2.mnc");
    const start = floating.indexOf(Buffer.from("11203f0008000000", "hex"));
    assert.ok(start > 0);
    floating[start + 2] = 62;
    assert.throws(() => decode(floating), /floating-point type/);
  });

  test(name + " never publishes a MINC 2 image after a calibration datatype error", () => {
    const { context } = load(files);
    const file = read("./formats/attributes2.mnc");
    const maximum = Number(file.readBigUInt64LE(file.indexOf("image-max") + 9));
    const type = file.indexOf(Buffer.from("11203f0008000000", "hex"), maximum);
    assert.ok(type > maximum);
    const browser = context.BrainBrowser;
    context.bytes = file;
    browser.loader.loadFromFile = (_, callback) => callback(runInContext("Uint8Array.from(bytes).buffer", context));
    const volumes = [];
    const open = () => browser.VolumeViewer.volume_loaders.minc({ raw_data_file: file }, v => volumes.push(v));
    for (const [tag, reason] of [
      [0x01, /datatype version/], [0x16, /datatype class/], [0x13, /numeric MINC dataset/]
    ]) {
      file[type] = tag;
      assert.throws(open, reason);
    }
    assert.equal(volumes.length, 0);
    file[type] = 0x11;
    open();
    assert.equal(volumes.length, 1);
    assert.equal(volumes[0].data[23], 2 ** 30 + 4);
  });

  test(name + " distinguishes scalar MINC 2 calibration from null or missing dataspaces", () => {
    const { decode } = load(files);
    const file = read("./formats/tree2.mnc");
    const minimum = Number(file.readBigUInt64LE(file.indexOf("image-min") + 9));
    const space = minimum + 8;
    assert.deepEqual([...file.subarray(space, space + 8)], [1, 4, 0, 0, 2, 0, 0, 0]);
    const missing = Buffer.from(file);
    missing[space] = 0; // Replace the dataspace message with a no-op.
    assert.throws(() => decode(missing), /dataspace/);
    file[space + 7] = 2; // A null dataspace has no values, unlike a scalar.
    assert.throws(() => decode(file), /dataspace/);
    const image = read("./formats/attributes2.mnc");
    const shape = image.indexOf(Buffer.from([2, 3, 1, 1, 2, 0, 0, 0]));
    assert.ok(shape > 0);
    image[shape + 3] = 0; // A three-dimensional image cannot be scalar.
    assert.throws(() => decode(image), /dataspace/);
  });

  test(name + " requires the MINC 2 image and all its named dimensions", () => {
    const { decode } = load(files);
    for (const [field, reason] of [
      ["image", /image dataset/], ["dimorder", /dimension order/],
      ["xspace", /dimension variable/], ["length", /dimension length/]
    ]) {
      const file = read("./formats/limits2.mnc");
      const start = file.indexOf(field);
      assert.ok(start > 0);
      file[start] = 0x5f;
      assert.throws(() => decode(file), reason);
    }
  });

  test(name + " rejects shifted or duplicate MINC 2 blocks before they overwrite samples", () => {
    const { decode } = load(files);
    const file = read("./formats/chunks2.mnc");
    const tree = file.indexOf("TREE\x01\x00");
    assert.ok(tree > 0);
    // The second block starts at [0, 0, 3], with 3 columns per block.
    const column = tree + 24 + 48 + 8 + 2 * 8;
    assert.equal(file.readBigUInt64LE(column), 3n);
    file.writeBigUInt64LE(2n, column);
    assert.throws(() => decode(file), /HDF5 chunk geometry/);
    file.writeBigUInt64LE(0n, column);
    assert.throws(() => decode(file), /HDF5 chunk order/);
  });

  test(name + " rejects incomplete or repeated MINC 2 metadata", () => {
    const { decode } = load(files);
    const file = read("./formats/attributes2.mnc");
    const order = file.indexOf("valid_range");
    assert.ok(order > 0);
    // A v3 attribute includes the datatype and dataspace byte counts.
    for (const [offset, reason] of [[-5, /datatype/], [-3, /dataspace/]]) {
      const damaged = Buffer.from(file);
      assert.equal(damaged.readUInt16LE(order + offset), 20);
      damaged.writeUInt16LE(8, order + offset);
      assert.throws(() => decode(damaged), reason);
    }
    // A third double would read into the following heap record.
    const extended = Buffer.from(file);
    const count = order + 12 + 20 + 4; // name, datatype and dataspace prefix
    assert.equal(extended.readBigUInt64LE(count), 2n);
    extended.writeBigUInt64LE(3n, count);
    assert.throws(() => decode(extended), /Incomplete HDF5 attribute/);
    const duplicate = file.indexOf("entry001");
    assert.ok(duplicate > 0);
    file.write("entry000", duplicate);
    assert.throws(() => decode(file), /Duplicate HDF5 attribute/);
  });

  test(name + " distinguishes MINC 2 hard links from circular or invalid references", () => {
    const { decode } = load(files);
    const file = read("./formats/symbols2.mnc");
    const symbol = file.indexOf("SNOD") + 8;
    assert.equal(file.readBigUInt64LE(symbol), 8n);
    const overflow = Buffer.from(file);
    overflow.writeUInt16LE(9, symbol - 2);
    assert.throws(() => decode(overflow), /HDF5 symbol count/);
    const outside = Buffer.from(file);
    outside.writeBigUInt64LE(BigInt(file.length), symbol);
    assert.throws(() => decode(outside), /HDF5 symbol name/);
    // The first group's address now references its own parent.
    file.writeUInt32LE(file.readUInt32LE(48), symbol + 8);
    assert.throws(() => decode(file), /Circular HDF5 object/);
    const modern = read("./formats/deep2.mnc");
    modern.writeBigUInt64LE(modern.readBigUInt64LE(36), modern.indexOf("minc-2.0") + 8);
    assert.throws(() => decode(modern), /Circular HDF5 object/);
  });

  test(name + " rejects out-of-file and repeated MINC 2 header continuations", () => {
    const { decode } = load(files);
    const file = read("./formats/rgb2.mnc");
    const block = file.indexOf("OCHK");
    const address = Buffer.alloc(8);
    address.writeBigUInt64LE(BigInt(block));
    const pointer = file.indexOf(address);
    assert.equal(file.readUInt32LE(pointer - 4), 0x1010);
    const outside = Buffer.from(file);
    outside.writeBigUInt64LE(BigInt(file.length), pointer + 8);
    assert.throws(() => decode(outside), /Invalid HDF5 continuation/);
    // Replace the link with a reference back to the same block's prefix.
    file.copy(file, block + 4, pointer - 4, pointer + 16);
    file.writeBigUInt64LE(8n, block + 16);
    assert.throws(() => decode(file), /Invalid HDF5 continuation/);
  });

  test(name + " checks the stored byte length of contiguous MINC 2 floating samples", () => {
    const { decode } = load(files);
    const file = read("./formats/double2.mnc");
    // v3 contiguous data layout, eight-byte data address, then length.
    const layout = file.lastIndexOf(Buffer.from("08001800000000000301", "hex"), file.indexOf("dimorder"));
    assert.ok(layout > 0);
    assert.equal(file.readBigUInt64LE(layout + 18), 192n);
    file.writeBigUInt64LE(184n, layout + 18);
    assert.throws(() => decode(file), /MINC floating data length/);
  });

  test(name + " rejects invalid children in a dense MINC 2 attribute index", () => {
    const { decode } = load(files);
    const file = read("./formats/attributes2.mnc");
    // Six-byte node prefix, one 17-byte attribute record, then two
    // child pointers with eight-byte addresses and one-byte counts.
    const first = file.indexOf("BTIN") + 6 + 17;
    const leaf = Number(file.readBigUInt64LE(first));
    assert.equal(file.toString("ascii", leaf, leaf + 4), "BTLF");
    const duplicate = Buffer.from(file);
    duplicate.writeBigUInt64LE(BigInt(leaf), first + 9);
    assert.throws(() => decode(duplicate), /attribute index node/);
    // A managed heap offset occupies five bytes. The high byte must not
    // be truncated to a valid low address by a 32-bit shift.
    const outside = Buffer.from(file);
    outside[leaf + 6 + 5] = 1;
    assert.throws(() => decode(outside), /Missing HDF5 attribute block/);
    file[first + 8]--;
    assert.throws(() => decode(file), /Incomplete HDF5 attribute index/);
  });

  test(name + " bounds the large MINC 2 dimorder attribute before decoding", () => {
    const { decode } = load(files);
    const file = read("./formats/attributes2.mnc");
    // A type 1 leaf holds the external attribute's address, byte length and ID.
    const leaf = file.indexOf(Buffer.from("BTLF\x00\x01"));
    assert.ok(leaf > 0);
    file.writeBigUInt64LE(BigInt(file.length), leaf + 6 + 8);
    assert.throws(() => decode(file), /Invalid HDF5 huge attribute/);
  });

  test(name + " assembles RGB triplets split across padded MINC 2 chunks", () => {
    const { decode } = load(files);
    assert.throws(() => decode("rgb2", 71), /HDF5 data exceeds byte limit/);
    const { header_text, raw_data } = decode("rgb2", 72);
    const header = JSON.parse(header_text);
    assert.equal(header.datatype, "rgb8");
    assert.deepEqual(header.order, ["yspace", "zspace", "xspace"]);
    const rgba = new Uint8Array(raw_data);
    assert.equal(rgba.length, 24 * 4);
    for (let i = 0; i < 24; i++) {
      const x = i % 4, y = Math.floor(i / 8), z = Math.floor(i / 4) % 2;
      const n = x + 4 * y + 12 * z;
      assert.deepEqual([...rgba.subarray(i * 4, i * 4 + 4)], [n, 100 + n, 255 - n, 255]);
    }
  });

  test(name + " rejects a compact MINC 2 RGB array shorter than its spatial grid", () => {
    const { decode } = load(files);
    const file = read("./formats/rgb2.mnc");
    // The 31-byte v3 layout message can hold a four-byte compact header
    // and nine complete RGB triplets. The image dataspace requires 24.
    const layout = file.indexOf(Buffer.from([8, 31, 0, 0, 3, 2, 5]));
    assert.ok(layout > 0);
    file.set([3, 0, 27, 0], layout + 4);
    file.fill(0, layout + 8, layout + 35);
    assert.throws(() => decode(file), /Invalid MINC RGB data length/);
  });

  test(name + " rejects malformed and unsupported MINC vectors before scalar conversion", () => {
    const { decode } = load(files);
    const file = read("./formats/rgb2.mnc");
    const order = file.indexOf("yspace,zspace,xspace,vector_dimension");
    assert.ok(order > 0);
    for (const [value, error] of [
      ["yspace,zspace,xspace\0", /dimension order/],
      ["xspace,zspace,yspace,vector_dimension", /dimension length/],
      ["vector_dimension,zspace,xspace,yspace", /RGB vector/]
    ]) {
      const changed = Buffer.from(file);
      changed.write(value, order);
      assert.throws(() => decode(changed), error);
    }
    // Change the image's eight-bit HDF5 integer type to signed.
    const type = file.indexOf(Buffer.from([16, 0, 0, 0, 1, 0, 0, 0, 0, 0, 8, 0]));
    assert.ok(type > 0);
    file[type + 1] = 8;
    assert.throws(() => decode(file), /RGB vector/);
  });

  test(name + " checks the chunked image size before allocating or inflating", () => {
    const { decode } = load(files);
    // The stored integer grid needs 24 * 4 bytes before calibration.
    assert.throws(() => decode("chunks2", 95), /HDF5 data exceeds byte limit/);
    assert.equal(decode("chunks2", 96).raw_data.byteLength, 24 * 8);
  });

  test(name + " fills missing MINC 2 blocks in storage order before calibration", () => {
    const { decode } = load(files);
    for (const floating of [true, false]) {
      const image = decode(floating ? "missing2" : "sparse2");
      assert.equal(JSON.parse(image.header_text).datatype, "float32");
      // Only the last column of the last row in each plane was written.
      // A signed fill code of -2 in [-4,12] scales to -4 in [-8,24].
      const expected = new Float32Array(24).fill(floating ? NaN : -4);
      expected[11] = floating ? 12 : 24;
      expected[23] = floating ? 4 : 8;
      // NaN payloads can differ while representing the same missing value.
      assert.deepEqual(Array.from(new Float32Array(image.raw_data)), Array.from(expected));
    }
    // 48 stored bytes plus two unallocated 16-byte calibration tables.
    assert.throws(() => decode("sparse2", 79), /HDF5 data exceeds byte limit/);
    assert.equal(decode("sparse2", 80).raw_data.byteLength, 24 * 4);
  });

  test(name + " interprets integer range attributes with MINC 1 signedness", () => {
    const { decode } = load(files);
    for (const fixture of ["byte", "ushort", "uint"]) {
      const { header_text, raw_data } = decode(fixture);
      assert.equal(JSON.parse(header_text).datatype, "float32", fixture);
      const values = new Float32Array(raw_data);
      assert.deepEqual([values[0], values[1], values[12], values[23]], [-5, -4, 10, 40]);
    }
  });

  test(name + " reads MINC without installing Array.prototype.find on the host", () => {
    const { context, decode } = load(files);
    for (const fixture of ["double1", "double2", "limits1", "limits2"]) {
      const { header_text, raw_data } = decode(fixture);
      assert.equal(JSON.parse(header_text).datatype, "float64", fixture);
      const data = new Float64Array(raw_data);
      assert.equal(data.length, 24);
      if (fixture.startsWith("double")) {
        assert.deepEqual([data[0], data[1], data[23]], [1 + 2 ** -40, 1, 2 ** 140]);
      } else {
        assert.deepEqual([data[0], data[2], data[23]], [-(2 ** 30), -(2 ** 30) + 0.5, 2 ** 30 + 4]);
      }
    }
    assert.equal(runInContext("'find' in Array.prototype", context), false);
  });
}

// Vary one part of a parsed calibration table without hand-editing NetCDF offsets.
function calibratedScan(change) {
  const { utils, decode } = load(source);
  const readNetCDF = utils.netcdfReader;
  utils.netcdfReader = (...args) => {
    const root = readNetCDF(...args);
    change(Object.fromEntries(root.children.map(link => [link.name, link])));
    return root;
  };
  return decode("signed32");
}

test("MINC rejects incomplete or misaligned integer calibration before returning samples", () => {
  for (const change of [
    links => { links.image.attributes.valid_range = [5, 5]; },
    links => { links.image.attributes.valid_range = [0, 2 ** 31]; },
    links => { links.image.attributes.valid_range = [0, Infinity]; },
    links => { links.image.array = links.image.array.subarray(0, 23); },
    links => { links["image-min"].array[1] = NaN; },
    links => { links["image-max"].array = [2]; },
    links => { links["image-max"].dims = [1]; },
    links => { links["image-max"].attributes.dimorder = "yspace"; },
    links => { delete links["image-max"].array; }
  ]) {
    assert.throws(() => calibratedScan(change), /MINC (valid range|calibration)/, change.toString());
  }
});

test("MINC gives valid_range priority and supplies each missing integer limit independently", () => {
  for (const [attrs, lo, hi] of [
    [{ valid_range: [12, -4], valid_min: [1], valid_max: [5] }, -4, 12],
    [{ valid_min: [0] }, 0, 2 ** 31 - 1],
    [{ valid_max: [0] }, -(2 ** 31), 0]
  ]) {
    const { header_text, raw_data } = calibratedScan(({ image }) => {
      Object.assign(image.attributes, attrs);
      image.array.set([lo, hi]);
    });
    const Type = JSON.parse(header_text).datatype === "float64" ? Float64Array : Float32Array;
    assert.deepEqual(Array.from(new Type(raw_data, 0, 2)), [-5, 10]);
  }
});

test("a scalar calibration applies to the whole image without overflowing the interval", () => {
  const { raw_data } = calibratedScan(links => {
    for (const [name, sign] of [["image-min", -1], ["image-max", 1]]) {
      Object.assign(links[name], { attributes: {}, dims: [], array: [sign * Number.MAX_VALUE] });
    }
    links.image.attributes.valid_range = [-2, 2];
    links.image.array[12] = 0;
  });
  const values = new Float64Array(raw_data);
  assert.deepEqual([values[0], values[12], values[23]], [-Number.MAX_VALUE, 0, Number.MAX_VALUE]);
});
