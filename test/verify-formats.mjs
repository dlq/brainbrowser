// SPDX-License-Identifier: AGPL-3.0-or-later
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

// Generated independently by formats/generate-minc.py with NiBabel and NumPy checks.
async function verifyMinc({ name, bytes }) {
  const { createClassicImage } = await import("https://geometry.test/geometry/classic.mjs");
  const { utils, volume_loaders } = BrainBrowser.VolumeViewer;
  const raw = Uint8Array.from(bytes);
  const frames = name === "tree2" ? 3 : name === "records" ? 2 : 1;
  const calibrated = /^(limits|pyramid|chunks|attributes|symbols|deep)/.test(name);
  for (let pass = 0; pass < 3; pass++) {
    let volume;
    if (pass < 2) {
      const parsed = utils.hdf5Loader(raw.buffer);
      volume_loaders.minc({ header_source: parsed.header_text, raw_data_source: parsed.raw_data },
        result => { volume = result; });
    } else {
      const input = document.createElement("input");
      input.type = "file";
      const selection = new DataTransfer();
      selection.items.add(new File([raw], name + ".mnc"));
      input.files = selection.files;
      volume = await new Promise((resolve, reject) =>
        volume_loaders.minc({ raw_data_file: input, onError: reject }, resolve));
    }
    if (raw.some((value, index) => value !== bytes[index])) throw Error(name + " mutated the source");
    if (volume.data.length !== frames * 24) throw Error(name + " incorrect sample count");
    if (name === "rgb2") {
      // The RGB channels are already display values. No scalar map is installed.
      for (let n = 0; n < 24; n++) {
        const x = n % 4, y = Math.floor(n / 4) % 3, z = Math.floor(n / 12);
        volume.setWorldCoords(11 - 2 * x, -20 + 3 * y, 30 + 4 * z);
        const { i, j, k } = volume.getVoxelCoords();
        if (i !== y || j !== z || k !== x) throw Error("MINC RGB cursor " + n);
        // Pixel centres account for anisotropic spacing and reflected X.
        const col = 2 * (3 - x) + 1, row = 4 * (1 - z) + 2;
        const expected = [n, 100 + n, 255 - n, 255];
        for (const [axis, u, v] of [["xspace", 3 * y + 1, row], ["yspace", col, row], ["zspace", col, 3 * (2 - y) + 1]]) {
          const { data, width } = volume.getSliceImage(volume.slice(axis));
          const start = 4 * (v * width + u);
          if (expected.some((c, index) => data[start + index] !== c)) throw Error("MINC RGB " + axis + " at " + n);
        }
      }
      continue;
    }
    const Type = calibrated || name.startsWith("double") ? Float64Array : Float32Array;
    if (!(volume.data instanceof Type)) throw Error(name + " expected " + Type.name);
    if (frames > 1 && (volume.header.time.space_length !== frames || volume.header.time.step !== 1.5)) {
      throw Error(name + " incorrect time dimension");
    }
    const image = createClassicImage(volume, { units: "mm" });
    for (let t = 0; t < frames; t++) {
      volume.current_time = t;
      for (let z = 0; z < 2; z++) {
        for (let pos = 0; pos < 12; pos++) {
          const x = pos % 4, y = Math.floor(pos / 4);
          const ramp = pos === 11 ? 15 : pos;
          let expected = (z ? 10 + 2 * ramp : ramp - 5) + 100 * t;
          if (name === "missing2") {
            expected = pos === 11 ? (z ? 4 : 12) : NaN;
          } else if (name === "sparse2") {
            expected = pos === 11 ? (z ? 8 : 24) : -4;
          } else if (calibrated) {
            expected = (z ? 1 : -1) * 2 ** 30 + Math.max(0, Math.min(8, ramp - 1)) / 2;
          } else if (name.startsWith("double")) {
            if (!z && pos === 0) expected = 1 + 2 ** -40;
            if (!z && pos === 1) expected = 1;
            if (z && pos === 11) expected = 2 ** 140;
          }
          volume.setWorldCoords(11 - 2 * x, -20 + 3 * y, 30 + 4 * z);
          const { i, j, k } = volume.getVoxelCoords();
          const sample = volume.getIntensityValue();
          const world = { space: "worldMM", xyz: [11 - 2 * x, -20 + 3 * y, 30 + 4 * z] };
          if (image.locate(world).nearestStoredVoxel.join() !== [z, y, x].join() ||
              !Object.is(image.sample(world, t), expected)) throw Error(name + " typed MINC grid or sample");
          if (i !== z || j !== y || k !== x || !Object.is(sample, expected)) {
            throw Error(name + " at " + [x, y, z, t] + " expected " + expected + ", got " + sample);
          }
        }
      }
    }
  }
}

export async function verifyFormats(page) {
  if (page.url().endsWith("nifti1-source-test.html")) {
    for (const reader of ["netcdf", "hdf5"]) {
      const src = new URL("../src/brainbrowser/volume-viewer/volume-loaders/" + reader + ".js", import.meta.url);
      await page.addScriptTag({ path: fileURLToPath(src) });
    }
  }
  for (const name of ["signed32", "unsigned32", "float32", "global1", "records", "sparse2", "missing2",
                      "double1", "double2", "limits1", "limits2", "pyramid2", "chunks2", "dense2", "attributes2",
                      "symbols2", "deep2", "tree2", "byte", "ushort", "uint", "rgb2"]) {
    const file = await readFile(new URL("./formats/" + name + ".mnc", import.meta.url));
    await page.evaluate(verifyMinc, { name, bytes: Array.from(file) });
  }
  console.log("MINC 1 and 2: 576 scalar samples, 24 RGB voxels and 72 RGB pixels per read (two direct, one file input)");
}
