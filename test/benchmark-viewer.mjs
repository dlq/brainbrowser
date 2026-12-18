// SPDX-License-Identifier: AGPL-3.0-or-later
// See docs/guides/benchmark-viewer.md. Keep stdout machine-readable.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { cpus, release } from "node:os";
import { parseArgs } from "node:util";
import { createRequire } from "node:module";
import playwright from "playwright";
import { serveReview } from "./review-server.mjs";

const { values } = parseArgs({ options: {
  volume: { type: "boolean" },
  "large-series": { type: "boolean" },
  paged: { type: "boolean", default: false },
  overlay: { type: "boolean", default: false },
  cycles: { type: "string" },
  browser: { type: "string", default: process.env.BROWSER_ENGINE ?? "chromium" }
} });
const engine = values.browser;
assert.ok(["chromium", "webkit", "firefox"].includes(engine), "Unknown browser engine");
const viewport = { width: 1600, height: 900 };
const largeSeries = values["large-series"];
assert.ok(!values.volume || (!largeSeries && !values.paged), "--volume is a single sequential frame");
const dimensions = values.volume ? [256, 256, 256, 1] : largeSeries ? [128, 128, 64, 120] : [32, 40, 24, 8];
const cycles = values.cycles === undefined ? (values.volume || largeSeries ? 20 : 100) : Number(values.cycles);
assert.ok(Number.isSafeInteger(cycles) && cycles >= 20, "Use at least 20 measured cycles for p95");
const display = { layout: "three", cursor: false, window: [-10000, 10000],
  convention: "neurological", colorMap: "gray", zoom: 1 };
const chunkBytes = 256 * 1024;

// This entire function runs inside the isolated host page. Preserve the host's
// synthetic source between cycles, but never retain an old viewer or its DOM.
async function prepare({ dimensions: [nx, ny, nz, frames], display, chunkBytes, overlay, paged }) {
  const { createViewer } = await import("./lib/viewer/index.mjs");
  const geometry = overlay && await import("./lib/geometry/index.mjs");
  const check = (ok, reason) => { if (!ok) throw new Error(reason); };
  const now = () => performance.now();
  const raf = () => new Promise(resolve => requestAnimationFrame(resolve));
  const [i, j, k] = [nx / 4, ny / 4, nz / 2];
  const matrix = [[-1, 0, 0, 100], [0, 1, 0, -10], [0, 0, 1, -15]];
  const markerValue = t => 9200 + (frames === 120 ? -100 : 100) * t;
  const bytes = new Uint8Array(niftiFixture([nx, ny, nz], [1, 1, 1], frames, matrix,
    (x, y, z, t) => x === i && y === j && z === k ? markerValue(t) :
      (x + 13 * y + 59 * z + 1501 * t) % 18000 - 10000));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  const host = document.body.appendChild(document.createElement("section"));
  host.style.width = "1540px"; // Three native 512 px tiles and two 2 px gaps.
  const frameBytes = 2 * nx * ny * nz;
  const endOfFirstFrame = 352 + frameBytes;
  const options = paged ? { mode: "paged", chunkBytes, maxBytes: frameBytes + Math.min(frameBytes, chunkBytes) }
    : { mode: "sequential", chunkBytes, maxBytes: 256 * 1024 ** 2 };

  // Independent projection for these unit-spaced reflected volumes. The axial
  // marker is right of centre. It appears on the sagittal plane only after pick.
  const pixel = (index, extent, longest) =>
    Math.floor(256 + (extent / 2 - index - 0.5) * 448 / longest);
  const axial = [pixel(i, nx, ny), pixel(j, ny, ny)];
  const sagittal = [pixel(j, ny, ny), pixel(k, nz, ny)];
  async function verifyPixel(plane, [x, y], frame, marked = false) {
    await raf();
    await raf();
    const canvas = host.querySelector('canvas[data-plane="' + plane + '"]');
    const rgba = canvas.getContext("2d").getImageData(x, y, 1, 1).data;
    const gray = Math.round((10000 + markerValue(frame)) * 255 / 20000);
    const expected = marked ? [255, 0, 0, 255] : [gray, gray, gray, 255];
    check(rgba.join() === expected.join(), plane + " landmark " + rgba);
    if (marked && plane === "axial") {
      // The fixed opaque label hides any stale base frame at the landmark.
      const neighbour = canvas.getContext("2d").getImageData(pixel(i + 4, nx, ny), y, 1, 1).data;
      const level = Math.round(((i + 4 + 13 * j + 59 * k + 1501 * frame) % 18000) * 255 / 20000);
      check(neighbour.join() === [level, level, level, 255].join(), "Unmasked frame " + frame + " pixel " + neighbour);
    }
    return canvas;
  }

  // The coarse mask swaps the first two axes. Its one labelled voxel
  // corresponds to the same physical point as the reflected marker.
  const maskShape = [ny / 2, nx / 2, nz / 2];
  const affineMM = [[0,-2,0,100],[2,0,0,-10],[0,0,2,-15]];
  const cell = j / 2 + ny / 2 * (i / 2 + nx / 2 * (k / 2));
  function attach(viewer) {
    const labels = new Uint8Array(nx * ny * nz / 8);
    labels[cell] = 4;
    const image = geometry.createScalarImage({ dimensions: maskShape, affineMM, read: n => labels[n] });
    viewer.setOverlay({ image, source: { id: "mask", revision: "1" }, registration: "same-world",
      frame: 0, opacity: 1, style: { kind: "labels", color: [255,0,0] } });
  }

  window.startCycle = async probe => {
    const pending = new Set();
    const clock = {
      now,
      request(fn) {
        const id = requestAnimationFrame(() => { pending.delete(id); fn(); });
        pending.add(id);
        return id;
      },
      cancel(id) { pending.delete(id); cancelAnimationFrame(id); }
    };
    const ms = {};
    const mounted = now();
    const viewer = createViewer(host, { display, clock });
    ms.mount = now() - mounted;
    let liveReads = 0, bytesRead = 0, ranges = 0, nextOffset = 0;
    let limit = paged ? endOfFirstFrame : bytes.length;
    let started;
    const reading = new Promise(resolve => { started = resolve; });
    const stalled = viewer.load({
      size: bytes.length,
      read(offset, length, signal) {
        liveReads++;
        started();
        return new Promise((resolve, reject) => signal.addEventListener("abort", () => {
          liveReads--;
          reject(signal.reason);
        }, { once: true }));
      }
    }, options).catch(error => {
      check(error.name === "AbortError", "Unexpected cancellation failure");
      ms.abort = now() - request;
    });
    await reading;
    const request = now();
    viewer.on("header", () => { ms.header = now() - request; });
    viewer.on("preview", () => { ms.preview = now() - request; });
    const ready = await viewer.load({
      size: bytes.length,
      async read(offset, length, signal) {
        signal.throwIfAborted();
        check(offset === nextOffset && length > 0 && length <= chunkBytes && offset + length <= limit,
          "Unexpected range " + offset + " + " + length);
        if (!paged && offset === endOfFirstFrame) {
          const blocked = now();
          check(viewer.selection?.provisional, "Expected preview before tail");
          await verifyPixel("axial", axial, 0);
          ms.usable = now() - request;
          if (probe) await window.snapshot("preview");
          ms.tailHold = now() - blocked;
        }
        ranges++;
        bytesRead += length;
        nextOffset += length;
        if (bytesRead === 352) ms.headerRead = now() - request;
        if (bytesRead === endOfFirstFrame) ms.firstFrameRead = now() - request;
        return bytes.subarray(offset, nextOffset);
      }
    }, options);
    ms.ready = now() - request;
    await stalled;
    check(ms.abort !== undefined && !liveReads, "Provider failed to abort");
    check(ready.id === 2 && ready.frames === frames && !ready.provisional, "Stale load");
    const readyBytes = bytesRead;
    check(readyBytes === limit && ms.header !== undefined && ms.firstFrameRead !== undefined, "Missing frame");
    check(paged || frames === 1 ? ms.preview === undefined : ms.preview !== undefined && ms.usable !== undefined,
      "Unexpected preview lifecycle");
    const canvas = await verifyPixel("axial", axial, 0);
    if (paged || frames === 1) ms.usable = now() - request;
    if (overlay) {
      const start = now();
      attach(viewer);
      ms.overlay = now() - start;
      await verifyPixel("axial", axial, 0, true);
      ms.overlayVerified = now() - start;
    }
    const box = canvas.getBoundingClientRect();
    check(box.width === 512 && box.height === 512, "Unexpected tile scaling");
    let click, verified;
    canvas.addEventListener("click", () => {
      click = now();
      // Start in the page's event handler to exclude Playwright round trips.
      verified = verifyPixel("sagittal", sagittal, 0, overlay).then(() => { ms.pickVerified = now() - click; });
    }, { capture: true, once: true });
    const stop = viewer.on("selection", () => { ms.pick = now() - click; });
    window.finishCycle = async () => {
      window.finishCycle = null;
      stop();
      const hit = viewer.selection;
      if (overlay) check(hit.overlay?.value === 4, "Incorrect label");
      check(Number.isFinite(ms.pick) && hit.value === 9200 && hit.frame === 0 &&
        hit.storedVoxel.join() === [i, j, k].join() &&
        hit.worldMM.join() === [100 - i, j - 10, k - 15].join(), "Incorrect pointer pick");
      await verified;
      if (frames > 1) {
        async function seek(frame, expected) {
          if (paged) {
            nextOffset = 352 + frameBytes * frame;
            limit = nextOffset + frameBytes;
          }
          const start = now();
          await viewer.setFrame(frame);
          const selected = viewer.selection;
          check(nextOffset === limit && selected.frame === frame && selected.value === expected &&
            selected.storedVoxel.join() === hit.storedVoxel.join() && selected.worldMM.join() === hit.worldMM.join(),
            "Incorrect frame or selection after seek to " + frame);
          if (overlay) check(selected.overlay?.value === 4, "Lost the fixed frame overlay");
          await verifyPixel("axial", axial, frame, overlay);
          return now() - start;
        }
        ms.seekVerified = await seek(frames - 1, frames === 120 ? -2700 : 9900);
        if (probe) await window.snapshot("lastFrame");
        ms.returnVerified = await seek(0, 9200);
        check(bytesRead === readyBytes + (paged ? 2 * frameBytes : 0), "Unexpected seek traffic");
        viewer.play(5);
        check(viewer.playing && pending.size === 1, "Playback was not scheduled");
      }
      const disposal = now();
      viewer.dispose();
      ms.dispose = now() - disposal;
      viewer.dispose();
      check(viewer.disposed && !viewer.playing && !viewer.selection, "Session still active");
      const live = { reads: liveReads, playback: pending.size, elements: host.childElementCount };
      check(!Object.values(live).some(Boolean), "Resources still active " + JSON.stringify(live));
      return { ms, ranges, readyBytes, bytesRead, live };
    };
    return [box.left + axial[0], box.top + axial[1]];
  };
  return {
    bytes: bytes.length, sha256: Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join(""),
    matrix, marker: [i, j, k], deviceScale: devicePixelRatio, frameBytes, options,
    overlay: overlay ? { maskShape, affineMM, cell, label: 4, bytes: nx * ny * nz / 8 } : null
  };
}

function summary(samples) {
  assert.ok(samples.length >= 20);
  const result = {};
  for (const metric of Object.keys(samples[0].ms)) {
    const sorted = samples.map(s => s.ms[metric]).sort((a, b) => a - b);
    assert.ok(sorted.every(Number.isFinite), "Missing " + metric);
    const n = sorted.length;
    result[metric] = { n, median: (sorted[Math.floor((n - 1) / 2)] + sorted[Math.floor(n / 2)]) / 2,
      p95: sorted[Math.ceil(n * 0.95) - 1] };
  }
  return result;
}

const report = {
  started: new Date().toISOString(), engine, viewport, display, dimensions, cycles, chunkBytes,
  environment: { node: process.version, playwright: createRequire(import.meta.url)("playwright/package.json").version,
    os: process.platform, release: release(), arch: process.arch, cpu: cpus()[0]?.model },
  source: "In-memory ranges, uncompressed int16 NIfTI-1. Loopback scripts with no-store.",
  unavailable: ["Exact ArrayBuffer allocation", "Internal copies", "Peak between snapshots",
    "GPU frame time", "Screen scanout", "Header parse and decode completion"],
  memory: [], warmup: [], samples: [], failures: []
};

async function run(browser, url) {
  const page = await browser.newPage({ viewport, deviceScaleFactor: 1 });
  page.on("pageerror", error => report.failures.push(error.message));
  const modules = [];
  page.on("response", response => {
    if (response.request().resourceType() === "script") {
      modules.push(response.body().then(bytes =>
        [new URL(response.url()).pathname, createHash("sha256").update(bytes).digest("hex")]));
    }
  });
  await page.goto(url + "test-host/");
  await page.addScriptTag({ url: "/nifti1-fixture.js" });
  report.fixture = await page.evaluate(prepare, { dimensions, display, chunkBytes, overlay: values.overlay, paged: values.paged });
  report.buildSHA256 = createHash("sha256").update(JSON.stringify((await Promise.all(modules)).sort())).digest("hex");
  report.environment.browser = browser.version();
  const cdp = engine === "chromium" && await page.context().newCDPSession(page);
  if (cdp) {
    const info = await browser.newBrowserCDPSession();
    const { gpu } = await info.send("SystemInfo.getInfo");
    report.environment.gpu = { devices: gpu.devices, renderer: gpu.auxAttributes.glRenderer,
      canvas: gpu.featureStatus["2d_canvas"] ?? null };
    await info.detach();
  } else {
    report.unavailable.push("CDP heap, backing storage, DOM counters, driver and GPU");
  }

  async function snapshot(phase, cycle) {
    if (!cdp) return;
    // Use equivalent post-collection snapshots to separate the live scan
    // from uncollected buffers left by previous cycles.
    const collected = cycle === 0 || phase === "disposed" || phase === "sourceReleased";
    if (collected) await cdp.send("HeapProfiler.collectGarbage");
    const { usedSize, backingStorageSize } = await cdp.send("Runtime.getHeapUsage");
    const dom = await cdp.send("Memory.getDOMCounters");
    report.memory.push({ phase, cycle, collected, heapBytes: usedSize, backingBytes: backingStorageSize, ...dom });
  }
  // Use the last warmup for extra CDP calls, outside the measured runs.
  if (cdp) await page.exposeFunction("snapshot", phase => snapshot(phase, 0));
  async function measure(cycle) {
    const position = await page.evaluate(probe => window.startCycle(probe), !!cdp && cycle === 0);
    if (cycle % 10 === 0) await snapshot("loaded", cycle);
    await page.mouse.click(...position);
    const sample = await page.evaluate(() => window.finishCycle());
    sample.live.workers = page.workers().length;
    assert.equal(sample.live.workers, 0, "Workers after disposal");
    if (cycle % 10 === 0) await snapshot("disposed", cycle);
    assert.equal(report.failures.length, 0, "Browser exception");
    return sample;
  }
  // Bound a stalled provider or missing frame callback independently of the
  // measured latency. Playwright's usual action timeout excludes evaluate().
  for (let cycle = -3; cycle <= cycles; cycle++) {
    const timer = setTimeout(() => {
      report.failures.push("Cycle " + cycle + " stalled");
      void page.close();
    }, 60_000);
    try {
      const sample = await measure(cycle);
      if (cycle === -3) report.cold = sample;
      else (cycle <= 0 ? report.warmup : report.samples).push(sample);
    } finally {
      clearTimeout(timer);
    }
  }
  report.summaryMS = summary(report.samples);
  if (cdp) {
    const retained = report.memory.filter(sample => sample.phase === "disposed");
    await page.evaluate(() => { window.startCycle = null; });
    await snapshot("sourceReleased", cycles);
    report.retention = {};
    for (const key of ["heapBytes", "backingBytes", "nodes", "jsEventListeners"]) {
      report.retention[key] = {
        sampledPeak: Math.max(...report.memory.map(sample => sample[key])),
        postGCDelta: retained.at(-1)[key] - retained[0][key]
      };
    }
  }
}

const { server, url } = await serveReview();
let browser;
try {
  browser = await playwright[engine].launch();
  await run(browser, url);
} catch (error) {
  report.failures.push(error.message);
  process.exitCode = 1;
} finally {
  await browser?.close();
  server.closeAllConnections();
  server.close();
  console.log(JSON.stringify(report, null, 2));
}
