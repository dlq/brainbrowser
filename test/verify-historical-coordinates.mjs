// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { chromium } from "playwright";

// The fork rebuilds the same 2.5.6 path. Serve the original Git blob to
// the standalone phantom without changing the checkout or opening a port.
const revision = "671e08bf3581ed72bcf68114ee867dde4fe713c4";
const fixture = "docs/research/coordinates.html";
const bundle = "build/brainbrowser-2.5.6/brainbrowser.volume-viewer.min.js";
const origin = "https://brainbrowser.test/";
const assets = new Map([
  [origin + fixture, { contentType: "text/html", body: readFileSync(new URL("../" + fixture, import.meta.url)) }],
  [origin + bundle, { contentType: "text/javascript",
    body: execFileSync("git", ["show", revision + ":" + bundle], { cwd: import.meta.dirname }) }]
]);

const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("requestfailed", request => errors.push(request.url()));
  await page.route("**/*", route => {
    const asset = assets.get(route.request().url());
    return asset ? route.fulfill(asset) : route.abort();
  });
  await page.goto(origin + fixture);
  assert.deepEqual(errors, []);

  // The pinned loader invokes each in-memory callback synchronously.
  // Check all six labels so a skipped or duplicated callback fails too.
  const rows = (await page.locator("#results").textContent()).trim().split("\n");
  const expected = ["positive", "reflected", "permuted"].flatMap(name =>
    ["PASS " + name + " legacy", "PASS " + name + " manual RAS mapping"]);
  assert.deepEqual(rows.map(row => row.split(/\s+mm /)[0]), expected, rows.join("\n"));
  console.log("Chromium", browser.version(), revision, "all six coordinate rows passed");
} finally {
  await browser.close();
}
