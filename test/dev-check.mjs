// SPDX-License-Identifier: AGPL-3.0-or-later
// Exercise real saves and compiler failures without touching a contributor's checkout.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { pathToFileURL } from "node:url";

const repo = resolve(import.meta.dirname, "..");
const root = mkdtempSync(join(tmpdir(), "brainbrowser dev "));
const args = ["test/dev.mjs", "--port"];
let child, browser, reader;
let log = "";

function copy(file) {
  mkdirSync(dirname(join(root, file)), { recursive: true });
  copyFileSync(join(repo, file), join(root, file));
}

function expectFailure(port, reason) {
  const result = spawnSync(process.execPath, [...args, port], { cwd: root, encoding: "utf8", timeout: 30000 });
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, reason);
}

async function output(pattern) {
  const deadline = Date.now() + 30000;
  while (child.exitCode === null && child.signalCode === null && Date.now() < deadline) {
    const match = log.match(pattern);
    if (match) return match[1];
    await wait(25);
  }
  throw Error("Expected " + pattern + " in dev output\n" + log);
}

try {
  for (const file of ["dev.mjs", "dev-reload.mjs", "review-server.mjs", "report.mjs", "nifti1-fixture.js"]) {
    copy("test/" + file);
  }
  expectFailure("0", /npm run setup/);
  symlinkSync(join(repo, "test/node_modules"), join(root, "test/node_modules"), "junction");
  for (const dir of ["src/viewer", "src/geometry", "examples/review"]) {
    for (const file of readdirSync(join(repo, dir))) {
      if (/\.(mts|mjs|html|css)$|^tsconfig\.json$/.test(file)) copy(dir + "/" + file);
    }
  }
  copy("build/brainbrowser-2.5.6/brainbrowser.volume-viewer.min.js");
  child = spawn(process.execPath, [...args, "0"], { cwd: root });
  for (const pipe of [child.stdout, child.stderr]) pipe.on("data", chunk => { log += chunk; });
  const url = await output(/Compare scans (http:\/\/127\.0\.0\.1:\d+\/)/);
  expectFailure(new URL(url).port, /Port .* is busy/);
  assert.equal((await fetch(url + "package.json")).status, 404);
  const pages = [];
  if (!process.argv.includes("--no-browser")) {
    const { chromium } = await import("playwright");
    browser = await chromium.launch();
  }
  for (const path of ["", "viewer/"]) {
    const response = await fetch(url + path);
    assert.match(response.headers.get("content-security-policy"), /default-src 'self'/);
    assert.match(await response.text(), /src="\/dev-reload\.mjs\?\d+"/);
    if (browser) {
      const page = await browser.newPage();
      pages.push(page);
      await page.goto(url + path);
      await page.locator(path ? "#scalar" : "#delta").filter({ hasText: path ? "136" : "80" }).waitFor();
    }
  }

  const events = await fetch(url + "dev-events", { signal: AbortSignal.timeout(30000) });
  reader = events.body.pipeThrough(new TextDecoderStream()).getReader();
  const first = (await reader.read()).value;
  assert.match(first, /^data: \d+/);
  const module = () => fetch(url + "geometry/index.mjs").then(r => r.text());
  const previous = await module();
  const file = join(root, "src/geometry/index.mts");
  const code = readFileSync(file, "utf8");
  writeFileSync(file, code + '\nexport const bad: number = "oops";\n');
  await output(/Build failed/);
  assert.match(log, /TS2322/);
  assert.equal(await module(), previous);
  writeFileSync(file, code + '\n(globalThis as { saved?: number }).saved = 42;\n');
  assert.notEqual((await reader.read()).value, first);
  assert.match(await module(), /saved = 42/);
  for (const page of pages) await page.waitForFunction(() => globalThis.saved === 42);

  const html = join(root, "examples/review/viewer.html");
  writeFileSync(html, readFileSync(html, "utf8").replace("Inspect volume", "Saved heading"));
  assert.match((await reader.read()).value, /^data: \d+/);
  assert.match(await fetch(url + "viewer/").then(r => r.text()), /Saved heading/);
  if (browser) await pages[1].getByRole("heading", { name: "Saved heading" }).waitFor();

  // The ordinary review server must not inject scripts or expose the dev endpoints.
  const { serveReview } = await import(pathToFileURL(join(root, "test/review-server.mjs")));
  const review = await serveReview();
  try {
    assert.equal(await fetch(review.url + "viewer/").then(r => r.text()), readFileSync(html, "utf8"));
    for (const path of ["dev-reload.mjs", "dev-events"]) {
      assert.equal((await fetch(review.url + path)).status, 404);
    }
  } finally {
    review.server.close();
  }
  console.log("Dev server passed setup, port, loopback routes, rebuild, failed edit and recovery checks" +
    (browser ? " including automatic reload in both Chromium pages." : " over HTTP."));
} finally {
  await Promise.allSettled([reader?.cancel(), browser?.close()]);
  if (child?.exitCode === null && child.signalCode === null) {
    const exit = once(child, "exit");
    child.kill();
    await exit;
  }
  rmSync(root, { recursive: true, force: true });
}
