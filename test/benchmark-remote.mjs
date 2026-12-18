// SPDX-License-Identifier: AGPL-3.0-or-later
// Opt-in, synthetic loopback experiment. See docs/guides/benchmark-remote.md.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { cpus, release } from "node:os";
import { setTimeout as delay } from "node:timers/promises";
import { parseArgs } from "node:util";
import { gzipSync } from "node:zlib";
import playwright from "playwright";
import niftiFixture from "./nifti1-fixture.js";

const { values } = parseArgs({ options: {
  browser: { type: "string", default: process.env.BROWSER_ENGINE ?? "chromium" },
  "large-series": { type: "boolean", default: false },
  "verify-only": { type: "boolean" }
} });
const engine = values.browser;
assert.ok(["chromium", "webkit", "firefox"].includes(engine), "Unknown browser engine");
const large = values["large-series"];
const dimensions = large ? [128, 128, 64] : [32, 40, 24];
const frames = large ? 120 : 8;
const matrix = [[-1, 0, 0, 100], [0, 1, 0, -10], [0, 0, 1, -15]];
const frameBytes = dimensions.reduce((bytes, n) => bytes * n, 2);
const rangeBytes = large ? 262144 : 65536;
const network = { chunkBytes: large ? 65536 : 16384, delayMS: large ? 2 : 8,
  holdGzipAt: 131072, slowFrameMS: 350, cache: "no-store" };
const hash = data => createHash("sha256").update(data).digest("hex");
let seed = 7;
const raw = Buffer.from(niftiFixture(dimensions, [1, 1, 1], frames, matrix, (x, y, z, t) => {
  if (large) return x === 32 && y === 32 && z === 32 ? 9200 - t * 100 :
    (x + 13 * y + 59 * z + 1501 * t) % 18000 - 10000;
  seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
  return x === 8 && y === 10 && z === 12 ? 1700 + 300 * t : seed >>> 22;
}));
const gzip = gzipSync(raw);
const corrupt = Buffer.from(gzip);
corrupt[corrupt.length - 8] ^= 1; // CRC32
const sha256 = hash(raw);
// Match the in-memory benchmark exactly. Hash each HTTP range independently
// so the integrity pass never needs a full source array in the browser.
if (large) assert.equal(sha256, "0905bc4f9ac97cc5847744add825a7496e9d91a15369fd84eeb03fcebf2bcbf9");
const blocks = createHash("sha256");
for (let start = 0; start < raw.length; start += rangeBytes) {
  blocks.update(createHash("sha256").update(raw.subarray(start, start + rangeBytes)).digest());
}
const fixture = { dimensions, matrix, frames, frameBytes, rangeBytes, size: raw.length, gzipSize: gzip.length,
  sha256, rangeSHA256: blocks.digest("hex"), gzipSHA256: hash(gzip), etag: '"' + sha256 + '"' };
const frameOffset = frame => 352 + frame * frameBytes;
// Interrupt frame N-2 after half the cache has been evicted in a large scan.
const stallAt = frameOffset(frames - 2) + Math.floor(frameBytes / (2 * rangeBytes)) * rangeBytes;
const report = {
  status: "failed", started: new Date().toISOString(), fixture, network, viewport: { width: 1600, height: 900 },
  environment: { engine, node: process.version, os: process.platform, release: release(), arch: process.arch,
    cpu: cpus()[0]?.model, playwright: createRequire(import.meta.url)("playwright/package.json").version },
  unavailable: ["copyCount", "peakHeapBytes", "peakBackingBytes", "gpuFrameMS", "textureBytes",
    "presentationMS", "liveWorkers", "activeCallbacks"],
  correctness: {}, samples: { paged: [], gzip: [] }, playback: [], failures: []
};

// One isolated case at a time. A response parked at a gate can end only when
// pixel verification releases it or the browser closes its cancelled request.
let trial;
const modules = new Map();
async function serve(request, response) {
  const path = request.url;
  response.setHeader("Cache-Control", network.cache);
  if (path === "/") {
    response.writeHead(200, { "Content-Type": "text/html", "Content-Security-Policy": "default-src 'self'" });
    return response.end("<!doctype html><title>Remote viewer benchmark</title><body>");
  }
  if (/^\/(viewer|geometry)\/[a-z0-9-]+\.mjs$/.test(path)) {
    const js = await readFile(new URL("../build" + path, import.meta.url));
    modules.set(path, hash(js));
    response.writeHead(200, { "Content-Type": "text/javascript" });
    return response.end(js);
  }
  if (!trial || path !== trial.path || request.method !== "GET") return response.writeHead(404).end();
  const current = trial;
  const { mode, requests } = current;
  const ranged = !current.gzip;
  const bytes = ranged ? raw : mode === "corrupt" ? corrupt : gzip;
  let start = 0, end = bytes.length;
  if (ranged) {
    assert.equal(request.headers["if-match"], fixture.etag);
    const range = /^bytes=(\d+)-(\d+)$/.exec(request.headers.range);
    assert.ok(range, "Missing explicit snapshot range");
    start = Number(range[1]);
    end = Number(range[2]) + 1;
    assert.ok(start < end && end <= raw.length && end - start <= rangeBytes);
    response.setHeader("Content-Range", "bytes " + start + "-" + (end - 1) + "/" + raw.length);
    response.setHeader("Content-Length", end - start);
    response.setHeader("ETag", mode === "revision" && start > 0 ? '"changed"' : fixture.etag);
  }
  const record = { start, requested: end - start, sent: 0, cancelled: false };
  requests.push(record);
  response.on("close", () => {
    record.cancelled = !response.writableFinished;
    if (record.cancelled) current.closed.resolve();
  });
  response.writeHead(ranged ? 206 : 200, { "Content-Type": ranged ? "application/octet-stream" : "application/gzip" });
  // Make frame one miss several 10 fps deadlines, even on a fast machine.
  if (mode === "everyFrame" && start === frameOffset(1)) await delay(network.slowFrameMS);
  // Hold the second nonresident scalar halfway through its int16 value.
  // A retry must issue a fresh request and never splice in a stale byte.
  if (mode === "trace" && record.requested === 2 && requests.filter(r => r.requested === 2).length === 2) {
    response.write(Uint8Array.of(raw[start] ^ 255));
    record.sent = 1;
    current.blocked.resolve();
    await Promise.race([current.release.promise, current.closed.promise]);
    return response.destroy();
  }
  for (let offset = start; offset < end; offset += network.chunkBytes) {
    await delay(network.delayMS);
    if (response.destroyed) return;
    const part = bytes.subarray(offset, Math.min(end, offset + network.chunkBytes));
    response.write(part);
    record.sent += part.length;
    const stalled = mode === "paged" && start === stallAt && record.sent === network.chunkBytes;
    if (stalled || ((mode === "gzip" || mode === "abort") && record.sent === network.holdGzipAt)) {
      current.blocked.resolve();
      await Promise.race([current.release.promise, current.closed.promise]);
      if (response.destroyed) return;
    }
  }
  response.end();
}

// Runs in the browser. Playwright supplies the mouse click, loopback
// response gates and optional out-of-band memory probes.
async function prepare(fixture) {
  const { createViewer } = await import("/viewer/index.mjs");
  const { createSnapshotReader } = await import("/geometry/index.mjs");
  const host = document.body.appendChild(document.createElement("main"));
  host.style.width = "1540px";
  const check = (ok, reason) => { if (!ok) throw new Error(reason); };
  const now = () => performance.now();
  const raf = () => new Promise(resolve => requestAnimationFrame(resolve));
  const { frames: count, frameBytes, rangeBytes } = fixture;
  const large = count === 120;
  const last = count - 1;
  const display = { layout: "three", cursor: false, window: large ? [-10000, 10000] : [0, 4096] };
  const paged = { mode: "paged", chunkBytes: rangeBytes, maxBytes: frameBytes + Math.min(rangeBytes, frameBytes) };
  const compressed = { compression: "gzip", chunkBytes: rangeBytes,
    maxBytes: large ? 256 * 1024 ** 2 : 1048576, maxCompressedBytes: fixture.gzipSize };
  const longTasks = [];
  const observer = PerformanceObserver.supportedEntryTypes.includes("longtask") ?
    new PerformanceObserver(entries => longTasks.push(...entries.getEntries())) : null;
  observer?.observe({ type: "longtask" });
  // Independent centre projections in a 448-pixel field inside each 512-pixel tile.
  const axial = large ? [366, 366] : [340, 362];
  const sagittal = large ? [366, 254] : [362, 250];
  const intensity = frame => large ? 9200 - 100 * frame : 1700 + 300 * frame;
  function raster(frame, picked) {
    const [lo, hi] = display.window;
    const gray = Math.round((intensity(frame) - lo) * 255 / (hi - lo));
    const tiles = host.querySelectorAll("canvas");
    check(tiles.length === 3 && tiles[0].width === 512, "Missing slice raster");
    const checks = [[tiles[0], ...axial]];
    if (picked) checks.push([tiles[2], ...sagittal]);
    for (const [canvas, x, y] of checks) {
      const pixel = canvas.getContext("2d").getImageData(x, y, 1, 1).data;
      check(pixel.join() === [gray, gray, gray, 255].join(), "Frame " + frame + " pixel " + pixel);
    }
    return tiles[0];
  }
  function marker(viewer, frame) {
    const point = viewer.selection;
    check(point?.frame === frame && point.value === intensity(frame) &&
      point.storedVoxel.join() === (large ? "32,32,32" : "8,10,12") &&
      point.worldMM.join() === (large ? "68,22,17" : "92,0,-3"), "Wrong landmark");
    raster(frame, true);
  }
  async function play(viewer, fps, everyFrame) {
    const frames = [];
    const completed = Promise.withResolvers();
    viewer.on("error", e => completed.reject(e.cause));
    let previous = 0, lastTime = 0;
    viewer.on("selection", ({ frame }) => {
      const selectedMS = now() - start;
      requestAnimationFrame(() => {
        try {
          check(frame > previous && frame <= last, "Out-of-order playback");
          if (everyFrame) check(frame === previous + 1, "Skipped a frame during sequential review");
          marker(viewer, frame);
          const verifiedMS = now() - start;
          frames.push({ frame, selectedMS, verifiedMS, intervalMS: verifiedMS - lastTime,
            lagMS: verifiedMS - 1000 * frame / fps, dropped: frame - previous - 1 });
          previous = frame;
          lastTime = verifiedMS;
          if (frame === last) completed.resolve();
        } catch (error) { completed.reject(error); }
      });
    });
    const start = now();
    viewer.play(fps, everyFrame ? "every-frame" : "elapsed");
    await completed.promise;
    check(!viewer.playing, "Playback did not stop");
    return frames;
  }

  window.runTrial = async ({ path, mode, gzip, fps, probe }) => {
    const reader = createSnapshotReader({ size: fixture.size, etag: fixture.etag,
      request: (headers, signal) => fetch(path, { headers, signal }) });
    if (mode === "integrity") {
      const digest = bytes => crypto.subtle.digest("SHA-256", bytes);
      const hash = gzip ? await digest(await (await fetch(path)).arrayBuffer()) : await hashRanges();
      async function hashRanges() {
        const hashes = new Uint8Array(32 * Math.ceil(fixture.size / rangeBytes));
        const { signal } = new AbortController();
        for (let i = 0; i < fixture.size; i += rangeBytes) {
          const bytes = await reader.read(i, Math.min(rangeBytes, fixture.size - i), signal);
          hashes.set(new Uint8Array(await digest(bytes)), i / rangeBytes * 32);
        }
        return digest(hashes);
      }
      check(Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, "0")).join("") ===
        (gzip ? fixture.gzipSHA256 : fixture.rangeSHA256), "Wire payload digest");
      return { verifiedBytes: gzip ? fixture.gzipSize : fixture.size };
    }
    const viewer = createViewer(host, { display });
    const ms = {};
    function dispose() {
      const before = now();
      viewer.dispose();
      ms.dispose = now() - before;
      check(!host.firstChild && !viewer.selection, "Viewer survived disposal");
    }
    const preview = Promise.withResolvers();
    let ready = false;
    longTasks.length = 0;
    const start = now();
    viewer.on("header", info => {
      check(info.frames === count && info.totalBytes === fixture.size, "Unexpected header");
      ms.header = now() - start;
    });
    viewer.on("preview", () => { ms.preview = now() - start; preview.resolve(); });
    viewer.on("ready", () => { ms.ready = now() - start; ready = true; });
    try {
      const loaded = gzip ? viewer.load(async signal => {
        const response = await fetch(path, { signal });
        check(response.ok && response.body, "Missing HTTP body");
        return response.body;
      }, compressed) : viewer.load(reader, paged);
      if (mode === "revision" || mode === "corrupt") {
        const failure = await loaded.then(() => null, e => e.name);
        check(ms.header !== undefined && (!gzip || ms.preview !== undefined), "Invalid fixture failed too early");
        check(failure && !ready && !viewer.selection && !host.querySelector("canvas"), "Invalid input accepted");
        return { rejected: failure, hadPreview: ms.preview !== undefined };
      }
      if (gzip) {
        await Promise.race([preview.promise, loaded]);
        check(!ready && viewer.selection?.provisional, "No live preview");
      } else await loaded;
      await raf();
      await raf();
      const canvas = raster(0, false);
      ms.visible = now() - start;
      const box = canvas.getBoundingClientRect();
      check(box.width === 512 && box.height === 512, "Unexpected tile size");
      let click;
      canvas.addEventListener("click", () => { click = now(); }, { once: true });
      await window.clickAt(box.left + axial[0], box.top + axial[1]);
      await raf();
      marker(viewer, 0);
      ms.click = now() - click;
      if (gzip) {
        await window.waitBlocked();
        check(!ready && viewer.selection.provisional, "Tail released too soon");
        marker(viewer, 0);
        if (probe) await window.snapshot("preview");
        if (mode === "abort") {
          const cancel = now();
          dispose();
          const failure = await loaded.then(() => null, error => error.name);
          check(failure === "AbortError" && !ready, "Aborted preview survived");
          return { rejected: failure, ms: { ...ms, cancel: now() - cancel } };
        }
        ms.release = now() - start;
        await window.releaseTail();
        await loaded;
        marker(viewer, 0);
      }
      check(ready && ms.header !== undefined && Number.isFinite(ms.click), "Missing load milestones");
      if (probe) await window.snapshot("loaded");
      let playback, trace;
      if (mode === "playback" || mode === "everyFrame") {
        playback = await play(viewer, fps, mode === "everyFrame");
      } else if (mode === "trace") {
        const pending = viewer.sampleSeries({ maxSamples: 4 });
        await Promise.race([window.waitBlocked(), pending.then(() => { throw Error("Trace finished before seek"); })]);
        marker(viewer, 0);
        const seek = now();
        await viewer.setFrame(last);
        await raf();
        marker(viewer, last);
        ms.seek = now() - seek;
        trace = await pending;
        const expected = large ? [0, 40, 79, 119] : [0, 2, 5, 7];
        check(trace.length === expected.length && trace.every(({ frame, value }, i) =>
          frame === expected[i] && value === intensity(frame)), "Wrong trace after interrupted scalar");
      } else {
        const seek = now();
        await viewer.setFrame(last);
        await raf();
        marker(viewer, last);
        ms.seek = now() - seek;
        if (probe) await window.snapshot("last");
        if (!gzip) {
          const interrupted = viewer.setFrame(last - 1).then(() => null, error => error.name);
          await window.waitBlocked();
          marker(viewer, last);
          if (probe) await window.snapshot("interrupted");
          const cancel = now();
          const replacement = viewer.setFrame(1);
          check(await interrupted === "AbortError", "Superseded range survived");
          ms.cancel = now() - cancel;
          await replacement;
          await raf();
          marker(viewer, 1);
          ms.replace = now() - cancel;
        }
      }
      const longTasksMS = observer ? [...longTasks, ...observer.takeRecords()]
        .filter(e => e.startTime >= start).map(e => e.duration) : null;
      return { ms, playback, trace, longTasksMS };
    } finally {
      if (ms.dispose === undefined) dispose();
    }
  };
  return { display, paged, compressed, deviceScale: devicePixelRatio, longTasks: !!observer };
}

function distribution(times) {
  assert.ok(times.every(Number.isFinite));
  const sorted = times.toSorted((a, b) => a - b), n = sorted.length;
  return { n, median: (sorted[Math.floor(n / 2)] + sorted[Math.floor((n - 1) / 2)]) / 2,
    p95: n >= 20 ? sorted[Math.ceil(n * 0.95) - 1] : null };
}

function verifyRanges(requests) {
  const expected = [0];
  for (const index of [0, frames - 1, frames - 2, 1]) {
    for (let offset = frameOffset(index); offset < frameOffset(index + 1); offset += rangeBytes) {
      expected.push(offset);
      if (offset === stallAt) break;
    }
  }
  assert.deepEqual(requests.map(r => r.start), expected);
  const stopped = requests.find(r => r.start === stallAt);
  assert.ok(stopped.cancelled && stopped.sent === network.chunkBytes, "HTTP abort unobserved");
  assert.equal(requests.filter(r => r.cancelled).length, 1);
  assert.equal(requests.reduce((n, r) => n + r.sent, 0),
    352 + 3 * frameBytes + (stallAt - frameOffset(frames - 2)) + network.chunkBytes);
}

function verifyTrace(requests) {
  const [nx, ny] = dimensions;
  const [x,y,z] = large ? [32,32,32] : [8,10,12];
  const scalar = frame => frameOffset(frame) + 2 * (x + nx * (y + ny * z));
  const [first, second] = large ? [40,79] : [2,5];
  const pages = frame => Array.from({ length: Math.ceil(frameBytes / rangeBytes) },
    (_, i) => frameOffset(frame) + i * rangeBytes);
  assert.deepEqual(requests.map(r => r.start),
    [0, ...pages(0), scalar(first), scalar(second), ...pages(frames - 1), scalar(second)]);
  assert.deepEqual(requests.filter(r => r.requested === 2).map(r => [r.sent, r.cancelled]),
    [[2, false], [1, true], [2, false]]);
  assert.equal(requests.reduce((sum, r) => sum + r.sent, 0), 352 + 2 * frameBytes + 5);
}

async function run(browser, url) {
  const page = await browser.newPage({ viewport: report.viewport, deviceScaleFactor: 1 });
  report.environment.browser = browser.version();
  if (engine === "chromium") {
    const info = await browser.newBrowserCDPSession();
    const { gpu } = await info.send("SystemInfo.getInfo");
    report.environment.graphics = { devices: gpu.devices, canvas: gpu.featureStatus["2d_canvas"] ?? null };
    await info.detach();
  } else report.environment.graphics = null;
  page.on("pageerror", error => report.failures.push(error.message));
  await page.exposeFunction("clickAt", (x, y) => page.mouse.click(x, y));
  await page.exposeFunction("waitBlocked", () => trial.blocked.promise);
  await page.exposeFunction("releaseTail", () => trial.release.resolve());
  // Only probe the opt-in large correctness runs. Never include forced GC in
  // timed samples. The host source lives in the server, outside this page.
  const cdp = large && engine === "chromium" && await page.context().newCDPSession(page);
  report.memory = cdp ? [] : null;
  if (!cdp) report.unavailable.push("memory");
  if (!report.environment.graphics) report.unavailable.push("graphics");
  async function snapshot(phase) {
    await cdp.send("HeapProfiler.collectGarbage");
    const { usedSize, backingStorageSize } = await cdp.send("Runtime.getHeapUsage");
    const dom = await cdp.send("Memory.getDOMCounters");
    report.memory.push({ mode: trial.mode, phase, heapBytes: usedSize, backingBytes: backingStorageSize, ...dom });
  }
  if (cdp) await page.exposeFunction("snapshot", snapshot);
  await page.goto(url);
  report.settings = await page.evaluate(prepare, fixture);
  if (!report.settings.longTasks) report.unavailable.push("longTasksMS");
  report.buildSHA256 = hash(JSON.stringify([...modules].sort()));
  let id = 0;
  async function measure(mode, compressed, fps, probe = false) {
    const request = { path: "/trial/" + (++id), mode, gzip: compressed, fps, probe };
    const requests = [];
    trial = { ...request, requests, blocked: Promise.withResolvers(), release: Promise.withResolvers(),
      closed: Promise.withResolvers() };
    const timer = setTimeout(() => {
      report.failures.push("Stalled " + mode + " trial " + id);
      void page.close();
    }, (large ? 60000 : 20000) + (fps ? 1000 * frames / fps : 0));
    try {
      if (probe) await snapshot("start");
      const result = await page.evaluate(args => window.runTrial(args), request);
      if (result.ms) assert.ok(Number.isFinite(result.ms.dispose) && result.ms.dispose >= 0, "Missing disposal time");
      if (mode === "paged" || mode === "abort" || mode === "trace") {
        await Promise.race([trial.closed.promise, delay(5000, null, { ref: false })]);
        if (mode === "paged") verifyRanges(requests);
        else if (mode === "trace") verifyTrace(requests);
        else assert.ok(requests[0]?.cancelled && requests[0].sent === network.holdGzipAt, "Gzip response still open");
      }
      if (probe) await snapshot("disposed");
      if (compressed) assert.equal(requests.length, 1, "Expected one gzip response");
      if (mode !== "revision" && mode !== "corrupt") {
        assert.ok(requests.every(r => r.cancelled || r.sent === r.requested));
      }
      assert.equal(report.failures.length, 0, "Browser or server failure");
      return { ...result, requests, sent: requests.reduce((n, item) => n + item.sent, 0) };
    } finally {
      trial.release.resolve();
      clearTimeout(timer);
    }
  }
  for (const [mode, compressed] of [["integrity", false], ["integrity", true], ["revision", false],
    ["corrupt", true], ["abort", true], ["paged", false], ["gzip", true], ["trace", false]]) {
    const probe = !!cdp && ["abort", "paged", "gzip"].includes(mode);
    report.correctness[mode + (mode === "integrity" && compressed ? "Gzip" : "")] =
      await measure(mode, compressed, undefined, probe);
  }
  const sequential = report.correctness.everyFrame = await measure("everyFrame", false, 10);
  assert.equal(sequential.playback.length, frames - 1);
  assert.ok(sequential.playback[0].selectedMS >= network.slowFrameMS);
  assert.equal(sequential.sent, fixture.size);
  let offset = 0;
  for (const range of sequential.requests) {
    assert.equal(range.start, offset);
    offset += range.sent;
  }
  if (values["verify-only"]) return;
  for (let i = 0; i < 20; i++) {
    for (const mode of i % 2 ? ["gzip", "paged"] : ["paged", "gzip"]) {
      report.samples[mode].push(await measure(mode, mode === "gzip"));
    }
  }
  report.summaryMS = Object.fromEntries(Object.entries(report.samples).map(([mode, runs]) => [mode,
    Object.fromEntries(Object.keys(runs[0].ms).map(key => [key, distribution(runs.map(r => r.ms[key]))]))]));
  for (const fps of [1, 2, 5, 10]) {
    const runs = [];
    for (let i = 0; i < (large ? 1 : 3); i++) runs.push(await measure("playback", false, fps));
    const advances = runs.flatMap(r => r.playback);
    const durationMS = runs.reduce((total, r) => total + r.playback.at(-1).verifiedMS, 0);
    report.playback.push({ fps, runs, dropped: runs.length * (frames - 1) - advances.length,
      deliveredFPS: advances.length * 1000 / durationMS, lagMS: distribution(advances.map(f => f.lagMS)),
      intervalMS: distribution(advances.map(f => f.intervalMS)) });
  }
}

const server = createServer((req, res) => serve(req, res).catch(error => {
  report.failures.push(error.message);
  res.destroy();
}));
server.listen(0, "127.0.0.1");
await once(server, "listening");
let browser;
try {
  browser = await playwright[engine].launch();
  await run(browser, "http://127.0.0.1:" + server.address().port + "/");
  report.status = "verified";
} catch (error) {
  report.failures.push(error.message);
  process.exitCode = 1;
} finally {
  await browser?.close();
  server.closeAllConnections();
  server.close();
  console.log(JSON.stringify(report, null, 2));
}
