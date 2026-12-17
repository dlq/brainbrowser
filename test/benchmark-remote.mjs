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
  "verify-only": { type: "boolean" }
} });
const engine = values.browser;
assert.ok(["chromium", "webkit", "firefox"].includes(engine), "Unknown browser engine");
const dimensions = [32, 40, 24];
const matrix = [[-1, 0, 0, 100], [0, 1, 0, -10], [0, 0, 1, -15]];
const frameBytes = 32 * 40 * 24 * 2;
const network = { chunkBytes: 16384, delayMS: 8, holdGzipAt: 131072, cache: "no-store" };
const hash = data => createHash("sha256").update(data).digest("hex");
let seed = 7;
const raw = Buffer.from(niftiFixture(dimensions, [1, 1, 1], 8, matrix, (x, y, z, t) => {
  seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
  return x === 8 && y === 10 && z === 12 ? 1700 + 300 * t : seed >>> 22;
}));
const gzip = gzipSync(raw);
const corrupt = Buffer.from(gzip);
corrupt[corrupt.length - 8] ^= 1; // CRC32
const fixture = { dimensions, matrix, frames: 8, frameBytes, size: raw.length, gzipSize: gzip.length,
  sha256: hash(raw), gzipSHA256: hash(gzip), etag: '"' + hash(raw) + '"' };
const report = {
  status: "failed", started: new Date().toISOString(), fixture, network, viewport: { width: 1600, height: 900 },
  environment: { engine, node: process.version, os: process.platform, release: release(), arch: process.arch,
    cpu: cpus()[0]?.model, playwright: createRequire(import.meta.url)("playwright/package.json").version },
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
    assert.ok(start < end && end <= raw.length && end - start <= 65536);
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
  for (let offset = start; offset < end; offset += network.chunkBytes) {
    await delay(network.delayMS);
    if (response.destroyed) return;
    const part = bytes.subarray(offset, Math.min(end, offset + network.chunkBytes));
    response.write(part);
    record.sent += part.length;
    const stalled = mode === "paged" && start === 352 + 6 * frameBytes && record.sent === network.chunkBytes;
    if (stalled || (mode === "gzip" && record.sent === network.holdGzipAt)) {
      current.blocked.resolve();
      await Promise.race([current.release.promise, current.closed.promise]);
      if (response.destroyed) return;
    }
  }
  response.end();
}

// Runs entirely in the browser. The only host bindings are the physical mouse
// click and the two loopback response gates, outside the viewer package.
async function prepare(fixture) {
  const { createViewer } = await import("/viewer/index.mjs");
  const { createSnapshotReader } = await import("/geometry/index.mjs");
  const host = document.body.appendChild(document.createElement("main"));
  host.style.width = "1540px";
  const check = (ok, reason) => { if (!ok) throw new Error(reason); };
  const now = () => performance.now();
  const raf = () => new Promise(resolve => requestAnimationFrame(resolve));
  const display = { layout: "three", cursor: false, window: [0, 4096] };
  const longTasks = [];
  const observer = PerformanceObserver.supportedEntryTypes.includes("longtask") ?
    new PerformanceObserver(entries => longTasks.push(...entries.getEntries())) : null;
  observer?.observe({ type: "longtask" });
  // i=8 projects to the right of centre on this reflected neurological view.
  function raster(frame, picked) {
    const gray = Math.round((1700 + 300 * frame) * 255 / 4096);
    const tiles = host.querySelectorAll("canvas");
    check(tiles.length === 3 && tiles[0].width === 512, "Missing slice raster");
    for (const [canvas, x, y] of picked ? [[tiles[0], 340, 362], [tiles[2], 362, 250]] : [[tiles[0], 340, 362]]) {
      const pixel = canvas.getContext("2d").getImageData(x, y, 1, 1).data;
      check(pixel.join() === [gray, gray, gray, 255].join(), "Frame " + frame + " pixel " + pixel);
    }
    return tiles[0];
  }
  function marker(viewer, frame) {
    const point = viewer.selection;
    check(point?.frame === frame && point.value === 1700 + 300 * frame &&
      point.storedVoxel.join() === "8,10,12" && point.worldMM.join() === "92,0,-3", "Wrong landmark");
    raster(frame, true);
  }
  async function play(viewer, fps) {
    const frames = [];
    const completed = Promise.withResolvers();
    viewer.on("error", e => completed.reject(e.cause));
    let previous = 0, lastTime = 0;
    viewer.on("selection", ({ frame }) => {
      const selectedMS = now() - start;
      requestAnimationFrame(() => {
        try {
          check(frame > previous && frame <= 7, "Out-of-order playback");
          marker(viewer, frame);
          const verifiedMS = now() - start;
          frames.push({ frame, selectedMS, verifiedMS, intervalMS: verifiedMS - lastTime,
            lagMS: verifiedMS - 1000 * frame / fps, dropped: frame - previous - 1 });
          previous = frame;
          lastTime = verifiedMS;
          if (frame === 7) completed.resolve();
        } catch (error) { completed.reject(error); }
      });
    });
    const start = now();
    viewer.play(fps);
    await completed.promise;
    check(!viewer.playing, "Playback did not stop");
    return frames;
  }

  window.runTrial = async ({ path, mode, gzip, fps }) => {
    const reader = createSnapshotReader({ size: fixture.size, etag: fixture.etag,
      request: (headers, signal) => fetch(path, { headers, signal }) });
    if (mode === "integrity") {
      const bytes = gzip ? new Uint8Array(await (await fetch(path)).arrayBuffer()) : new Uint8Array(fixture.size);
      if (!gzip) for (let i = 0; i < bytes.length; i += 65536) {
        bytes.set(await reader.read(i, Math.min(65536, bytes.length - i), new AbortController().signal), i);
      }
      const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
      check(Array.from(digest, b => b.toString(16).padStart(2, "0")).join("") ===
        (gzip ? fixture.gzipSHA256 : fixture.sha256), "Wire payload digest");
      return { verifiedBytes: bytes.length };
    }
    const viewer = createViewer(host, { display });
    const ms = {};
    const preview = Promise.withResolvers();
    let ready = false;
    longTasks.length = 0;
    const start = now();
    viewer.on("header", info => {
      check(info.frames === 8 && info.totalBytes === fixture.size, "Unexpected header");
      ms.header = now() - start;
    });
    viewer.on("preview", () => { ms.preview = now() - start; preview.resolve(); });
    viewer.on("ready", () => { ms.ready = now() - start; ready = true; });
    try {
      const loaded = gzip ? viewer.load((await fetch(path)).body, {
        compression: "gzip", chunkBytes: 65536, maxBytes: 1048576, maxCompressedBytes: fixture.gzipSize
      }) : viewer.load(reader, { mode: "paged", chunkBytes: 65536, maxBytes: 2 * fixture.frameBytes });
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
      await window.clickAt(box.left + 340, box.top + 362);
      await raf();
      marker(viewer, 0);
      ms.click = now() - click;
      if (gzip) {
        await window.waitBlocked();
        check(!ready && viewer.selection.provisional, "Tail released too soon");
        marker(viewer, 0);
        ms.release = now() - start;
        await window.releaseTail();
        await loaded;
        marker(viewer, 0);
      }
      check(ready && ms.header !== undefined && Number.isFinite(ms.click), "Missing load milestones");
      let playback;
      if (mode === "playback") {
        playback = await play(viewer, fps);
      } else {
        const seek = now();
        await viewer.setFrame(7);
        await raf();
        marker(viewer, 7);
        ms.seek = now() - seek;
        if (!gzip) {
          const interrupted = viewer.setFrame(6).then(() => null, error => error.name);
          await window.waitBlocked();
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
      return { ms, playback, longTasksMS };
    } finally {
      viewer.dispose();
      check(!host.firstChild, "Viewer survived disposal");
    }
  };
  return { display, deviceScale: devicePixelRatio, longTasks: !!observer };
}

function distribution(times) {
  assert.ok(times.every(Number.isFinite));
  const sorted = times.toSorted((a, b) => a - b), n = sorted.length;
  return { n, median: (sorted[Math.floor(n / 2)] + sorted[Math.floor((n - 1) / 2)]) / 2,
    p95: n >= 20 ? sorted[Math.ceil(n * 0.95) - 1] : null };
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
  await page.goto(url);
  report.settings = await page.evaluate(prepare, fixture);
  report.buildSHA256 = hash(JSON.stringify([...modules].sort()));
  let id = 0;
  async function measure(mode, compressed, fps) {
    const request = { path: "/trial/" + (++id), mode, gzip: compressed, fps };
    const requests = [];
    trial = { ...request, requests, blocked: Promise.withResolvers(), release: Promise.withResolvers(),
      closed: Promise.withResolvers() };
    const timer = setTimeout(() => {
      report.failures.push("Stalled " + mode + " trial " + id);
      void page.close();
    }, 20000);
    try {
      const result = await page.evaluate(args => window.runTrial(args), request);
      if (mode === "paged") {
        await Promise.race([trial.closed.promise, delay(2000, null, { ref: false })]);
        assert.deepEqual(requests.map(r => r.start), [0, 352, 352 + 7 * frameBytes, 352 + 6 * frameBytes, 352 + frameBytes]);
        assert.ok(requests[3].cancelled && requests[3].sent === network.chunkBytes, "HTTP abort unobserved");
      }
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
    ["corrupt", true], ["paged", false], ["gzip", true]]) {
    report.correctness[mode + (mode === "integrity" && compressed ? "Gzip" : "")] = await measure(mode, compressed);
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
    for (let i = 0; i < 3; i++) runs.push(await measure("playback", false, fps));
    const frames = runs.flatMap(r => r.playback);
    const durationMS = runs.reduce((total, r) => total + r.playback.at(-1).verifiedMS, 0);
    report.playback.push({ fps, runs, dropped: 21 - frames.length, deliveredFPS: frames.length * 1000 / durationMS,
      lagMS: distribution(frames.map(f => f.lagMS)), intervalMS: distribution(frames.map(f => f.intervalMS)) });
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
