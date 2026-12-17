// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { decodeNifti, measureVoxel, openNiftiSeries, parseNiftiHeader } from "../build/geometry/index.mjs";
import references from "./nifti-reference/nibabel.json" with { type: "json" };

// Read the checkout directly, including source archives without Git. A sparse
// checkout can still use a local HEAD blob. Never fetch a missing image.
function example(name, expected) {
  const path = "examples/models/" + name + ".nii";
  let bytes;
  try {
    bytes = readFileSync(new URL("../" + path, import.meta.url));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    bytes = execFileSync("git", ["cat-file", "blob", "HEAD:" + path], {
      cwd: new URL("../", import.meta.url), maxBuffer: 48 * 1024 ** 2,
      env: { ...process.env, GIT_NO_LAZY_FETCH: "1" }
    });
  }
  assert.equal(createHash("sha256").update(bytes).digest("hex"), expected, name + " example changed");
  return bytes;
}

function near(actual, expected) {
  assert.equal(actual?.length, expected.length);
  expected.forEach((value, index) => {
    assert.ok(Math.abs(actual[index] - value) <= 1e-8, "expected " + value + ", got " + actual[index]);
  });
}

for (const [name, ref] of Object.entries(references)) {
  test("NiBabel " + name + " coded transforms, units and scalar landmarks", async t => {
    const bytes = example(name, ref.sha256);
    const header = parseNiftiHeader(bytes, bytes.length);
    assert.equal(header.datatype, ref.datatype);
    assert.equal(header.nifti.xyztUnits, 2 | 8, "millimetres and seconds");
    const temporalUnits = { 8: "sec", 16: "msec", 24: "usec" };
    assert.equal(temporalUnits[header.nifti.xyztUnits & 56], ref.units[1]);
    const series = await openNiftiSeries({
      size: bytes.length,
      async read(start, length) { return bytes.subarray(start, start + length); }
    }, { maxBytes: 1024 ** 2, chunkBytes: 65536, signal: t.signal });
    t.after(() => series.dispose());
    assert.deepEqual(series.timing, ref.timing);

    for (const form of ["sform", "qform"]) {
      // NiBabel selects sform for these images. Exercise qform independently
      // so an implementation silently using the other matrix cannot pass.
      const image = form === "sform" ? decodeNifti(bytes) : decodeNifti(bytes, "qform");
      assert.deepEqual(image.dimensions, ref.dimensions);
      assert.equal(image.frames, ref.frames);
      assert.deepEqual(image.timing, ref.timing);
      assert.equal(image.transform.selected, form);
      assert.equal(image.transform[form].code, ref[form].code);
      assert.equal(image.transform.units, ref.units[0]);
      near(image.transform.affineMM.flat(), ref[form].matrix.flat());
      for (const point of ref.landmarks) {
        const stored = { space: "storedVoxel", xyz: point.stored };
        const ras = { space: "rasVoxel", xyz: point.ras };
        const world = { space: "worldMM", xyz: point[form + "MM"] };
        const location = image.locate(stored);
        near(location.worldMM, world.xyz);
        assert.deepEqual(location.rasVoxel, ras.xyz);
        near(image.locate(world).storedVoxel, stored.xyz);
        assert.deepEqual(image.locate(ras).nearestStoredVoxel, stored.xyz);
        const report = measureVoxel(image, world, ref.sampleFrames);
        assert.deepEqual(report.storedVoxel, stored.xyz);
        assert.deepEqual(report.samples.map(sample => sample.value), point.values);
        for (const [i, frame] of ref.sampleFrames.entries()) {
          assert.equal(image.sample(stored, frame), point.values[i]);
          assert.equal(image.sample(ras, frame), point.values[i]);
          if (form === "sform") {
            await series.loadSlice(frame, stored.xyz[2]);
            assert.equal(series.sample(world, frame), point.values[i]);
          }
        }
      }
    }
  });
}
