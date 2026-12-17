// SPDX-License-Identifier: AGPL-3.0-or-later
// Opt in with --download. This is a live HTTPS measurement, separate from
// the repeatable, throttled loopback benchmark and the default test suite.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import playwright from "playwright";
import { serveReview } from "../review-server.mjs";

assert.deepEqual(process.argv.slice(2), ["--download"], "Pass --download to stream the public CC0 series");
const engine = process.env.BROWSER_ENGINE ?? "chromium";
assert.ok(["chromium", "webkit", "firefox"].includes(engine));
const source = "https://raw.githubusercontent.com/dfsp-spirit/sub-01/" +
  "165428dea0eae88536063894af68686bea686c1c/bids/sub-01/dwi/sub-01_dwi.nii.gz";
const compressed = 63083964;
const loaded = new Map();
const { server, url } = await serveReview();
let browser;

// Called in a fresh browser context. Keep only one 1 MiB hash buffer and
// 61 digests for integrity checking, never a second copy of the response.
async function trial({ source, compressed, interrupt }) {
  const { createViewer } = await import("/viewer/index.mjs");
  const check = (ok, reason) => { if (!ok) throw Error(reason); };
  const host = document.querySelector("main");
  const viewer = createViewer(host, { display: { layout: "axial", cursor: false, window: [0,255] } });
  const block = new Uint8Array(1024 ** 2);
  const digest = async data => new Uint8Array(await crypto.subtle.digest("SHA-256", data));
  const hex = bytes => [...bytes].map(b => b.toString(16).padStart(2, "0")).join("");
  const hashes = [];
  const stop = new AbortController();
  const signal = AbortSignal.any([stop.signal, AbortSignal.timeout(90000)]);
  const start = performance.now();
  const ms = () => performance.now() - start;
  const record = { interrupt, bytes: 0 };
  let offset = 0;
  const monitor = new TransformStream({
    async transform(chunk, controller) {
      check(chunk.length <= compressed - record.bytes, "Excess compressed data");
      record.bytes += chunk.length;
      if (!interrupt) {
        for (let i = 0; i < chunk.length;) {
          const n = Math.min(chunk.length - i, block.length - offset);
          block.set(chunk.subarray(i, i+n), offset);
          i += n;
          offset += n;
          if (offset === block.length) {
            hashes.push(...await digest(block));
            offset = 0;
          }
        }
      }
      controller.enqueue(chunk);
    },
    async flush() {
      if (offset) hashes.push(...await digest(block.subarray(0,offset)));
      check(record.bytes === compressed, "Short compressed body");
      check(hex(await digest(new Uint8Array(hashes))) ===
        "85214da448fd41720e28b1578bbdeb951bdcd266c74d3def494c24cfe1f27821", "Compressed input digest");
      record.eofMS = ms();
    }
  });
  // Independently projected centre of stored [47,63,34] on a reflected
  // 112 x 112 plane inside a 512 px panel with a 32 px inset.
  function pixel() {
    const panel = host.querySelector('canvas[data-plane="axial"]');
    return panel?.getContext("2d").getImageData(290,226,1,1).data[0];
  }
  let verifyPaint;
  viewer.on("header", () => { record.headerMS = ms(); });
  viewer.on("preview", () => {
    record.previewMS = ms();
    record.previewBytes = record.bytes;
    viewer.setPosition({ space: "storedVoxel", xyz: [47,63,34] });
    record.previewVerified = viewer.selection.provisional && viewer.selection.value === 108 && pixel() === 108;
    if (interrupt) stop.abort();
    else verifyPaint = new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => {
      record.visibleMS = ms();
      record.visibleBytes = record.bytes;
      resolve(viewer.selection?.provisional && pixel() === 108);
    })));
  });
  try {
    const response = await fetch(source, { signal, cache: "no-store", credentials: "omit",
      redirect: "error", referrerPolicy: "no-referrer" });
    record.responseMS = ms();
    check(response.status === 200 && response.body, "Full HTTPS response required");
    try {
      await viewer.load(response.body.pipeThrough(monitor), {
        compression: "gzip", maxCompressedBytes: compressed, maxBytes: 128 * 1024 ** 2, signal
      });
      record.readyMS = ms();
    } catch (error) {
      if (!interrupt || !stop.signal.aborted || error.name !== "AbortError") throw error;
      record.abortMS = ms() - record.previewMS;
    }
    check(record.previewVerified && record.previewBytes < compressed, "Missing verified preview before EOF");
    if (interrupt) {
      check(!viewer.selection && !host.querySelector("canvas") && record.abortMS >= 0, "Incomplete cancellation");
    } else {
      check(await verifyPaint && record.visibleBytes < compressed, "Preview missed the in-flight paint window");
      const { storedVoxel, worldMM, frames, provisional } = viewer.selection;
      check(!provisional && frames === 72 && storedVoxel.join() === "47,63,34", "Lost selection");
      check([17.92401123,23.25366211,-6.62703705].every((n,i) => Math.abs(n-worldMM[i]) < 1e-5), "RAS mismatch");
      const series = await viewer.sampleSeries();
      const bytes = new DataView(new ArrayBuffer(144));
      check(series.length === 72, "Missing diffusion frames");
      series.forEach(({ frame, value }, i) => {
        check(frame === i && Number.isInteger(value) && Math.abs(value) < 32768, "Invalid frame sample");
        bytes.setInt16(2*i, value, true);
      });
      check(hex(await digest(bytes.buffer)) ===
        "45ce41fd7c09e7be4425117cf251ba94d5df5ba70f3ef45a83189eefa9bd9f65", "NiBabel trace mismatch");
      await viewer.setFrame(71);
      check(viewer.selection.value === 109 && pixel() === 109, "Last frame mismatch");
      record.verifiedMS = ms();
    }
    return record;
  } finally {
    viewer.dispose();
    check(!host.childElementCount, "DOM remained after disposal");
  }
}

try {
  browser = await playwright[engine].launch();
  const trials = [];
  for (const interrupt of [true,false]) {
    const page = await browser.newPage({ serviceWorkers: "block", viewport: { width: 960, height: 720 } });
    try {
      let requests = 0;
      const errors = [];
      page.on("pageerror", err => errors.push(err.name));
      await page.route("**/*", route => {
        const request = route.request(), path = request.url();
        if (request.method() !== "GET") return route.abort();
        if (path === url) return route.fulfill({ contentType: "text/html", body: "<!doctype html><main></main>",
          headers: { "Content-Security-Policy": "default-src 'self'; connect-src " + source } });
        if (path === source && ++requests === 1) return route.continue();
        const mod = path.startsWith(url) && /^(viewer|geometry)\/[a-z0-9-]+\.mjs$/.test(path.slice(url.length));
        if (mod) {
          const name = path.slice(url.length);
          loaded.set(name, readFileSync(new URL("../../build/" + name, import.meta.url)));
          return route.continue();
        }
        return route.abort();
      });
      await page.goto(url);
      trials.push(await page.evaluate(trial, { source, compressed, interrupt }));
      assert.equal(requests, 1);
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  }
  const hash = createHash("sha256");
  for (const name of [...loaded.keys()].sort()) hash.update(name).update(loaded.get(name));
  console.log(JSON.stringify({ engine, version: browser.version(), platform: process.platform,
    checkout: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(),
    buildSHA256: hash.digest("hex"), trials }, null, 2));
} finally {
  await browser?.close();
  server.closeAllConnections();
  server.close();
}
