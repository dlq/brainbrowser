// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { installViewer } from "./embedding/install.mjs";
import { browserTree } from "./verify-accessibility.mjs";
import niftiFixture from "./nifti1-fixture.js";

const base = "https://embed.test/portal/tools/scan/";
const policy = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; " +
  "worker-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'";

export function embeddingAssets(dist, origin) {
  const responses = new Map();
  const add = (path, contentType, body) => responses.set(origin + path, {
    contentType, body, headers: { "Content-Security-Policy": policy, "X-Content-Type-Options": "nosniff" }
  });
  // Firefox probes the origin root for a default icon, even under a nested mount.
  add("icon.svg", "image/svg+xml", '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>');
  add("", "text/html", `<!doctype html><html lang="en"><meta charset="utf-8">
    <title>Two scan viewers</title>
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <link rel="icon" href="./icon.svg"><link rel="stylesheet" href="./host.css"><script type="module" src="./host.mjs"></script>
    <input id="before" aria-label="Before">
    <section id="a" aria-label="First"><output aria-live="off"></output></section>
    <input id="note" aria-label="Note" value="abc">
    <section id="b" aria-label="Second"><output aria-live="off"></output></section>
    <input id="after" aria-label="After">`);
  add("host.css", "text/css", "section { max-width: 280px } canvas:focus { outline: 2px solid navy }");
  add("host.mjs", "text/javascript", readFileSync(new URL("./embedding/host.mjs", import.meta.url)));
  add("ramp.nii", "application/octet-stream", Buffer.from(niftiFixture([5, 5, 3], [1, 1, 1], 4,
    [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0]], (i, j, k, t) => i + 10 * j + 100 * k + 1000 * t)));
  for (const dir of ["viewer", "geometry"]) {
    for (const name of readdirSync(join(dist, dir))) {
      if (name.endsWith(".mjs")) add("vendor/" + dir + "/" + name, "text/javascript", readFileSync(join(dist, dir, name)));
    }
  }
  return responses;
}

async function accessibility(page, seeking = false) {
  const message = seeking ? "Stored voxel 3, 2, 1. Frame 1. Value 1123." : "Stored voxel 3, 2, 1. Frame 0. Value 123.";
  const names = ["axial slice 1. Left L, right R, top A, bottom P.", "axial slice 1. Left R, right L, top A, bottom P."];
  for (const [index, name] of ["First", "Second"].entries()) {
    const region = page.getByRole("region", { name });
    const mount = region.getByRole("group", { name: "Volume slices" });
    assert.equal(await mount.getByRole("application", { name: names[index], exact: true }).count(), 1);
    assert.equal(await mount.getByRole("status").textContent(), index || seeking ? "" : message);
    const slider = region.getByRole("slider", { name: index ? "Radiological frame" : "Neurological frame" });
    assert.equal(await slider.inputValue(), !index && seeking ? "2" : "1");
  }
  const tree = await browserTree(page);
  if (!tree) return;
  const { role, property, text, slider } = tree;
  assert.deepEqual(role("region").map(n => n.name.value), ["First", "Second"]);
  const panels = role("application");
  assert.deepEqual(panels.map(n => n.name.value), names);
  assert.deepEqual(panels.map(n => !!property(n, "focused")), [!seeking, false]);
  assert.ok(panels[0].description.value.startsWith(message));
  assert.match(property(panels[0], "keyshortcuts"), /ArrowRight/);
  const frame = slider("Neurological frame", seeking ? 2 : 1, 4, seeking);
  assert.match(frame.description.value, /Arrow keys change frames/);
  slider("Radiological frame", 1, 4, false);
  // Plain host outputs would also announce every playback frame.
  const live = role("status").filter(n => property(n, "live"));
  assert.deepEqual(live.map(n => [property(n, "live"), property(n, "atomic")]),
    [["polite", true], ["polite", true]]);
  assert.deepEqual(live.map(text), [seeking ? "" : message, ""]);
}

async function controls(page, touch) {
  const a = page.locator("#a canvas"), b = page.locator("#b canvas");
  const values = () => page.locator("output").allTextContents();
  const pixel = canvas => canvas.evaluate(c => [...c.getContext("2d").getImageData(64, 64, 1, 1).data]);
  assert.deepEqual(await values(), ["122", "122"]);
  assert.deepEqual(await pixel(a), [140, 140, 140, 255]);
  assert.deepEqual(await pixel(b), [255, 177, 0, 255]);
  assert.deepEqual(await page.evaluate(() => [devicePixelRatio, matchMedia("(prefers-reduced-motion: reduce)").matches,
    document.documentElement.scrollWidth <= innerWidth, document.getAnimations().length]),
    [touch ? 2 : 1, touch, true, 0]);

  await page.locator("#before").focus();
  async function tab(selector, key = "Tab") {
    await page.keyboard.press(key);
    assert.equal(await page.evaluate(s => document.activeElement.matches(s), selector), true, selector);
  }
  await tab("#a canvas");
  await page.keyboard.press("ArrowRight");
  assert.deepEqual(await values(), ["123", "122"]);
  await accessibility(page);
  await tab("#a input[type=range]");
  await page.evaluate(() => {
    const { source } = embedding.a, read = source.read;
    source.read = async () => { source.read = read; throw Error("Interrupted range read"); };
  });
  await page.keyboard.press("End");
  await page.waitForFunction(() => embedding.errors.length);
  assert.deepEqual(await page.evaluate(() => embedding.errors.splice(0)), ["seek"]);
  assert.deepEqual(await values(), ["123", "122"]);
  assert.equal(await page.inputValue("#a input"), "1");
  assert.equal(await page.getAttribute("#a input", "aria-valuetext"), "Frame 1 of 4");
  await page.keyboard.press("ArrowRight");
  assert.deepEqual(await values(), ["1123", "122"]);
  await accessibility(page, true);
  await page.keyboard.press("Home");
  assert.deepEqual(await values(), ["123", "122"]);
  await tab("#note");
  const note = page.locator("#note");
  await note.evaluate(input => input.setSelectionRange(2, 2));
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.type("r");
  assert.equal(await note.inputValue(), "arbc");
  await tab("#b canvas");
  await page.keyboard.press("ArrowRight");
  assert.deepEqual(await values(), ["123", "121"]);
  await tab("#b input[type=range]");
  await tab("#after");
  await tab("#b input[type=range]", "Shift+Tab");
  await tab("#b canvas", "Shift+Tab");
  if (touch) {
    for (const canvas of [a, b]) await canvas.tap({ position: { x: 36, y: 36 } });
    assert.deepEqual(await values(), ["140", "144"]);
  }
}

async function linkedPicks(page) {
  // Saturate the centre ray so its first voxel [2, 0, 1] wins the pick.
  const unavailable = await page.evaluate(async () => {
    const { viewer } = embedding.a;
    let failure;
    const off = viewer.on("error", e => { failure = e.cause.message; });
    const active = await viewer.setVolume("alongside", { window: [0, 1], camera: { yaw: 0, pitch: 0, zoom: 1 } });
    off();
    return active ? null : failure || "Volume startup failed";
  });
  if (unavailable) {
    assert.match(unavailable, /^WebGL2 is unavailable/);
    assert.notEqual(process.env.BB_REQUIRE_WEBGL2, "1", unavailable);
    assert.deepEqual(await page.evaluate(() => embedding.errors.splice(0)), ["volume"]);
    return;
  }
  const slice = page.locator("#a .brainbrowser-planes canvas");
  const volume = page.locator("#a .brainbrowser-volume canvas");
  const status = page.locator("#a .brainbrowser-volume [role=status]");
  const retry = "Selection unchanged. Retry after the slices return.";
  const keyboard = async () => {
    await volume.press("Enter");
    await volume.press("Enter");
  };
  const check = async value => {
    assert.deepEqual(await page.locator("output").allTextContents(), [String(value), "121"]);
    assert.deepEqual(await page.evaluate(() => [embedding.a.viewer.selection.value, embedding.b.viewer.selection.value,
      embedding.a.viewer.volumeMode, embedding.errors]), [value, 121, "alongside", []]);
    for (const panel of [slice, volume]) {
      assert.ok((await panel.getAttribute("aria-description")).includes("Frame 0. Value " + value + "."));
    }
  };
  await slice.dispatchEvent("contextlost");
  await assert.rejects(page.evaluate(() =>
    embedding.a.viewer.setPosition({ space: "storedVoxel", xyz: [2, 0, 1] })), /Canvas 2D unavailable/);
  await keyboard();
  assert.equal(await status.textContent(), retry);
  await check(123);
  await volume.click();
  assert.equal(await status.textContent(), retry);
  await check(123);
  await slice.dispatchEvent("contextrestored");
  await check(123);
  await keyboard();
  await check(102);
  assert.match(await status.textContent(), /Stored voxel 2, 0, 1\. Frame 0\. Value 102\./);
  await page.evaluate(() => embedding.a.viewer.setPosition({ space: "storedVoxel", xyz: [3, 2, 1] }));
  await check(123);
  await volume.click();
  await check(102);
  await page.evaluate(() => embedding.a.viewer.setVolume("off"));
}

async function remountedLightbox(page) {
  await page.evaluate(() => embedding.a.viewer.setDisplay({
    layout: "lightbox", lightbox: { plane: "axial", first: 0, step: 1, count: 3 }
  }));
  const group = page.getByRole("region", { name: "First" }).getByRole("group", { name: "Lightbox" });
  assert.equal(await group.getByRole("application").count(), 3);
  await page.locator("#before").focus();
  await page.keyboard.press("Tab");
  await page.keyboard.press("PageDown");
  assert.equal(await group.locator("canvas:focus").getAttribute("data-slice"), "2");
  assert.equal(await page.locator("#a output").textContent(), "222");
  const tree = await browserTree(page);
  if (tree) {
    const { role, property, text, slider } = tree;
    assert.deepEqual(role("group").map(n => n.name.value), ["Lightbox", "Volume slices"]);
    assert.equal(role("application").length, 4);
    const focused = role("application").find(n => property(n, "focused"));
    assert.match(focused.name.value, /^Lightbox 3 of 3\. axial slice 2/);
    assert.match(focused.description.value, /^Stored voxel 2, 2, 2\. Frame 0\. Value 222\./);
    assert.match(property(focused, "keyshortcuts"), /Enter Space/);
    assert.deepEqual(role("status").filter(n => property(n, "live")).map(text), ["", ""]);
    slider("Neurological frame", 1, 4, false);
    slider("Radiological frame", 4, 4, false);
  }
  await page.keyboard.press("PageUp");
  await page.keyboard.press("Tab");
  assert.equal(await page.locator("#a input:focus").count(), 1, "one Tab stop in the lightbox");
}

// Replace the scan and then the whole mount while earlier seeks are still
// in flight. Let the transport finish newest first, after the final remount.
async function replaceDuringSeeks(page) {
  const events = await page.evaluate(async () => {
    const retired = [], selections = [];
    const off = embedding.b.viewer.on("selection", () => selections.push("sibling"));
    for (let i = 0; i < 6; i++) {
      const { viewer, source, lifetime } = embedding.a;
      const remount = i % 2 === 1;
      if (!remount) viewer.on("selection", point => selections.push([i, point.value]));
      const started = Promise.withResolvers(), read = source.read;
      source.hold = true;
      source.read = (...args) => { source.read = read; started.resolve(); return read(...args); };
      const seek = viewer.setFrame(3).catch(error => error.name);
      await Promise.race([started.promise, seek]);
      if (source.hold) throw Error("Expected a pending frame request");
      retired.push({ release: source.release, seek });
      if (remount) viewer.dispose();
      else await viewer.load(source, { mode: "paged", signal: lifetime.signal, maxBytes: 704, chunkBytes: 160 });
      // The viewer must cancel the read before the host aborts its own signal.
      if (!source.signal.aborted) throw Error("Retired frame request still active");
      if (remount) {
        lifetime.abort();
        embedding.a = await embedding.primary();
      }
    }
    const current = embedding.a.viewer;
    await current.setFrame(1);
    for (const { release, seek } of retired.reverse()) {
      release();
      if (await seek !== "AbortError") throw Error("Retired seek escaped cancellation");
    }
    await new Promise(requestAnimationFrame);
    off();
    if (current.selection.value !== 1122 || document.querySelector("#a output").value !== "1122") {
      throw Error("Late seek changed the new mount");
    }
    await current.setFrame(0);
    return selections;
  });
  assert.deepEqual(events, [[0, 122], [2, 122], [4, 122]]);
  assert.equal(await page.locator("#a canvas").count(), 1);
  assert.equal(await page.locator("#a input").count(), 1);
}

async function concurrent(page) {
  const initial = Number(await page.locator("#b output").textContent());
  await page.evaluate(() => {
    for (const item of [embedding.a, embedding.b]) {
      item.source.hold = true;
      item.transitions = [];
      item.viewer.on("playback", ({ playing }) => item.transitions.push(playing));
      item.viewer.play(10);
    }
  });
  await page.waitForFunction(() => embedding.a.source.release && embedding.b.source.release, null, { timeout: 5000 });
  const status = await page.evaluate(async () => {
    const { a, b } = embedding;
    const playing = a.viewer.playing && b.viewer.playing;
    a.lifetime.abort();
    const aborted = a.source.signal.aborted && !b.source.signal.aborted;
    a.viewer.dispose();
    a.viewer.dispose();
    embedding.a = await embedding.primary();
    a.source.release();
    b.source.release();
    return [playing, aborted, a.viewer.disposed, a.viewer.playing, b.viewer.playing];
  });
  assert.deepEqual(status, [true, true, true, false, true]);
  await page.waitForFunction(() => !embedding.b.viewer.playing, null, { timeout: 5000 });
  assert.deepEqual(await page.evaluate(() => embedding.b.transitions), [true, false]);
  await replaceDuringSeeks(page);
  assert.deepEqual(await page.evaluate(() => [embedding.a.viewer.selection.value, embedding.b.viewer.selection.frame,
    document.querySelectorAll("canvas").length, embedding.errors]), [122, 3, 2, []]);
  assert.equal(await page.locator("#b output").textContent(), String(initial + 3000));
  assert.deepEqual(await page.getByRole("group").getByRole("status").allTextContents(), ["", ""]);
  await remountedLightbox(page);
  await page.evaluate(() => {
    const { a, b } = embedding;
    a.off();
    a.viewer.setPosition({ space: "storedVoxel", xyz: [0, 0, 0] });
    a.lifetime.abort();
    b.lifetime.abort();
    b.viewer.dispose();
    a.viewer.dispose();
  });
  assert.equal(await page.locator("#a output").textContent(), "122");
  assert.equal(await page.locator(".brainbrowser-viewer").count(), 0);
  assert.equal(await page.getByRole("slider").count(), 0);
  const tree = await browserTree(page);
  if (tree) {
    for (const role of ["application", "group", "slider"]) assert.equal(tree.role(role).length, 0);
    assert.ok(tree.role("status").every(n => !tree.property(n, "live")));
  }
}

async function check(browser, files, touch) {
  const page = await browser.newPage({
    viewport: touch ? { width: 390, height: 844 } : { width: 1100, height: 800 },
    hasTouch: touch, deviceScaleFactor: touch ? 2 : 1, reducedMotion: touch ? "reduce" : "no-preference"
  });
  const errors = [];
  const requests = new Set();
  try {
    page.setDefaultTimeout(10000);
    page.on("pageerror", error => errors.push(error.message));
    page.on("worker", () => errors.push("unexpected worker"));
    page.context().on("serviceworker", () => errors.push("unexpected service worker"));
    await page.addInitScript(() => {
      document.addEventListener("securitypolicyviolation", event => console.error(event.violatedDirective));
    });
    page.on("requestfailed", request => errors.push(request.url()));
    page.on("console", entry => { if (entry.type() === "error") errors.push(entry.text()); });
    // Intercept only this browser context. A missing or external request fails closed.
    await page.context().route("**/*", route => {
      const url = route.request().url();
      requests.add(url);
      return files.has(url) ? route.fulfill(files.get(url)) : route.abort();
    });
    const response = await page.goto(base);
    assert.equal(response.headers()["content-security-policy"], policy);
    await page.waitForFunction(() => !!window.embedding);
    await controls(page, touch);
    assert.ok(!requests.has(base + "vendor/viewer/volume3d.mjs"));
    if (!touch) await linkedPicks(page);
    assert.deepEqual(errors, []);
    await concurrent(page);
    assert.ok(requests.has(base + "vendor/viewer/index.mjs"));
    assert.equal(requests.has(base + "vendor/viewer/volume3d.mjs"), !touch);
    assert.ok([...requests].every(url => files.has(url) && !/surface/.test(url)));
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
}

export async function verifyEmbedding(browser) {
  const temp = mkdtempSync(join(tmpdir(), "brainbrowser-embed-"));
  try {
    const files = embeddingAssets(installViewer(temp), base);
    await check(browser, files, false);
    await check(browser, files, true);
    console.log("Packed viewer passed offline CSP, concurrent mounts, late seeks across replacements, playback cancellation, keyboard sliders, Lightbox and touch");
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}
