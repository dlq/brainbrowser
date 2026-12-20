// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { gzipSync } from "node:zlib";
import { serveReview } from "./review-server.mjs";
import { reportFixture } from "./report.mjs";
import { mghFixture } from "./mgh-fixture.mjs";
import { verifySlices } from "./verify-slices.mjs";
import { verifyVolume3d } from "./verify-volume3d.mjs";
import { verifyPNG } from "./verify-png.mjs";
import { verifyOverlay } from "./verify-overlay.mjs";
import { verifyVoxelEntry } from "./verify-voxel-entry.mjs";
import { verifyMaskDemo } from "./verify-mask-demo.mjs";
import { verifyFindings, verifyFindingFiles } from "./verify-findings.mjs";
import { verifyPlayback } from "./verify-playback.mjs";
import { verifyLoadLifecycle } from "./verify-load-lifecycle.mjs";
import { verifyLocalization } from "./verify-localization.mjs";
import { verifyViewerSignals } from "./verify-navigation.mjs";
import { verifyPlaybackControls } from "./verify-playback-controls.mjs";
import { verifyDeferredKeys } from "./verify-deferred-keys.mjs";
import { verifyMesh } from "./verify-mesh.mjs";
import { verifyModernSurface } from "./verify-modern-surface.mjs";

async function sessions(page) {
  const raw = reportFixture();
  await page.evaluate(async ({ raw, gzip }) => {
    const { createViewer } = await import("./lib/viewer/index.mjs");
    const { createScalarImage, measureVoxel } = await import("./lib/geometry/index.mjs");
    const check = (test, name) => { if (!test) throw new Error(name); };
    const node = document.body.appendChild(document.createElement("div"));
    const sentinel = node.appendChild(document.createElement("span"));
    const reflected = createScalarImage({ dimensions: [4, 6, 3], read: index => index,
      affineMM: [[0, -2, 0, 20], [3, 0, 0, 0], [0, 0, 1, 0]] });
    for (const centerSpace of [undefined, "storedVoxel", "rasVoxel"]) {
      const centered = createViewer(node, { centerSpace });
      const ras = centerSpace === "rasVoxel";
      const verify = point => check(point.storedVoxel.join() === (ras ? "2,2,1" : "2,3,1") &&
        point.rasVoxel.join() === (ras ? "3,2,1" : "2,2,1") && point.worldMM[0] === (ras ? 16 : 14) &&
        point.value === (ras ? 34 : 38), "reflected center in " + centerSpace);
      verify(await centered.load(reflected));
      // An exact RAS X tie selects stored j=5. Its next neighbour selects j=4.
      for (const [x, j] of [[.5, 5], [.5 + 2 ** -53, 4]]) {
        centered.setPosition({ space: "rasVoxel", xyz: [x, 2, 1] });
        const point = centered.selection;
        check(point.storedVoxel.join() === [2, j, 1].join() && point.value === 26 + 4 * j &&
          point.worldMM[0] === 20 - 2 * j, "reflected RAS neighbour");
      }
      centered.setPosition({ space: "storedVoxel", xyz: [0,0,0] });
      centered.setDisplay({ convention: "radiological" });
      await centered.reset();
      verify(centered.selection);
      centered.dispose();
    }
    try {
      createViewer(node, { centerSpace: "worldMM" });
      throw Error("Invalid center accepted");
    } catch (error) { check(error instanceof RangeError && node.childElementCount === 1, "center validation"); }
    const viewer = createViewer(node);
    const sibling = createViewer(node);
    const xyz = [1, 2, 3];
    const bytes = Uint8Array.from(raw);
    const file = new Blob([bytes]);
    const errors = [];
    viewer.on("error", error => errors.push(error.stage));
    const headers = [];
    viewer.on("header", info => headers.push(info));
    const point = { space: "storedVoxel", xyz };
    function expired(view) {
      try { view.sample(point); } catch (error) { return error.name === "InvalidStateError"; }
      return false;
    }
    check(viewer.image === null, "no access before loading");
    const previews = [];
    let preview;
    viewer.on("preview", sample => {
      preview = viewer.image;
      previews.push([sample.id, sample.frames, sample.provisional, preview.sample(point)]);
      viewer.setPosition({ space: "storedVoxel", xyz });
      viewer.setDisplay({ convention: "radiological", zoom: 1.5 });
    });

    const initial = await viewer.load(file);
    await sibling.load(bytes);
    check(previews.length === 1 && previews[0][1] === 1 && previews[0][2], "provisional frame");
    check(headers.length === 1 && headers[0].frames === 4 && headers[0].id === initial.id &&
      headers[0].totalBytes === raw.length, "expected series size before preview");
    check(initial.value === 321 && initial.frames === 4 && !initial.provisional, "retained preview");
    const complete = viewer.image;
    check(previews[0][3] === 321 && expired(preview), "preview readable only while provisional");
    check(Object.isFrozen(complete) && complete.frames === 4 &&
      measureVoxel(complete, point, [0, 3]).samples[1].value === 3321, "measure loaded image");
    check(sibling.display.zoom === 1 && viewer.display.zoom === 1.5, "independent mounts");
    let calls = 0;
    const stop = viewer.on("selection", () => { calls++; });
    await viewer.setFrame(3);
    stop(); stop();
    check(viewer.selection.value === 3321 && sibling.selection.frame === 0, "independent frames");
    const trace = await viewer.sampleSeries({ maxSamples: 3 });
    check(trace.map(p => p.value).join() === "321,2321,3321", "signal");
    // A lazy, one-voxel image exercises large frame indices without buffering any frames.
    let cancelOnRead;
    await sibling.load(createScalarImage({ dimensions: [1, 1, 1], frames: 9_007_199_254_740_987,
      affineMM: [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0]], read(i) {
        if (i > 0) cancelOnRead?.abort();
        return i;
      } }));
    const expected = [0, 3_002_399_751_580_329, 6_004_799_503_160_657, 9_007_199_254_740_986];
    const sparse = await sibling.sampleSeries({ maxSamples: 4 });
    check(sparse.length === expected.length && sparse.every(({ frame, value }, i) =>
      frame === expected[i] && value === frame), "large signal uses exact frame indices including both endpoints");
    check((await sibling.sampleSeries({ maxSamples: 1 }))[0].frame === 0, "single sample uses first frame");
    cancelOnRead = new AbortController();
    const last = sibling.sampleSeries({ maxSamples: 2, signal: cancelOnRead.signal });
    check(await last.catch(e => e.name) === "AbortError", "cancellation during the final host sample");
    cancelOnRead = undefined;
    // Cross a sampling yield with missing values on both sides of it.
    const gaps = Array.from({ length: 2050 }, (_, i) => [0, null, NaN, Infinity, -4][i % 5]);
    let gapReads = 0;
    await sibling.load(createScalarImage({ dimensions: [1, 1, 1], frames: gaps.length,
      affineMM: [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0]], read(index) {
        gapReads++;
        return gaps[index];
      } }));
    const signal = await sibling.sampleSeries();
    check(signal.length === gaps.length && signal.every(({ frame, value }, i) =>
      frame === i && value === (Number.isFinite(gaps[i]) ? gaps[i] : null)),
      "retain missing frame indices and distinguish zero from a signal gap");
    await viewer.load(new Blob([Uint8Array.from(gzip)]), { chunkBytes: 64 });
    check(expired(complete), "replacement revokes old sampler");
    check(viewer.selection.value === 321 && calls === 1, "gzip selection and unsubscribe");

    const broken = Uint8Array.from(gzip);
    broken[broken.length - 6] ^= 1;
    try { await viewer.load(broken); } catch { /* checked via the error event */ }
    check(viewer.image === null && expired(preview) && viewer.selection === null && errors.join() === "load", "failed gzip invalidates provisional selection");
    let notify;
    const started = new Promise(resolve => { notify = resolve; });
    let cancelled = false;
    const stalled = { size: bytes.length, read(_offset, _length, signal) {
      signal.addEventListener("abort", () => { cancelled = true; });
      notify();
      return new Promise(() => {});
    } };
    const old = viewer.load(stalled).catch(error => error.name);
    await started;
    let blocked, stalledSignal, scalarSignal;
    const seeking = new Promise(resolve => { blocked = resolve; });
    const remote = { size: bytes.length, async read(offset, length, signal) {
      if (length === 2) scalarSignal = signal;
      if (offset === 632) {
        stalledSignal = signal;
        blocked();
        return new Promise(() => {});
      }
      return bytes.slice(offset, offset + length);
    } };
    await viewer.load(remote, { mode: "paged", maxBytes: 704, chunkBytes: 280 });
    check(await old === "AbortError" && cancelled, "superseded range");
    check(viewer.image.sample(point, 0) === 321 && viewer.image.sample(point, 1) === null && !stalledSignal,
      "synchronous sampling only reads resident frames");
    viewer.setPosition({ space: "worldMM", xyz: [12, 26, 42] });
    const abandonedSeek = viewer.setFrame(1).catch(error => error.name);
    await seeking;
    await viewer.setFrame(3);
    check(await abandonedSeek === "AbortError" && stalledSignal.aborted, "supersede blocked frame navigation");
    check((await viewer.sampleSeries({ maxSamples: 2 }))[0].value === 321, "nonresident signal");
    const completed = scalarSignal;
    const stale = viewer.sampleSeries({ maxSamples: 1 }).catch(e => e.name);
    viewer.setPosition(point);
    check(await stale === "AbortError", "cancel a superseded paged signal");
    check(completed && !completed.aborted, "a later probe does not cancel completed reads");
    check(viewer.selection.value === 3321, "resident frame survives probe");
    const tiles = { ...viewer.display.lightbox, path: "private-host-path" };
    viewer.setDisplay({ layout: "lightbox", lightbox: tiles });
    const ref = { id: "phantom", revision: "1" };
    const saved = JSON.parse(JSON.stringify(viewer.capture(ref)));
    check(!Object.hasOwn(saved.lightbox, "path") && !Object.hasOwn(viewer.display.lightbox, "path"),
      "Lightbox settings keep host metadata out of captured sessions");
    const blob = await viewer.exportPNG(512);
    check(blob.type === "image/png" && blob.size > 50, "slice composition");
    await viewer.reset();
    check(viewer.display.zoom === 1 && viewer.selection.frame === 0, "reset");
    try { await viewer.restore({ ...ref, revision: "2" }, saved); } catch { /* remains unchanged */ }
    check(viewer.selection.frame === 0 && viewer.display.layout === "three", "reject changed revision");
    await viewer.restore(ref, saved);
    check(viewer.selection.value === 3321 && viewer.display.layout === "lightbox", "restore paged session");
    await viewer.reset();
    const original = HTMLCanvasElement.prototype.getContext;
    try {
      HTMLCanvasElement.prototype.getContext = function(type, ...args) {
        return type === "webgl2" ? null : original.call(this, type, ...args);
      };
      check(!await viewer.setVolume("only") && viewer.volumeMode === "off", "WebGL fallback");
      check(node.querySelectorAll("canvas").length === 6 && errors.at(-1) === "volume", "slices survive fallback");
    } finally {
      HTMLCanvasElement.prototype.getContext = original;
    }
    if (await viewer.setVolume("alongside", { cutaway: [1, -1, 1] })) {
      check(node.querySelectorAll("canvas").length === 7, "volume beside three slices");
      viewer.setPosition({ space: "storedVoxel", xyz });
      await viewer.setFrame(2);
      check(viewer.selection.value === 2321, "shared volume cursor");
      const scene = viewer.capture(ref);
      check(!Object.hasOwn(scene.volume.settings, "cutawaySpace"), "original world session shape");
      await viewer.reset();
      await viewer.restore(ref, scene);
      check(viewer.volumeMode === "alongside" && viewer.capture(ref).volume.settings.cutaway[1] === -1, "restore GPU and cuts");
      await viewer.setVolume("only", { cutawaySpace: "rasVoxel" });
      const native = JSON.parse(JSON.stringify(viewer.capture(ref)));
      await viewer.reset();
      await viewer.restore(ref, native);
      check(viewer.volumeMode === "only" && viewer.capture(ref).volume.settings.cutawaySpace === "rasVoxel",
        "restore native cut planes");
      await viewer.setVolume("alongside", { cutawaySpace: "worldMM" });
      check(!Object.hasOwn(viewer.capture(ref).volume.settings, "cutawaySpace"), "return to world planes");
      await viewer.setVolume("off");
    }
    const abandoned = viewer.load(stalled).catch(error => error.name);
    viewer.dispose();
    viewer.dispose();
    check(await abandoned === "AbortError", "dispose during load");
    check(node.querySelectorAll("canvas").length === 3 && viewer.disposed, "only owned canvas removed");
    // Background tabs can defer timers indefinitely. Disposal must settle
    // an interrupted trace without waiting for the next timer to run.
    const nextTurn = new Promise(resolve => setTimeout(() => resolve("pending"), 0));
    gapReads = 0;
    const interrupted = sibling.sampleSeries().catch(e => e.name);
    check(gapReads > 0 && gapReads < gaps.length, "trace yielded with work remaining");
    const completedReads = gapReads;
    sibling.dispose();
    check(await Promise.race([nextTurn, interrupted]) === "AbortError", "disposed signal timer");
    check(gapReads === completedReads, "no further host sampling after disposal");
    const fresh = createViewer(node);
    // The host may edit a preview while the rest of the scan is stalled.
    // A fatal redraw must retire the load even when the provider ignores abort.
    const tail = Promise.withResolvers(), release = Promise.withResolvers();
    const failures = [], ready = [];
    fresh.on("error", event => failures.push(event));
    fresh.on("ready", event => ready.push(event.id));
    const lifetime = new AbortController();
    const pending = fresh.load({ size: bytes.length, async read(offset, length, signal) {
      if (offset === 632) {
        tail.resolve(signal);
        await release.promise;
      }
      return bytes.slice(offset, offset + length);
    } }, { signal: lifetime.signal }).catch(error => error);
    const transfer = await Promise.race([tail.promise, pending]);
    const partial = fresh.image;
    check(transfer instanceof AbortSignal && fresh.selection?.provisional && fresh.selection.value === 232, "held preview");
    node.querySelector("canvas").getContext = () => null;
    let drawError;
    try { fresh.setDisplay({ zoom: 2 }); } catch (error) { drawError = error; }
    check(/Canvas 2D/.test(drawError?.message), "display error");
    check(transfer.aborted && !lifetime.signal.aborted && !fresh.image && expired(partial) &&
      !fresh.selection && !node.querySelector("canvas"), "failed preview cancels the owned transfer");
    release.resolve();
    const cause = await pending;
    check(failures.length === 1 && failures[0].stage === "load" && failures[0].cause === cause &&
      !ready.length && !fresh.image && !fresh.selection, "late tail cannot republish a failed preview");
    const retry = await fresh.load(bytes);
    check(ready.length === 1 && ready[0] === retry.id && retry.value === 232, "retry after preview failure");
    const unknown = bytes.slice();
    new DataView(unknown.buffer).setInt16(254, 0, true);
    await fresh.load(new Blob([unknown]), { mode: "paged" });
    fresh.setPosition({ space: "storedVoxel", xyz });
    check(fresh.selection.value === 321 && fresh.selection.worldMM === null &&
      fresh.selection.rasVoxel === null && !(await fresh.setVolume("only")), "stored-only navigable local file");
    const resident = fresh.image;
    fresh.dispose();
    check(!fresh.image && expired(resident), "dispose revokes sampler");
    check(node.children.length === 1 && node.firstChild === sentinel, "preserve host DOM");
    node.remove();
  }, { raw: [...raw], gzip: [...gzipSync(raw)] });
  console.log("Standalone viewer passed nested CSP, preview, gzip, cancellation, paged playback, PNG and teardown");
}

async function interruptDraw(page, once) {
  await page.locator("#mount .brainbrowser-slices canvas").nth(1).evaluate((canvas, once) => {
    const context = canvas.getContext("2d"), paint = context.putImageData;
    context.putImageData = () => {
      if (once) context.putImageData = paint;
      throw Error("Interrupted draw");
    };
  }, once);
  await page.locator("#time").press("ArrowRight");
}

async function lightboxControls(page) {
  const tiles = page.locator("#mount .brainbrowser-slices canvas");
  const edit = async (field, value) => {
    await page.fill(field, value);
    await page.press(field, "Tab");
  };
  await edit("#first", "71");
  assert.equal(await tiles.count(), 1);
  assert.equal(await tiles.getAttribute("data-slice"), "71");
  await tiles.press("PageDown");
  assert.equal(await page.inputValue("#point"), "56, 36, 71");
  for (const [field, value] of [["#first", "72"], ["#step", "0"], ["#count", "25"]]) {
    await edit(field, value);
    assert.equal(await page.getAttribute(field, "aria-invalid"), "true");
    assert.equal(await tiles.getAttribute("data-slice"), "71");
  }
  assert.match(await page.textContent("#display-error"), /0 to 71/);
  await page.selectOption("#layout", "axial");
  assert(await page.isHidden("#tiles"));
  assert.equal(await page.textContent("#display-error"), "");
  assert.match(await tiles.getAttribute("aria-label"), /^axial slice 71/);

  await edit("#low", "20");
  await page.selectOption("#layout", "lightbox");
  assert.equal(await tiles.count(), 12);
  assert.equal(await page.inputValue("#count"), "12");
  assert.equal(await page.inputValue("#low"), "20");
  assert.equal(await page.getAttribute("#high", "aria-invalid"), "true");
  await edit("#high", "200");
  assert.equal(await page.textContent("#display-error"), "");
  assert.equal(await page.getAttribute("#high", "aria-invalid"), null);
}

async function demo(page, url) {
  await page.goto(url + "viewer/");
  await page.waitForFunction(() => !document.getElementById("volume").disabled);
  assert.equal(await page.inputValue("#point"), "40, 48, 36");
  assert.equal(await page.textContent("#scalar"), "Value 136");
  assert.equal(await page.inputValue("#cut-space"), "worldMM");
  if (await page.isEnabled("#cut-space")) {
    await page.selectOption("#cut-space", "rasVoxel");
    assert.equal(await page.inputValue("#point"), "40, 48, 36");
  }
  await page.selectOption("#volume", "off");
  await page.waitForFunction(() => document.getElementById("cut-space").disabled);
  const every = page.getByRole("checkbox", { name: "Every frame" });
  assert.equal(await every.isChecked(), false);
  await every.check();
  await page.selectOption("#speed", "10 fps");
  const samples = await page.evaluate(async () => {
    const play = document.getElementById("play");
    const frame = document.getElementById("frame-number");
    const value = document.getElementById("scalar");
    const samples = [];
    const done = Promise.withResolvers();
    const watch = new MutationObserver(() => {
      samples.push([frame.textContent, value.textContent]);
      if (frame.textContent === "12 / 12") done.resolve();
    });
    watch.observe(frame, { childList: true });
    const timeout = setTimeout(() => done.reject(Error("Every frame stalled")), 8000);
    try {
      play.click();
      await done.promise;
      return samples;
    } finally {
      clearTimeout(timeout);
      watch.disconnect();
    }
  });
  assert.deepEqual(samples, Array.from({ length: 11 }, (_, i) => [(i + 2) + " / 12", "Value " + (137 + i)]));
  await page.waitForFunction(() => document.getElementById("play").textContent === "Play");
  await every.uncheck();
  await page.locator("#time").press("Home");
  await page.click("#trace");
  await page.waitForFunction(() => document.getElementById("curve").hasAttribute("d"));
  assert.equal(await page.textContent("#summary"), "Voxel 40, 48, 36 · 12 frames · 1 s per frame · 136 to 147");
  const hint = await page.textContent("#hint");
  await interruptDraw(page, true);
  assert.match(await page.textContent("#hint"), /Could not load this frame/);
  assert.equal(await page.inputValue("#time"), "1");
  assert.equal(await page.getAttribute("#time", "aria-valuetext"), "Frame 1 of 12, 0 seconds");
  assert.equal(await page.textContent("#scalar"), "Value 136");
  const signal = page.locator("#signal");
  await signal.click({ position: { x: (await signal.boundingBox()).width * 0.55, y: 20 } });
  assert.equal(await page.textContent("#scalar"), "Value 142");
  assert.equal(await page.textContent("#hint"), hint);
  assert.equal(await page.getAttribute("#time", "aria-valuetext"), "Frame 7 of 12, 6 seconds");
  await interruptDraw(page, false);
  assert.equal(await page.locator("#mount canvas").count(), 0);
  assert(await page.isDisabled("#time"));
  assert(await every.isDisabled());
  assert(await page.isHidden("#signal-panel"));
  for (const id of ["world", "scalar", "frame-number"]) assert.equal(await page.textContent("#" + id), "");
  await page.click("#phantom");
  await page.waitForFunction(() => !document.getElementById("time").disabled);
  await page.click("#trace");
  await page.locator("#time").press("Home");
  await page.fill("#point", "56, 36, 36");
  await page.press("#point", "Enter");
  assert.equal(await page.textContent("#scalar"), "Value 240");
  assert.equal(await page.textContent("#world"), "RAS 16.0, -12.0, 0.0 mm");
  assert.match(await page.textContent("#summary"), /56, 36, 36 .* to 240$/);
  await page.selectOption("#convention", "radiological");
  await page.selectOption("#layout", "lightbox");
  assert.equal(await page.locator("#mount .brainbrowser-slices canvas").count(), 12);
  assert.equal(await page.inputValue("#step"), "6");
  await page.locator("#time").press("End");
  await page.waitForFunction(() => document.getElementById("frame-number").textContent === "12 / 12");
  assert.equal(await page.inputValue("#point"), "56, 36, 36");
  assert.notEqual(await page.textContent("#scalar"), "Value 240");
  await lightboxControls(page);
  await page.selectOption("#layout", "axial");
  await page.setViewportSize({ width: 320, height: 680 });
  assert((await signal.boundingBox()).height >= 80);
  await signal.press("Home");
  assert.equal(await page.inputValue("#time"), "1");
  assert(await page.evaluate(() => document.body.scrollWidth <= innerWidth));
  await page.setViewportSize({ width: 390, height: 844 });
  assert(await page.evaluate(() => document.body.scrollWidth <= innerWidth));
  const nifti = Buffer.from(reportFixture());
  for (const [name, buffer] of [["private-synthetic.nii", nifti], ["private-synthetic.nii.gz", gzipSync(nifti)]]) {
    await page.setInputFiles("#local", { name, mimeType: "application/octet-stream", buffer });
    await page.waitForFunction(() => document.getElementById("frame-number").textContent === "1 / 4" &&
      !document.getElementById("snapshot").disabled);
    assert.equal(await page.textContent("#dataset"), "Local NIfTI");
    assert(!(await page.textContent("body")).includes("private-synthetic"));
    await page.fill("#point", "1, 2, 3");
    await page.press("#point", "Enter");
    assert.equal(await page.textContent("#scalar"), "Value 321");
    await page.locator("#time").press("End");
    await page.waitForFunction(() => document.getElementById("scalar").textContent === "Value 3321");
  }
  const scan = Buffer.from(mghFixture());
  for (const [name, buffer] of [["scan.mgh", scan], ["scan.MGZ", gzipSync(scan)]]) {
    await page.setInputFiles("#local", { name, mimeType: "application/octet-stream", buffer });
    await page.waitForFunction(() => document.getElementById("frame-number").textContent === "1 / 2" &&
      !document.getElementById("volume").disabled);
    assert.equal(await page.textContent("#dataset"), "Local MGH");
    await page.fill("#point", "1, 3, 2");
    await page.press("#point", "Enter");
    assert.equal(await page.textContent("#world"), "RAS 9.0, -8.0, 7.0 mm");
    assert.equal(await page.textContent("#scalar"), "Value -26");
    await page.locator("#time").press("End");
    await page.waitForFunction(() => document.getElementById("scalar").textContent === "Value 34");
    assert.equal(await page.getAttribute("#time", "aria-valuetext"), "Frame 2 of 2");
  }
  const corrupt = gzipSync(scan);
  corrupt[corrupt.length - 8] ^= 1;
  await page.setInputFiles("#local", { name: "broken.mgz", mimeType: "application/octet-stream", buffer: corrupt });
  await page.waitForFunction(() => document.getElementById("hint").textContent.startsWith("Cannot load"));
  assert.equal(await page.textContent("#scalar"), "");
  assert.equal(await page.locator("#mount canvas").count(), 0);
  console.log("Viewer demo passed sample, lightbox, mobile, NIfTI, MGH and MGZ checks");
}

async function verifyScale(browser, url, deviceScaleFactor) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, deviceScaleFactor });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("request", req => { if (!req.url().startsWith(url)) errors.push(req.url()); });
  page.on("response", response => { if (!response.ok()) errors.push(response.status() + " " + response.url()); });
  try {
    await page.goto(url + "test-host/");
    assert.equal(await page.evaluate(() => devicePixelRatio), deviceScaleFactor);
    console.log("Viewer device scale", deviceScaleFactor);
    if (deviceScaleFactor === 1) {
      await sessions(page);
      await verifyViewerSignals(page);
      await verifyLoadLifecycle(page);
      await verifyPlayback(page);
      await verifyPlaybackControls(page);
      await verifyDeferredKeys(page);
      await verifyFindings(page);
    }
    await verifySlices(page);
    await verifyVolume3d(page);
    await verifyPNG(page);
    await verifyOverlay(page);
    if (deviceScaleFactor === 1) {
      await verifyLocalization(page);
      await verifyMesh(page);
      await verifyModernSurface(page);
      await demo(page, url);
      await verifyFindingFiles(page, url);
      await page.setViewportSize({ width: 1280, height: 900 });
      await verifyVoxelEntry(page, url);
      await page.setViewportSize({ width: 1280, height: 900 });
      await verifyMaskDemo(page, url);
    }
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
}

export async function verifyViewer(browser) {
  const { server, url } = await serveReview();
  try {
    // The 101 CSS pixel volume canvas has an exact centre ray at scale
    // one and a four-pixel centre at scale two. Check both projections.
    for (const scale of [1, 2]) await verifyScale(browser, url, scale);
  } finally {
    server.closeAllConnections();
    server.close();
  }
}
