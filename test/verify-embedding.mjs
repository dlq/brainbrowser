// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { installViewer } from "./embedding/install.mjs";
import { browserTree } from "./verify-accessibility.mjs";
import { embeddingAssets, policy } from "./embedding/assets.mjs";

const base = "https://embed.test/portal/tools/scan/";

async function failedLoad(page) {
  const result = await page.evaluate(async () => {
    const { viewer, source, lifetime } = embedding.a;
    const sample = viewer.image.sample;
    // A host can receive the original transport failure. It must not appear
    // in the rendered status, readouts or accessible control names.
    const failure = Error("https://private.invalid/case-7.nii?token=private-key");
    let cause;
    const off = viewer.on("error", event => { cause = event.cause; });
    const rejected = await viewer.load(() => { throw failure; }).catch(error => error === failure);
    off();
    const host = document.getElementById("a");
    const cleared = !viewer.image && !viewer.selection && !host.querySelector("canvas") &&
      host.querySelector("input").disabled && host.querySelector("output").value === "";
    const redacted = !/private\.invalid|case-7|private-key/.test(document.body.outerHTML);
    let revoked;
    try { sample({ space: "storedVoxel", xyz: [2,2,1] }, 0); }
    catch (error) { revoked = error.name; }
    await viewer.load(source, { mode: "paged", signal: lifetime.signal, maxBytes: 704, chunkBytes: 160 });
    return { rejected, original: cause === failure, cleared, redacted, revoked, errors: embedding.errors.splice(0) };
  });
  assert.deepEqual(result, { rejected: true, original: true, cleared: true, redacted: true,
    revoked: "InvalidStateError", errors: ["load"] });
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

  // Exercise the existing keyboard path at a narrow width, including the
  // host's focus outlines and numeric alternative to the two colour maps.
  const viewport = page.viewportSize();
  const forced = !touch && page.context().browser().browserType().name() === "chromium";
  if (!touch) await page.setViewportSize({ ...viewport, width: 320 });
  if (forced) {
    await page.emulateMedia({ forcedColors: "active" });
    assert.ok(await page.evaluate(() => matchMedia("(forced-colors: active)").matches));
  }
  await page.locator("#before").focus();
  async function tab(selector, key = "Tab") {
    await page.keyboard.press(key);
    assert.equal(await page.evaluate(s => document.activeElement.matches(s), selector), true, selector);
    if (selector.endsWith("canvas")) {
      assert.ok(await page.locator(selector).evaluate(canvas => {
        const style = getComputedStyle(canvas);
        return canvas.matches(":focus-visible") && parseFloat(style.outlineWidth) > 0 && style.outlineStyle !== "none";
      }), "Missing keyboard focus outline on " + selector);
    }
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
  assert.equal(await page.locator("section output:visible").count(), 2);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    "Both viewers must fit without horizontal scrolling");
  await tab("#b input[type=range]");
  await tab("#after");
  await tab("#b input[type=range]", "Shift+Tab");
  await tab("#b canvas", "Shift+Tab");
  if (forced) await page.emulateMedia({ forcedColors: "none" });
  if (!touch) await page.setViewportSize(viewport);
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

// Replace the scan and then the whole mount while earlier reads are still
// in flight. Let the transport finish newest first, after the final remount.
async function replaceDuringReads(page) {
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
      const trace = i === 2 || i === 3;
      const pending = (trace ? viewer.sampleSeries() : viewer.setFrame(3)).catch(error => error.name);
      await Promise.race([started.promise, pending]);
      if (source.hold) throw Error("Expected a pending frame or voxel request");
      retired.push({ release: source.release, pending });
      if (remount) viewer.dispose();
      else await viewer.load(source, { mode: "paged", signal: lifetime.signal, maxBytes: 704, chunkBytes: 160 });
      // The viewer must cancel the read before the host aborts its own signal.
      if (!source.signal.aborted) throw Error("Retired request still active");
      if (remount) {
        lifetime.abort();
        embedding.a = await embedding.primary();
      }
    }
    const current = embedding.a.viewer;
    await current.setFrame(1);
    for (const { release, pending } of retired.reverse()) {
      release();
      if (await pending !== "AbortError") throw Error("Retired read escaped cancellation");
    }
    await new Promise(requestAnimationFrame);
    off();
    if (current.selection.value !== 1122 || document.querySelector("#a output").value !== "1122") {
      throw Error("Late read changed the new mount");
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
  await replaceDuringReads(page);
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
    page.on("console", entry => {
      if (/private\.invalid|case-7|private-key/.test(entry.text())) errors.push("Private transport details in console");
      else if (entry.type() === "error") errors.push(entry.text());
    });
    // Intercept only this browser context. A missing or external request fails closed.
    await page.context().route("**/*", route => {
      const url = route.request().url();
      requests.add(url);
      return files.has(url) ? route.fulfill(files.get(url)) : route.abort();
    });
    const response = await page.goto(base);
    assert.equal(response.headers()["content-security-policy"], policy);
    await page.waitForFunction(() => !!window.embedding);
    await failedLoad(page);
    await controls(page, touch);
    // None of the optional renderer belongs in a slice-only mount.
    const volumeScripts = [...files.keys()].filter(url => url.startsWith(base + "vendor/viewer/volume"));
    assert.ok(volumeScripts.includes(base + "vendor/viewer/volume3d.mjs"));
    for (const url of volumeScripts) assert.ok(!requests.has(url), "Loaded 3D before activation: " + url);
    if (!touch) await linkedPicks(page);
    assert.deepEqual(errors, []);
    await concurrent(page);
    assert.ok(requests.has(base + "vendor/viewer/index.mjs"));
    for (const url of volumeScripts) assert.equal(requests.has(url), !touch, url);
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
    console.log("Packed viewer passed offline CSP, private load failures, concurrent mounts, late reads across replacements, playback cancellation, keyboard sliders, Lightbox and touch");
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}
