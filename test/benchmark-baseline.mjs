// SPDX-License-Identifier: AGPL-3.0-or-later
// Paired in-memory loads in fresh pages. See docs/guides/benchmark-baseline.md.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { cpus, release } from "node:os";
import { parseArgs } from "node:util";
import playwright from "playwright";
import niftiFixture from "./nifti1-fixture.js";

const { values: { browser: engine } } = parseArgs({ options: {
  browser: { type: "string", default: process.env.BROWSER_ENGINE ?? "chromium" }
} });
assert.ok(["chromium", "webkit", "firefox"].includes(engine), "Unknown browser engine");
const sha256 = bytes => createHash("sha256").update(bytes).digest("hex");
const revision = "671e08bf3581ed72bcf68114ee867dde4fe713c4";
const bundle = "build/brainbrowser-2.5.6/brainbrowser.volume-viewer.min.js";
const origin = "https://brainbrowser.test";
const viewport = { width: 1600, height: 900 };
const display = { layout: "three", cursor: false, window: [-10000, 10000],
  convention: "neurological", colorMap: "gray", zoom: 1 };
const gray = Array.from({ length: 256 }, (_, i) => [i/255, i/255, i/255].join(" ")).join("\n");
const modules = new Map();
const dimensions = [32, 40, 24, 8];

function fixture(sign) {
  const matrix = [[sign, 0, 0, 100], [0, 1, 0, -10], [0, 0, 1, -15]];
  const bytes = new Uint8Array(niftiFixture(dimensions.slice(0, 3), [1,1,1], 8, matrix,
    (x, y, z, t) => x === 8 && y === 10 && z === 12 ? 9200 + t * 100 :
      (x + 13 * y + 59 * z + 1501 * t) % 18000 - 10000));
  return { bytes, details: { matrix, bytes: bytes.byteLength, sha256: sha256(bytes),
    storedVoxel: [8, 10, 12], worldMM: [100 + sign * 8, 0, -3], frame: 0, value: 9200 } };
}
const positive = fixture(1), reflected = fixture(-1);
const report = {
  started: new Date().toISOString(), engine, viewport, deviceScale: 1, display, dimensions,
  positive: positive.details, reflected: reflected.details,
  classic: { revision, bundle, graySHA256: sha256(gray) }, candidate: {},
  environment: { node: process.version, playwright: createRequire(import.meta.url)("playwright/package.json").version,
    os: process.platform, release: release(), arch: process.arch, cpu: cpus()[0]?.model },
  transport: "Playwright intercepted scripts, no store, fresh page and context, resident NIfTI-1 bytes",
  unavailable: ["Physical screen latency", "Internal copies", "Header and frame decode times",
    "Classic disposal", "Classic provisional preview", "Classic sagittal orientation matching typed viewer"],
  cold: [], warmup: [], pairs: [], reflectionCheck: [], failures: []
};

// The old viewer has an unbounded render loop. Always close each page,
// including for candidate measurements. Never share a global across samples.
async function measure({ classic, bytes, display, reflected }) {
  const check = (ok, message) => { if (!ok) throw new Error(message); };
  const now = () => performance.now();
  const raf = () => new Promise(resolve => requestAnimationFrame(resolve));
  const host = document.body.appendChild(document.createElement("section"));
  document.body.style.margin = "0";
  host.style.width = "1540px";
  const createViewer = !classic && (await import("/viewer/index.mjs")).createViewer;
  const ms = {};
  await raf();
  const mount = now();
  let viewer;
  if (classic) {
    BrainBrowser.VolumeViewer.start(host, instance => { viewer = instance; });
    viewer.setDefaultPanelSize(512, 512);
  } else viewer = createViewer(host, { display });
  ms.mount = now() - mount;
  if (classic) {
    await new Promise(resolve => viewer.loadDefaultColorMapFromURL("/gray.txt", "transparent", resolve));
    viewer.render();
  }
  ms.prepared = now() - mount;
  const start = now();
  if (classic) {
    await new Promise(resolve => {
      viewer.loadVolume({ type: "nifti1", nii_source: bytes.buffer, views: ["zspace", "yspace", "xspace"] }, resolve);
      // nii_source creates the display synchronously and schedules the first
      // slice updates. Apply the same window and image span before they fire.
      const volume = viewer.volumes[0];
      [volume.intensity_min, volume.intensity_max] = display.window;
      volume.display.forEach(panel => { panel.zoom = 448 / (panel.axis === "yspace" ? 32 : 40); });
      const grid = viewer.containers[0];
      grid.style.display = "grid";
      grid.style.gridTemplateColumns = "repeat(3, 512px)";
      grid.style.gap = "2px";
    });
  } else await viewer.load(bytes);
  ms.ready = now() - start;
  const [axial, coronal, sagittal] = host.querySelectorAll("canvas");
  for (const canvas of [axial, coronal, sagittal]) {
    const box = canvas.getBoundingClientRect();
    check(canvas.width === 512 && canvas.height === 512 && box.width === 512 && box.height === 512 &&
      box.right <= innerWidth && box.bottom <= innerHeight && devicePixelRatio === 1, "Mismatched panel");
  }
  // Interior quarter-voxel. Classic rounds to a grid point and the candidate
  // uses cell edges. Both rules select exactly the same stored sample here.
  const column = reflected ? 23 : 8;
  const point = (column, row, height, longest) => [
    Math.floor(256 + (column + 0.25 - 16) * 448 / longest),
    Math.floor(256 + (row + 0.25 - height / 2) * 448 / longest)
  ];
  const xy = point(column, 29, 40, 40);
  const xz = point(column, 11, 24, 32);
  const read = (canvas, [x, y]) => canvas.getContext("2d").getImageData(x, y, 1, 1).data.join();
  async function landmark(canvas, pixel) {
    let rgba;
    for (let n = 0; n < 30; n++) {
      await raf();
      rgba = read(canvas, pixel);
      if (rgba === "245,245,245,255") return;
    }
    throw new Error("Incorrect landmark RGBA " + rgba + " at " + pixel);
  }
  await landmark(axial, xy);
  ms.usable = now() - start;
  ms.mountToUsable = now() - mount;
  check(read(coronal, xz) !== "245,245,245,255", "Linked marker already visible");
  let down, selection, linked;
  window.addEventListener("mousedown", event => {
    check(event.isTrusted && event.target === axial, "Wrong click target");
    down = now();
  }, { capture: true, once: true });
  window.addEventListener(classic ? "mousedown" : "click", () => {
    if (classic) {
      const volume = viewer.volumes[0], voxel = volume.getVoxelCoords(), point = volume.getWorldCoords();
      check(volume.header.order.join() === "zspace,yspace,xspace" && volume.header.time.space_length === 8,
        "Classic header order or frame count");
      selection = { storedVoxel: [voxel.k, voxel.j, voxel.i], worldMM: [point.x, point.y, point.z],
        frame: volume.current_time, value: volume.getIntensityValue() };
    } else {
      const { storedVoxel, worldMM, frame, value, frames, provisional } = viewer.selection;
      check(frames === 8 && !provisional, "Incomplete candidate");
      selection = { storedVoxel, worldMM, frame, value };
    }
    ms.pick = now() - down;
    linked = landmark(coronal, xz).then(() => { ms.pickLinked = now() - down; });
  }, { once: true });
  window.finish = async () => {
    check(selection && Number.isFinite(ms.pick), "Missing mouse selection");
    await linked;
    let disposeMS = null;
    if (!classic) {
      const start = now();
      viewer.dispose();
      disposeMS = now() - start;
      check(!host.childElementCount && viewer.disposed, "Live viewer after disposal");
    }
    return { ms, selection, disposeMS };
  };
  const rect = axial.getBoundingClientRect();
  return [rect.left + xy[0], rect.top + xy[1]];
}

async function trial(browser, implementation, data) {
  const classic = implementation === "classic";
  const page = await browser.newPage({ viewport, deviceScaleFactor: 1 });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  const timer = setTimeout(() => { errors.push("Trial timed out"); void page.close(); }, 15000);
  try {
    await page.route("**/*", route => {
      const url = new URL(route.request().url());
      const headers = { "Cache-Control": "no-store" };
      if (url.origin === origin) {
        const path = url.pathname;
        if (path === "/") return route.fulfill({ headers, contentType: "text/html",
          body: '<!doctype html><meta charset="utf-8"><link rel="icon" href="data:,"><body>' });
        if (classic && path === "/gray.txt") return route.fulfill({ headers, contentType: "text/plain", body: gray });
        if (classic && path === "/classic.js") return route.fulfill({ headers, contentType: "text/javascript", body: pinned });
        if (!classic && /^\/(viewer|geometry)\/[a-z0-9-]+\.mjs$/.test(path)) {
          if (!modules.has(path)) modules.set(path, readFileSync(new URL("../build" + path, import.meta.url)));
          return route.fulfill({ headers, contentType: "text/javascript", body: modules.get(path) });
        }
      }
      errors.push("Unexpected request " + url.pathname);
      return route.abort();
    });
    await page.goto(origin + "/");
    if (classic) await page.addScriptTag({ url: "/classic.js" });
    const xy = await page.evaluate(measure, { classic, bytes: data.bytes, display, reflected: data === reflected });
    await page.mouse.click(...xy);
    const { ms, selection, disposeMS } = await page.evaluate(() => window.finish());
    assert.deepEqual(errors, []);
    const { storedVoxel, worldMM, value, frame } = data.details;
    const expected = { storedVoxel, worldMM, frame, value };
    if (classic && data === reflected) {
      // The historical negative-step convention is one voxel off. Keep it
      // visible as an unsupported case and exclude it from timing summaries.
      assert.deepEqual(selection, { storedVoxel: [9,10,12], worldMM: [91,0,-3], frame: 0, value: -9153 });
      return { implementation, supported: false, selection };
    }
    assert.deepEqual(selection, expected);
    return { implementation, supported: true, selection, ms, disposeMS };
  } catch (error) {
    throw new Error([implementation, data === reflected ? "reflected" : "positive", ...errors, error.message].join(" / "));
  } finally {
    clearTimeout(timer);
    await page.close();
  }
}

function summarize(samples) {
  assert.ok(samples.length >= 20);
  return Object.fromEntries(Object.keys(samples[0]).map(key => {
    const sorted = samples.map(ms => ms[key]).sort((a, b) => a - b);
    assert.ok(sorted.every(Number.isFinite));
    const n = sorted.length;
    return [key, { n, median: (sorted[Math.floor((n - 1) / 2)] + sorted[Math.floor(n / 2)]) / 2,
      p95: sorted[Math.ceil(0.95 * n) - 1] }];
  }));
}

let pinned, browser;
try {
  pinned = execFileSync("git", ["show", revision + ":" + bundle], { cwd: import.meta.dirname });
  report.candidate.checkout = execFileSync("git", ["rev-parse", "HEAD"],
    { cwd: import.meta.dirname, encoding: "utf8" }).trim();
  report.harnessSHA256 = sha256(readFileSync(new URL(import.meta.url)));
  report.classic.sha256 = sha256(pinned);
  assert.equal(report.classic.sha256, "90dda74896009eb61db0b2aa333117066d4ef637e6eb411e081bb5b9241c17b8");
  browser = await playwright[engine].launch();
  report.environment.browser = browser.version();
  if (engine === "chromium") {
    const info = await browser.newBrowserCDPSession();
    const { gpu } = await info.send("SystemInfo.getInfo");
    report.environment.gpu = { devices: gpu.devices, renderer: gpu.auxAttributes.glRenderer,
      canvas: gpu.featureStatus["2d_canvas"] ?? null };
    await info.detach();
  } else report.unavailable.push("GPU and driver metadata");
  const order = ["classic", "candidate"];
  for (let cycle = -2; cycle < 20; cycle++) {
    const pair = [];
    (cycle === -2 ? report.cold : cycle < 0 ? report.warmup : report.pairs).push(pair);
    for (const name of order) pair.push(await trial(browser, name, positive));
    order.reverse();
  }
  for (const name of order) report.reflectionCheck.push(await trial(browser, name, reflected));
  report.summaryMS = Object.fromEntries(order.map(name => [name,
    summarize(report.pairs.map(pair => pair.find(run => run.implementation === name).ms))]));
  report.summaryMS.candidateMinusClassic = summarize(report.pairs.map(pair => {
    const { classic, candidate } = Object.fromEntries(pair.map(run => [run.implementation, run.ms]));
    return Object.fromEntries(Object.keys(candidate).map(key => [key, candidate[key] - classic[key]]));
  }));
} catch (error) {
  report.failures.push(error.message);
  process.exitCode = 1;
} finally {
  await browser?.close();
  report.candidate.modules = [...modules].map(([path, bytes]) => [path, sha256(bytes)]).sort();
  report.candidate.sha256 = sha256(JSON.stringify(report.candidate.modules));
  console.log(JSON.stringify(report, null, 2));
}
