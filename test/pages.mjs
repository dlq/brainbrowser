// SPDX-License-Identifier: AGPL-3.0-or-later
// Exercise the exact Pages directory at a project URL, or verify a deployment.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { chromium, firefox, webkit } from "playwright";
import { checkSearchAccess } from "./consumer-access.mjs";
import { checkExamples, checkGuideLinks } from "./consumer-examples.mjs";

const repository = "https://github.com/" + (process.env.GITHUB_REPOSITORY ?? "dlq/brainbrowser");
const live = process.argv[2];
const base = live ?? "https://example.github.io/brainbrowser/";
const output = resolve(import.meta.dirname, "../build/pages");

async function preview(page) {
  const files = new Map();
  for (const file of readdirSync(output, { recursive: true, withFileTypes: true })) {
    if (file.isDirectory()) continue;
    const path = join(file.parentPath, file.name);
    const name = path.slice(output.length + 1).replaceAll("\\", "/");
    assert.ok(file.isFile() && /^(?:[\w-]+\.html|(?:docs|api)\.css|(?:docs|search)\.js|examples\/(?:LICENSE|\w+\.(?:html|mjs|css)|vendor\/(?:geometry|viewer)\/[\w-]+\.mjs))$/.test(name),
      "Unexpected public file " + name);
    if (name.endsWith(".html")) {
      assert.doesNotMatch(readFileSync(path, "utf8"), /<a [^>]*(?:\bdownload\b|href="(?:https?:\/\/(?:127\.0\.0\.1|localhost)|\/|[^"]*\.tgz))/i);
    }
    files.set(base + name, path);
  }
  await page.route("**/*", route => {
    const url = route.request().url();
    const path = files.get(url.endsWith("/") ? url + "index.html" : url);
    return path ? route.fulfill({ path }) : route.abort();
  });
}

const engine = process.env.BROWSER_ENGINE ?? "chromium";
const browser = await { chromium, firefox, webkit }[engine].launch();
try {
  const page = await browser.newPage();
  page.setDefaultTimeout(live ? 30000 : 8000);
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  page.on("request", req => {
    if (!req.url().startsWith(base) || req.method() !== "GET") errors.push(req.url());
  });
  page.on("response", res => { if (res.status() >= 400) errors.push(res.url()); });
  if (!live) await preview(page);
  await page.goto(base);
  assert.equal(await page.getByRole("link", { name: "BrainBrowser Docs", exact: true }).count(), 1);
  assert.equal(await page.locator(".links a").last().getAttribute("href"), repository);
  const { version } = JSON.parse(readFileSync(new URL("../src/viewer/package.json", import.meta.url), "utf8"));
  const install = "npm install ./brainbrowser-viewer-" + version + ".tgz";
  const firstCommand = () => page.locator("article .shell").first().textContent();
  assert.equal(await firstCommand(), install);
  assert.equal(await page.locator("a[download]").count(), 0);
  await checkGuideLinks(page);
  await page.getByRole("link", { name: "API support and license", exact: true }).first().click();
  await page.waitForURL(base + "support.html");
  assert.equal(await page.locator('#source-and-license').count(), 1);
  assert.equal(await page.getByRole("link", { name: "Download the source ZIP" }).getAttribute("href"),
    repository + "/archive/" + (process.env.GITHUB_SHA ?? "HEAD") + ".zip");
  const license = await page.locator('article a[href="examples/LICENSE"]').evaluate(async link =>
    (await fetch(link.href)).text());
  assert.equal(license, readFileSync(new URL("../LICENSE", import.meta.url), "utf8"));
  await page.goto(base);
  await page.getByRole("link", { name: "Get the viewer archive" }).click();
  await page.waitForURL(base + "getting-started.html#get-the-viewer-archive");
  assert.equal(await firstCommand(), install);
  assert.equal(await page.getByRole("link", { name: "source ZIP" }).getAttribute("href"),
    repository + "/archive/" + (process.env.GITHUB_SHA ?? "HEAD") + ".zip");
  await page.locator("#query").fill("React");
  await page.locator('#matches a[href="integrations.html#react"]').click();
  await page.locator('.links a[href="api.html"]').click();
  await page.locator("#search").fill("viewer.load");
  await page.locator('#results a[href="#viewer-load"]').click();
  await page.waitForURL(base + "api.html#viewer-load");
  await page.locator('a[href="classic-api.html"]').click();
  for (const section of ["brainbrowser", "volume-viewer", "surface-viewer", "dicom"]) {
    assert.equal(await page.locator("section#" + section).count(), 1, section);
  }
  const source = await page.locator("article .paths a").first().getAttribute("href");
  assert.ok(source.startsWith(repository + "/blob/" + (process.env.GITHUB_SHA ?? "")), source);
  await page.locator("#search").fill("SurfaceViewer.start");
  await page.locator('#results a[href="#surface-viewer-start"]').click();
  await page.waitForURL(base + "classic-api.html#surface-viewer-start");
  await page.setViewportSize({ width: 375, height: 810 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.setViewportSize({ width: 1280, height: 800 });
  await checkSearchAccess(page, base);
  await checkExamples(page, base);
  assert.deepEqual(errors, []);
  console.log(engine, "passed Pages links, searches, contrast, reflow, keyboard focus and three examples at", base);
} finally {
  await browser.close();
}
