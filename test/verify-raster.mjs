// SPDX-License-Identifier: AGPL-3.0-or-later
// Usage: node test/verify-raster.mjs trusted-reference.tgz trusted-candidate.tgz
// Read only imported ES modules from the two offline archives. Keep both
// canvases in one browser page so fonts, pixel format and antialiasing match.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import playwright from "playwright";

const files = process.argv.slice(2).map(file => resolve(file));
assert.equal(files.length, 2, "Pass two trusted local viewer tarballs");
const hashes = files.map(file => createHash("sha256").update(readFileSync(file)).digest("hex"));
assert.notEqual(...hashes);
console.log("Raster comparison", ...hashes);

async function compare() {
  const sides = await Promise.all([0, 1].map(async index => {
    const { createSampledNiftiGeometry } = await import("/" + index + "/geometry/nifti-volume.mjs");
    const { createSliceView, normalizeSliceDisplay } = await import("/" + index + "/viewer/slices.mjs");
    const host = document.body.appendChild(document.createElement("section"));
    return { host, createSampledNiftiGeometry, view: createSliceView(host, () => {}), normalizeSliceDisplay, reads: 0 };
  }));
  const aligned = [[1,0,0,0], [0,1,0,0], [0,0,1,0]];
  const anisotropic = [[-0.75,0,0,31], [0,1.25,0,-8], [0,0,3,0]];
  const permuted = [[0,0,-1.5,40], [2,0,0,5], [0,-1,0,0]];
  const shear = [[1,-0.6,0.15,0], [0,1.5,0.5,0], [0,0,2,0]];
  const ramp = i => (i * 107 % 1009 - 500) / 3;
  const sparse = i => i % 5 === 4 ? ramp(i) : [null, NaN, Infinity, -Infinity][i % 5];
  let draws = 0, tiles = 0, bytes = 0;
  function draw(matrix, dimensions, display, sample = ramp, frame = 0, xyz = dimensions.map(n => n >> 1)) {
    draws++;
    const [reference, candidate] = sides.map(side => {
      const image = side.createSampledNiftiGeometry({ dimensions, xyztUnits: 2,
        qform: { code: 0, qfac: 1 }, sform: { code: matrix ? 1 : 0, matrix }
      }, 2, i => { side.reads++; return sample(i); });
      side.view.draw(image, { space: "storedVoxel", xyz }, frame, side.normalizeSliceDisplay(display));
      return side.host.querySelectorAll("canvas");
    });
    if (!reference.length || reference.length !== candidate.length) throw Error("Tile count at draw " + draws);
    reference.forEach((tile, index) => {
      const other = candidate[index];
      const label = "Draw " + draws + " tile " + index + " " + tile.dataset.plane;
      if (tile.width !== other.width || tile.height !== other.height || tile.dataset.plane !== other.dataset.plane ||
          tile.dataset.slice !== other.dataset.slice) throw Error(label + " layout changed");
      const read = panel => panel.getContext("2d").getImageData(0, 0, panel.width, panel.height).data;
      const a = read(tile), b = read(other);
      for (let i = 0; i < a.length; i++) {
        if (a[i] !== b[i]) throw Error(label + " RGBA byte " + i + " expected " + a[i] + ", got " + b[i]);
      }
      tiles++;
      bytes += a.length;
    });
  }
  try {
    draw(aligned, [32,40,24], { cursor: false, window: [-180,180] });
    for (const matrix of [null, anisotropic, permuted, shear]) {
      const size = [13,17,9];
      draw(matrix, size, { colorMap: "hot", zoom: 0.625 }, sparse);
      draw(matrix, size, { colorMap: "viridis", zoom: 2.375, convention: "radiological" }, ramp, 1, [12,0,8]);
      draw(matrix, size, { layout: "lightbox", lightbox: { plane: "sagittal", first: 0, step: 2, count: 12 },
        colorMap: "hot", cursor: false, window: [-92,37] }, sparse, 1);
    }
    // No vertical repetition, a single sample across the viewport, and
    // a full Lightbox followed by missing and then newly available rows.
    draw(aligned, [509,521,3], { layout: "axial", cursor: false });
    draw(anisotropic, [1,1,1], { layout: "coronal", zoom: 32 }, () => 11);
    draw(aligned, [3,5,24], { layout: "lightbox", lightbox: { plane: "axial", first: 0, step: 1, count: 24 } });
    for (const sample of [() => null, ramp]) draw(aligned, [7,9,5], { layout: "axial" }, sample);
    return { draws, tiles, bytes, reads: sides.map(side => side.reads) };
  } finally {
    for (const side of sides) side.view.dispose();
  }
}

const engine = process.env.BROWSER_ENGINE ?? "chromium";
assert.ok(["chromium", "webkit", "firefox"].includes(engine));
const browser = await playwright[engine].launch();
try {
  const page = await browser.newPage();
  const origin = "https://raster.test";
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname === "/") return route.fulfill({ contentType: "text/html", body: "<!doctype html><body>" });
    const match = /^\/([01])\/((?:geometry|viewer)\/[a-z0-9-]+\.mjs)$/.exec(url.pathname);
    if (!match) return route.abort();
    const body = execFileSync("tar", ["-xOf", files[match[1]], "package/dist/" + match[2]]);
    return route.fulfill({ contentType: "text/javascript", body });
  });
  await page.goto(origin);
  console.log(engine, browser.version(), "identical canvas RGBA", await page.evaluate(compare));
} finally {
  await browser.close();
}
