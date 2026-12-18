// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { launchGraphicsBrowser } from "../graphics-browser.mjs";
import { serveReview } from "../review-server.mjs";
import { checkMgzOverlay } from "./check-mgz-overlay.mjs";

const [directory, ...engines] = process.argv.slice(2);
if (!directory) throw new Error("Pass the reference directory produced by cortex.py");
if (!engines.length) engines.push("chromium");
assert.ok(engines.every(name => ["chromium", "webkit", "firefox"].includes(name)));
const ref = JSON.parse(readFileSync(join(directory, "cortex.json")));
function verified(name) {
  const bytes = readFileSync(join(directory, name));
  assert.equal(createHash("sha256").update(bytes).digest("hex"), ref.sources[name]);
  return bytes;
}
const buffer = verified("brain.mgz"), ribbon = verified("ribbon.mgz");
assert.equal(ref.viewer.length, 10);
assert.equal(new Set(ref.viewer.map(p => p.value)).size, 10);
assert.ok(ref.viewer.every(p => p.value > 0));

// At 1×, each 256² native plane occupies 448² pixels inside a 32 px margin.
function pixel(canvas, x, y) {
  return canvas.evaluate((c, [x, y]) => {
    const centre = n => Math.floor(32 + (n + 0.5) * 448 / 256);
    return [...c.getContext("2d").getImageData(centre(x), centre(y), 1, 1).data];
  }, [x, y]);
}

async function checkLabelControls(page) {
  assert.deepEqual(ref.overlay.map(p => p.label), [0, 2, 3, 41, 42]);
  await page.click("#mask-toggle");
  await page.setInputFiles("#mask-local", { name: "ribbon.mgz", mimeType: "application/octet-stream", buffer: ribbon });
  assert.ok(await page.isHidden("#mask-value"));
  await page.click("#mask-apply");
  await page.waitForFunction(() => document.getElementById("mask-status").textContent !== "Checking labels…",
    undefined, { timeout: 90000 });
  assert.match(await page.textContent("#mask-status"), /^Local labels/);
  await page.selectOption("#mask-opacity", "1");
  const axial = page.locator('#mount canvas[data-plane="axial"]');
  for (const { ijk, value, rasVoxel, label } of ref.overlay) {
    const [r, a] = rasVoxel;
    await page.fill("#point", ijk.join(", "));
    await page.press("#point", "Enter");
    const expected = label ? [255, 90, 50, 255] : [value, value, value, 255];
    for (const [convention, column] of [["neurological", r], ["radiological", 255 - r]]) {
      await page.selectOption("#convention", convention);
      assert.equal(await page.textContent("#scalar"), "Value " + value);
      assert.equal(await page.textContent("#mask-value"), "Label " + label);
      assert.deepEqual(await pixel(axial, column, 255 - a), expected, convention + " label " + label);
    }
    await page.selectOption("#space", "rasVoxel");
    assert.equal(await page.inputValue("#point"), rasVoxel.join(", "));
    await page.selectOption("#space", "storedVoxel");
    assert.equal(await page.inputValue("#point"), ijk.join(", "));
  }
  await page.click("#mask-remove");
  assert.ok(await page.isHidden("#mask-value"));
  const { value, rasVoxel: [r, a] } = ref.overlay.at(-1);
  assert.deepEqual(await pixel(axial, 255 - r, 255 - a), [value, value, value, 255]);
}

async function verify(engine, url) {
  const browser = await launchGraphicsBrowser(engine);
  try {
    const page = await browser.newPage({ serviceWorkers: "block", viewport: { width: 1280, height: 900 } });
    const errors = [];
    page.on("pageerror", e => errors.push(e.message));
    await page.context().route("**/*", route => {
      const request = route.request();
      if (request.method() === "GET" && request.url().startsWith(url)) return route.continue();
      errors.push("Unexpected request");
      return route.abort();
    });
    await page.goto(url + "viewer/");
    await page.waitForFunction(() => !document.getElementById("volume").disabled);
    await page.setInputFiles("#local", { name: "brain.mgz", mimeType: "application/octet-stream", buffer });
    await page.waitForFunction(() => document.getElementById("frame-number").textContent === "1 / 1" &&
      !document.getElementById("volume").disabled);
    assert.equal(await page.textContent("#dataset"), "Local MGH");
    const mode = await page.inputValue("#volume");
    if (process.env.BB_REQUIRE_WEBGL2 === "1" || process.env.BB_REQUIRE_METAL === "1") {
      assert.equal(mode, "alongside", "Required GPU missing for the MGZ reference");
    }
    if (mode === "alongside") {
      assert.ok(await page.locator("#mount .brainbrowser-volume canvas").isVisible());
      await page.selectOption("#volume", "off");
    } else {
      assert.equal(mode, "off");
      assert.match(await page.textContent("#hint"), /3D is unavailable/);
    }
    await page.fill("#low", "0");
    await page.fill("#high", "255");
    await page.uncheck("#crosshair");
    for (const { ijk, ras, rasVoxel: [r, a, s], value } of ref.viewer) {
      await page.fill("#point", ijk.join(", "));
      await page.press("#point", "Enter");
      assert.equal(await page.textContent("#scalar"), "Value " + value);
      assert.equal(await page.textContent("#world"), "RAS " + ras.map(x => x.toFixed(1)).join(", ") + " mm");
      const planes = [["axial", r, 255 - a, s], ["coronal", r, 255 - s, a], ["sagittal", 255 - a, 255 - s, r]];
      for (const [plane, x, y, slice] of planes) {
        const canvas = page.locator(`#mount canvas[data-plane="${plane}"]`);
        assert.ok(await canvas.isVisible());
        assert.equal(await canvas.getAttribute("data-slice"), String(slice));
        assert.deepEqual(await pixel(canvas, x, y), [value, value, value, 255], plane + " at " + ijk.join(", "));
      }
    }
    assert.deepEqual(errors, []);
    console.log(engine, browser.version(), "verified local MGZ, 10 NiBabel values and RAS positions, 30 slice pixels, 3D", mode);
    await checkLabelControls(page);
    assert.deepEqual(errors, []);
    console.log(engine, "verified local ribbon import, 5 label readouts, mirrored axial pixels and removal");
    await page.goto(url + "test-host/");
    const tinted = await checkMgzOverlay(page, buffer, ribbon, ref, mode !== "off");
    if (mode !== "off") {
      assert.equal(tinted.tintedRays, 512);
      console.log(engine, "verified MGZ volume and cutaway", JSON.stringify(tinted));
    }
    assert.deepEqual(errors, []);
    console.log(engine, "verified 5 NiBabel ribbon labels, translated and restored overlays, 24 slice pixels");
  } finally {
    await browser.close();
  }
}

const { server, url } = await serveReview();
try {
  for (const engine of engines) await verify(engine, url);
} finally {
  server.closeAllConnections();
  server.close();
}
