// SPDX-License-Identifier: AGPL-3.0-or-later
// Refresh the small stills from a local Pages build. No site or user files are opened.
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { chromium } from "playwright";
import { thumbnails } from "../scripts/gallery.mjs";

const pages = resolve(import.meta.dirname, "../build/pages");
const output = resolve(import.meta.dirname, "../scripts/docs/gallery");
const base = "https://example.github.io/brainbrowser/";
const scenes = {
  viewer: ["examples/index", ".brainbrowser-slices"],
  playback: ["examples/playback", ".brainbrowser-planes:has(> .anatomy)"],
  cutaway: ["cutaway", ".brainbrowser-volume canvas"],
  surface: ["surface-link", "#viewer"],
  findings: ["examples/findings", "canvas[data-plane=sagittal]"],
  qc: ["examples/review", "#panels"],
  lightbox: ["viewer", "#viewer"],
  coordinates: ["nifti-affine", ".scan"],
  displacement: ["deformation", "#viewer"],
  pair: ["embedding", "#viewer"]
};

const requested = process.argv.slice(2);
for (const id of requested) {
  if (!thumbnails.includes(id + ".jpg")) throw Error("Unknown example " + id);
}
mkdirSync(output, { recursive: true });
const browser = await chromium.launch({ args: ["--enable-unsafe-swiftshader"] });
try {
  const page = await browser.newPage({ viewport: { width: 780, height: 960 }, deviceScaleFactor: 0.6 });
  await page.route("**/*", route => {
    const url = route.request().url();
    if (!url.startsWith(base)) return route.abort();
    return route.fulfill({ path: resolve(pages, url.slice(base.length)) });
  });
  for (const file of thumbnails) {
    const id = file.split(".")[0];
    if (requested.length && !requested.includes(id)) continue;
    const [name, selector] = scenes[id];
    await page.goto(base + name + ".html");
    if (!name.includes("/")) await page.locator('[data-ready="true"]').waitFor();
    if (id === "playback") await page.locator("#frame:enabled").press("End");
    if (id === "findings") await page.locator("#save:enabled").click();
    if (id === "qc") await page.locator("#boundaries:enabled").check();
    await page.locator(selector).screenshot({ path: resolve(output, file), type: "jpeg", quality: 86 });
  }
} finally {
  await browser.close();
}
