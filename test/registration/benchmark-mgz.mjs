// SPDX-License-Identifier: AGPL-3.0-or-later
// Compare two trusted offline archives against the same 512 independent rays.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { cpus, release } from "node:os";
import { join, resolve } from "node:path";
import { launchGraphicsBrowser, validateMetal } from "../graphics-browser.mjs";
import { checkMgzOverlay } from "./check-mgz-overlay.mjs";

const [directory, ...files] = process.argv.slice(2);
assert.equal(files.length, 2, "Pass a cortex.py directory, reference viewer.tgz and candidate viewer.tgz");
const hash = bytes => createHash("sha256").update(bytes).digest("hex");
const reference = readFileSync(join(directory, "cortex.json"));
const ref = JSON.parse(reference);
const scans = ["brain.mgz", "ribbon.mgz"].map(name => {
  const bytes = readFileSync(join(directory, name));
  assert.equal(hash(bytes), ref.sources[name]);
  return bytes;
});
const engine = process.env.BROWSER_ENGINE ?? "chromium";
assert.ok(["chromium", "webkit", "firefox"].includes(engine));
const report = {
  status: "failed", started: new Date().toISOString(),
  archiveSHA256: files.map(file => hash(readFileSync(file))),
  inputs: { reference: hash(reference), brain: hash(scans[0]), ribbon: hash(scans[1]) },
  machine: { engine, os: process.platform, release: release(), cpu: cpus()[0]?.model, node: process.version },
  pageLayout: "shared", viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1, warmup: [], samples: [], failures: []
};
assert.notEqual(...report.archiveSHA256, "Pass distinct archives");

// A page per build can put one renderer in the background throughout
// the run. Give both module trees the same page and scheduling conditions.
async function install(browser) {
  const page = await browser.newPage({ viewport: report.viewport, deviceScaleFactor: 1, serviceWorkers: "block" });
  const origin = "https://mgz.test";
  page.on("pageerror", e => report.failures.push(e.message));
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin || route.request().method() !== "GET") return route.abort();
    if (url.pathname === "/") return route.fulfill({ contentType: "text/html", body: "<!doctype html><body>" });
    const match = /^\/([01])(\/(?:viewer|geometry)\/[a-z0-9-]+\.mjs)$/.exec(url.pathname);
    if (!match) return route.abort();
    const body = execFileSync("tar", ["-xOf", resolve(files[Number(match[1])]), "package/dist" + match[2]]);
    return route.fulfill({ contentType: "text/javascript", body });
  });
  await page.goto(origin);
  await page.evaluate(() => {
    // Record unique buffers without retaining their contents across transfers.
    const seen = new WeakSet();
    const proto = WebGL2RenderingContext.prototype;
    for (const name of ["texImage3D", "texSubImage3D"]) {
      const original = proto[name];
      proto[name] = function(...args) {
        const data = args.at(-1);
        if (data) {
          window.upload.transfers++;
          if (!seen.has(data.buffer)) {
            seen.add(data.buffer);
            window.upload.bytes += data.buffer.byteLength;
          }
          if (!window.upload.renderer) {
            const info = this.getExtension("WEBGL_debug_renderer_info");
            window.upload.renderer = this.getParameter(info?.UNMASKED_RENDERER_WEBGL ?? this.RENDERER);
          }
        }
        return original.apply(this, args);
      };
    }
  });
  return page;
}

let browser;
try {
  browser = await launchGraphicsBrowser(engine);
  report.machine.browser = browser.version();
  const page = await install(browser);
  const entries = files.map((_, side) => "/" + side + "/viewer/index.mjs");
  const distinct = await page.evaluate(async paths => {
    const [a, b] = await Promise.all(paths.map(path => import(path)));
    return a.createViewer !== b.createViewer;
  }, entries);
  assert.ok(distinct, "Expected separate viewer modules");
  for (let pair = -3; pair < 24; pair++) {
    for (const side of pair % 2 ? [1, 0] : [0, 1]) {
      await page.evaluate(() => { window.upload = { bytes: 0, transfers: 0 }; });
      const trial = await checkMgzOverlay(page, scans[0], scans[1], ref, true, entries[side]);
      const { bytes, transfers, renderer } = await page.evaluate(() => window.upload);
      validateMetal(renderer);
      report.machine.renderer ??= renderer;
      assert.equal(renderer, report.machine.renderer);
      assert.equal(trial.tintedRays, 512);
      assert.ok(bytes > 0 && transfers >= 2);
      assert.deepEqual(report.failures, []);
      (pair < 0 ? report.warmup : report.samples).push({ pair, side, ...trial, stagingBytes: bytes, transfers });
    }
  }
  report.attachmentMS = files.map((_, side) => {
    const times = report.samples.filter(s => s.side === side).map(s => s.attachedMS).sort((a,b) => a-b);
    assert.equal(times.length, 24);
    return { median: (times[11] + times[12]) / 2, p95: times[22] };
  });
  report.status = "verified";
} catch (error) {
  report.failures.push(error.message);
  process.exitCode = 1;
} finally {
  await browser?.close();
  console.log(JSON.stringify(report, null, 2));
}
