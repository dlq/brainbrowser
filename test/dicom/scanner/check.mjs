// SPDX-License-Identifier: AGPL-3.0-or-later
// Only the pinned, opt-in physical phantom inputs in series.sha256 are used.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import playwright from "playwright";
import { serveGeometry } from "../../verify-navigation.mjs";

async function compare({ size, spacing, padding, padded, probes, samples }) {
  const { createVoxelGeometry } = await import("https://geometry.test/voxel-geometry.mjs");
  const { createClassicImage } = await import("https://geometry.test/classic.mjs");
  const { createNiftiGeometry } = await import("https://geometry.test/nifti-volume.mjs");
  const loaders = BrainBrowser.VolumeViewer.volume_loaders;
  const volume = await loaders.dicom({ dicom_file: document.querySelector("#slices").files });
  const nii_source = await document.querySelector("#reference").files[0].arrayBuffer();
  const control = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("NIfTI reference timed out")), 10000);
    loaders.nifti1({ nii_source }, image => { clearTimeout(timer); resolve(image); });
  });
  const dicom = loaders.dicom.createSampler(volume, createVoxelGeometry);
  const image = createClassicImage(volume, { units: "mm" });
  const nifti = createNiftiGeometry(control);

  function check(ok, message) {
    if (!ok) throw new Error(message);
  }
  const [width, height, depth] = size;
  const count = width * height * depth;
  for (const grid of [dicom, image, nifti]) {
    check(grid.frames === 1 && size.every((n, d) => n === grid.dimensions[d]), "Shape mismatch");
  }
  check(volume.data.length === count && control.data.length === count, "Sample count mismatch");
  const hash = await crypto.subtle.digest("SHA-256", control.data);
  const hex = Array.from(new Uint8Array(hash), v => v.toString(16).padStart(2, "0")).join("");
  check(hex === samples, "Decoded NIfTI samples disagree with SimpleITK");
  let missing = 0;
  for (let i = 0; i < count; i++) {
    const value = control.data[i];
    if (value === padding) missing++;
    if (value === padding ? !Number.isNaN(volume.data[i]) : volume.data[i] !== value) {
      throw new Error("Incorrect modality sample at offset " + i);
    }
  }
  check(missing === padded, "Incorrect padding count");

  // The MRI has different presets across slices. The CT has one common
  // LINEAR window centred at 40 HU with a width of 400 HU.
  const [low, high] = padding === null ? [0, 734] : [-160, 239];
  check(volume.intensity_min === low && volume.intensity_max === high, "Window mismatch");
  const gray = Array.from({ length: 256 }, (_, i) => [i/255, i/255, i/255].join(" ")).join("\n");
  volume.color_map = BrainBrowser.createColorMap(gray, { scale: 255 });
  let last, pixels;
  let dicomMaxMM = 0, niftiMaxMM = 0;
  for (const [ijk, ras, value] of probes) {
    const [i, j, k] = ijk;
    const world = { space: "worldMM", xyz: ras };
    const measured = volume.voxelToWorld(i, j, k);
    const back = volume.worldToVoxel(...ras);
    const error = point => Math.hypot(...ras.map((mm, axis) => point[axis] - mm));
    const stored = { space: "storedVoxel", xyz: ijk };
    dicomMaxMM = Math.max(dicomMaxMM, error([measured.x, measured.y, measured.z]),
      error(dicom.locate(stored).worldMM), error(image.locate(stored).worldMM));
    niftiMaxMM = Math.max(niftiMaxMM, error(nifti.locate(stored).worldMM));
    check(back.i === i && back.j === j && back.k === k, "Classic inverse mismatch");
    for (const grid of [dicom, image, nifti]) {
      const nearest = grid.locate(world).nearestStoredVoxel;
      check(ijk.every((n, d) => nearest[d] === n), "Stored index mismatch");
    }
    check(nifti.sample(world, 0) === value, "NIfTI probe mismatch");
    for (const grid of [dicom, image]) {
      check(grid.sample(world, 0) === (value === padding ? null : value), "DICOM probe mismatch");
    }

    if (k !== last) {
      pixels = volume.getSliceImage(volume.slice("zspace", k), 1 / spacing[0]);
      check(pixels.width === width && pixels.height === height, "Axial display size mismatch");
      last = k;
    }
    // In these two stacks only the horizontal pixel order reverses.
    const offset = 4 * (width - i - 1 + width * j);
    check(pixels.data[offset + 3] === (value === padding ? 0 : 255), "Opacity mismatch");
    if (value !== padding) {
      const level = Math.max(0, Math.min(1, (value - low) / (high - low)));
      const gray = Math.min(255, Math.floor(Math.fround(level) * 256));
      check([0, 1, 2].every(c => pixels.data[offset + c] === gray), "Displayed intensity mismatch");
    }
  }
  check(dicomMaxMM < 1e-5 && niftiMaxMM < 1e-5, "Physical landmark mismatch");
  return { count, missing, landmarks: probes.length, dicomMaxMM, niftiMaxMM };
}

if (process.argv.length !== 3) throw new Error("Pass the reference folder created by reference.py");
const root = resolve(process.argv[2]);
const here = import.meta.dirname;
const expected = JSON.parse(readFileSync(resolve(root, "reference.json"), "utf8"));
const manifest = readFileSync(resolve(here, "series.sha256"), "utf8").trim().split("\n");
const files = { mr: [], ct: [] };
function verified(name, hash) {
  const file = resolve(root, name);
  assert.equal(createHash("sha256").update(readFileSync(file)).digest("hex"), hash, "Changed scanner input");
  return file;
}
for (const row of manifest) {
  const [hash, name] = row.split("  ");
  files[name.split("/")[0]].push(verified(name, hash));
}
assert.equal(expected.mr.probes.length, 179);
assert.equal(expected.ct.probes.length, 343);

const engine = process.env.BROWSER_ENGINE ?? "chromium";
assert.ok(["chromium", "firefox", "webkit"].includes(engine));
const browser = await playwright[engine].launch();
try {
  for (const build of ["source", "bundle"]) {
    // Match the loader order of the standard QUnit pages without running QUnit.
    const html = readFileSync(resolve(here, "../../nifti1-" + build + "-test.html"), "utf8");
    const scripts = Array.from(html.matchAll(/<script src="((?:brainbrowser|\.\.\/build)\/[^"]+)"/g),
      ([, src]) => resolve(here, src.startsWith("brainbrowser/") ? "../../../src" : "../..", src));
    assert.ok(scripts.length > 0);
    for (const name of ["mr", "ct"]) {
      const page = await browser.newPage();
      let errors = 0;
      page.on("pageerror", () => errors++);
      await page.route("**/*", route => route.abort());
      await page.route("https://scanner.test/", route => route.fulfill({
        contentType: "text/html",
        body: '<input id="slices" type="file" multiple><input id="reference" type="file">'
      }));
      await serveGeometry(page);
      await page.goto("https://scanner.test/");
      for (const path of scripts) await page.addScriptTag({ path });
      await page.addScriptTag({ path: createRequire(import.meta.url).resolve("daikon/release/current/daikon-min.js") });
      await page.addScriptTag({ path: resolve(here, "../../../src/plugins/dicom.js") });
      // File names are random object keys. Reverse that order on the second pass.
      await page.setInputFiles("#slices", build === "source" ? files[name] : files[name].toReversed());
      await page.setInputFiles("#reference", verified(name + ".nii", expected[name].sha256));
      const result = await page.evaluate(compare, expected[name]);
      assert.equal(errors, 0, "Unexpected browser errors");
      console.log(JSON.stringify({ engine, version: browser.version(), build, name, ...result }));
      await page.close();
    }
  }
} finally {
  await browser.close();
}
