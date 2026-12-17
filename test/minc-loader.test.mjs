// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createContext, runInContext } from "node:vm";

const read = path => readFileSync(new URL(path, import.meta.url));
const source = ["lib/utils", "volume-loaders/nifti1", "volume-loaders/netcdf", "volume-loaders/hdf5"]
  .map(path => "../src/brainbrowser/volume-viewer/" + path + ".js");
const bundle = ["../build/brainbrowser-2.5.6/brainbrowser.volume-viewer.min.js"];

function load(files) {
  const context = createContext({
    document: { createElement: () => ({ getContext: () => null }) },
    BrainBrowser: { VolumeViewer: { volume_loaders: {} } }, TextDecoder, TextEncoder
  });
  runInContext("this.window = this; delete Array.prototype.find", context);
  for (const file of files) runInContext(read(file).toString(), context, { filename: file });
  const utils = context.BrainBrowser.VolumeViewer.utils;
  function decode(name) {
    context.bytes = read("./formats/" + name + ".mnc");
    return utils.hdf5Loader(runInContext("Uint8Array.from(bytes).buffer", context));
  }
  return { context, utils, decode };
}

for (const [name, files] of Object.entries({ source, bundle })) {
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

test("MINC rejects incomplete or misaligned integer calibration before returning samples", () => {
  const { utils, decode } = load(source);
  const readNetCDF = utils.netcdfReader;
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
    utils.netcdfReader = (...args) => {
      const root = readNetCDF(...args);
      change(Object.fromEntries(root.children.map(link => [link.name, link])));
      return root;
    };
    assert.throws(() => decode("signed32"), /MINC (valid range|calibration)/, change.toString());
  }
});

test("MINC gives valid_range priority and supplies each missing integer limit independently", () => {
  const { utils, decode } = load(source);
  const readNetCDF = utils.netcdfReader;
  for (const [attrs, lo, hi] of [
    [{ valid_range: [12, -4], valid_min: [1], valid_max: [5] }, -4, 12],
    [{ valid_min: [0] }, 0, 2 ** 31 - 1],
    [{ valid_max: [0] }, -(2 ** 31), 0]
  ]) {
    utils.netcdfReader = (...args) => {
      const root = readNetCDF(...args);
      const image = Array.from(root.children).find(link => link.name === "image");
      Object.assign(image.attributes, attrs);
      image.array.set([lo, hi]);
      return root;
    };
    const { header_text, raw_data } = decode("signed32");
    const Type = JSON.parse(header_text).datatype === "float64" ? Float64Array : Float32Array;
    assert.deepEqual(Array.from(new Type(raw_data, 0, 2)), [-5, 10]);
  }
});

test("a scalar calibration applies to the whole image without overflowing the interval", () => {
  const { utils, decode } = load(source);
  const readNetCDF = utils.netcdfReader;
  utils.netcdfReader = (...args) => {
    const root = readNetCDF(...args);
    const links = Object.fromEntries(root.children.map(link => [link.name, link]));
    for (const [name, sign] of [["image-min", -1], ["image-max", 1]]) {
      Object.assign(links[name], { attributes: {}, dims: [], array: [sign * Number.MAX_VALUE] });
    }
    links.image.attributes.valid_range = [-2, 2];
    links.image.array[12] = 0;
    return root;
  };
  const values = new Float64Array(decode("signed32").raw_data);
  assert.deepEqual([values[0], values[12], values[23]], [-Number.MAX_VALUE, 0, Number.MAX_VALUE]);
});
