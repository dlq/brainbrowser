// SPDX-License-Identifier: AGPL-3.0-or-later
// Opt-in replay of the 295-view camera regression on one trusted viewer archive.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { launchGraphicsBrowser, validateMetal } from "./graphics-browser.mjs";

assert.equal(process.argv.length, 3, "Pass one trusted local viewer tarball");
const archive = readFileSync(process.argv[2]);
const tar = (...args) => execFileSync("tar", args, { input: archive });
const manifest = JSON.parse(tar("-xOf", "-", "package/package.json"));
assert.equal(manifest.name, "@brainbrowser/viewer");
console.log(manifest.name, manifest.version, "sha256", createHash("sha256").update(archive).digest("hex"));

// Resolve the entire offline route table before opening Chromium. Browser
// requests can never select additional tar members or files on the host.
const origin = "https://camera.test/";
const assets = new Map([[origin, { contentType: "text/html", body: "<!doctype html><main></main>" }]]);
for (const member of tar("-tf", "-").toString().split(/\r?\n/)) {
  const match = /^package\/dist\/((?:viewer|geometry)\/[a-z0-9-]+\.mjs)$/.exec(member);
  if (match) assets.set(origin + match[1], { contentType: "text/javascript", body: tar("-xOf", "-", member) });
}

const fixtures = [
  { name: "identity", affineMM: [[1,0,0,0],[0,1,0,0],[0,0,1,0]] },
  { name: "oblique", affineMM: [[0.6,-1.6,0.2,13],[0.8,1.2,0,-7],[0,0,-3,23]] },
  { name: "permuted", affineMM: [[0,0,-1.25,20],[2.4,0,0,8],[0,1.5,0,-10]], cutawaySpace: "rasVoxel" }
];

async function setup({ affineMM, cutawaySpace }) {
  const { createViewer } = await import("/viewer/index.mjs");
  const { createScalarImage } = await import("/geometry/index.mjs");
  const host = document.querySelector("main");
  host.style.width = "320px";
  const viewer = createViewer(host);
  const trial = window.trial = { viewer, source: { id: "ramp", revision: "1" }, errors: [], wheel: 0 };
  viewer.on("error", e => trial.errors.push(e.stage));
  document.addEventListener("wheel", e => { trial.wheel += e.deltaY; }, { capture: true });
  await viewer.load(createScalarImage({ dimensions: [5,5,5], frames: 2, affineMM, read: i => i }));
  await viewer.setFrame(1);
  const options = { camera: { yaw: 0, pitch: 0, zoom: 1 }, cutaway: [1,-1,1] };
  if (cutawaySpace) options.cutawaySpace = cutawaySpace;
  if (!await viewer.setVolume("only", options)) throw Error("WebGL2 volume unavailable");
}

async function interact(page) {
  const panel = page.locator(".brainbrowser-volume canvas");
  await panel.focus();
  const camera = () => page.evaluate(() => trial.viewer.capture(trial.source).volume.settings.camera);
  assert.deepEqual(await camera(), { yaw: 0, pitch: 0, zoom: 1 });
  const rect = await panel.boundingBox();
  const x = Math.floor(rect.x + rect.width / 2), y = Math.floor(rect.y + rect.height / 2);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 36, y + 22, { steps: 4 });
  await page.mouse.up();
  assert.deepEqual(await camera(), { yaw: -18, pitch: 11, zoom: 1 });
  for (const key of ["ArrowLeft", "ArrowUp", "ArrowDown", "=", "-"]) await page.keyboard.press(key);
  assert.deepEqual(await camera(), { yaw: -23, pitch: 11, zoom: 1 });
  await page.mouse.wheel(0, -120);
  await page.waitForFunction(() => trial.wheel < 0);
  const wheel = await page.evaluate(() => trial.wheel);
  assert.ok(Math.abs((await camera()).zoom - Math.exp(-wheel / 1000)) < 1e-6, "Wheel zoom");
}

async function replay() {
  const { viewer, source, errors } = window.trial;
  const before = viewer.capture(source);
  const cameras = [before.volume.settings.camera,
    { yaw: 0, pitch: 0, zoom: 1 }, { yaw: 35, pitch: 25, zoom: 1 }, { yaw: 25, pitch: -56, zoom: 1.37 },
    { yaw: 61, pitch: 44, zoom: 2.11 }, { yaw: 32, pitch: -4, zoom: 0.7 }, { yaw: -23, pitch: 11, zoom: 1 }
  ];
  for (let i = 0; i < 288; i++) cameras.push({
    yaw: (i * 137.5 + 0.2) % 360 - 180, pitch: (i * 17.75) % 174 - 87, zoom: 0.75 + (i * 3 % 23) / 16
  });
  const renderers = new Set();
  const context = () => document.querySelector(".brainbrowser-volume canvas").getContext("webgl2");
  async function read(camera) {
    if (!await viewer.setVolume("only", { camera })) throw Error("Volume draw failed");
    const gl = context();
    if (gl.drawingBufferWidth !== 320 || gl.drawingBufferHeight !== 160) throw Error("Unexpected camera raster");
    const info = gl.getExtension("WEBGL_debug_renderer_info");
    renderers.add(gl.getParameter(info?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER));
    const pixels = new Uint8Array(320 * 160 * 4), hits = new Uint8Array(pixels.length);
    gl.readPixels(0, 0, 320, 160, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    // Exercise the same pick shader as the one-pixel scissor in volume3d.
    // Its little-endian IDs are 1..125 for this ramp, or 0 for background.
    const picking = gl.getUniformLocation(gl.getParameter(gl.CURRENT_PROGRAM), "picking");
    if (!picking) throw Error("Missing pick uniform");
    gl.uniform1i(picking, 1);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.readPixels(0, 0, 320, 160, gl.RGBA, gl.UNSIGNED_BYTE, hits);
    gl.uniform1i(picking, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (gl.isContextLost() || gl.getError() !== gl.NO_ERROR) throw Error("WebGL2 replay failed");
    const ids = new DataView(hits.buffer);
    let foreground = 0, lit = false;
    for (let i = 0; i < hits.length; i += 4) {
      const id = ids.getUint32(i, true);
      if (id > 125) throw Error("Invalid pick ID " + id);
      if (id) foreground++;
      if (id && pixels[i]) lit = true;
    }
    if (!lit) throw Error("Empty view at " + JSON.stringify(camera));
    return { pixels, ids, foreground };
  }
  const original = context(), frames = [];
  for (const camera of cameras) frames.push(await read(camera));
  await viewer.reset();
  await viewer.restore(source, JSON.parse(JSON.stringify(before)));
  if (context() === original) throw Error("Expected fresh WebGL2 context");
  const after = viewer.capture(source);
  let picks = 0, mismatches = 0, foreground = 0, maxChange = 0, firstFailure;
  for (const [index, camera] of cameras.entries()) {
    const a = frames[index], b = await read(camera);
    foreground += b.foreground;
    for (let i = 0; i < a.pixels.length; i += 4) {
      const id = a.ids.getUint32(i, true), replayed = b.ids.getUint32(i, true);
      picks++;
      if (id !== replayed) mismatches++;
      let diff = 0;
      for (let j = i; j < i + 4; j++) diff = Math.max(diff, Math.abs(a.pixels[j] - b.pixels[j]));
      maxChange = Math.max(diff, maxChange);
      if (!firstFailure && (id !== replayed || diff > 1)) {
        firstFailure = { index, camera, x: i / 4 % 320, y: Math.floor(i / 4 / 320), id, replayed, diff };
      }
    }
  }
  return { before, after, errors, renderers: [...renderers], views: cameras.length,
    picks, mismatches, foreground, maxChange, firstFailure };
}

const browser = await launchGraphicsBrowser("chromium");
try {
  const session = await browser.newBrowserCDPSession();
  const { gpu } = await session.send("SystemInfo.getInfo");
  await session.detach();
  console.log("Chromium", browser.version(), process.platform, process.arch, gpu.devices);
  let total = 0;
  for (const fixture of fixtures) {
    const page = await browser.newPage({ deviceScaleFactor: 1, viewport: { width: 720, height: 540 } });
    const pageErrors = [];
    page.on("pageerror", error => pageErrors.push(error.message));
    await page.route("**/*", route => {
      const file = assets.get(route.request().url());
      return file ? route.fulfill(file) : route.abort();
    });
    await page.goto(origin);
    await page.evaluate(setup, fixture);
    await interact(page);
    const { before, after, errors, renderers, ...counts } = await page.evaluate(replay);
    await page.evaluate(() => trial.viewer.dispose());
    await page.close();
    console.log(fixture.name, renderers, counts);
    assert.deepEqual([...errors, ...pageErrors], []);
    assert.deepEqual(after, before);
    assert.equal(renderers.length, 1);
    validateMetal(renderers[0]);
    assert.equal(counts.views, 295);
    assert.equal(counts.picks, 295 * 320 * 160);
    assert.equal(counts.mismatches, 0);
    assert.ok(counts.maxChange <= 1, "RGBA channel changed by " + counts.maxChange);
    total += counts.picks;
  }
  assert.equal(total, 45_312_000);
  console.log(total, "identical pick IDs");
} finally {
  await browser.close();
}
