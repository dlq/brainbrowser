// SPDX-License-Identifier: AGPL-3.0-or-later
// Exercise the actual documentation and downloadable archives outside this checkout.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { chromium } from "playwright";
import { serveDocs } from "../build/docs/serve.mjs";
import { checkExamples, checkGuideLinks } from "./consumer-examples.mjs";
import { checkSearchAccess } from "./consumer-access.mjs";
import { checkQC } from "./qc.mjs";
import { checkEditions, checkLanguage } from "./locales.mjs";
import { checkExampleCode } from "./example-code.mjs";
import { checkGallery } from "./gallery.mjs";
import { checkFormatGuides, checkMeasurementGuides } from "./consumer-guides.mjs";
import { checkGeometryExamples } from "./consumer-geometry.mjs";
import { checkViewerExamples } from "./consumer-viewer.mjs";
import { checkStarters } from "./consumer-starters.mjs";
import { policy } from "./embedding/assets.mjs";
import { sample } from "../examples/consumer/sample.mjs";

const read = path => readFileSync(path, "utf8");
const guide = name => read("docs/guides/" + name + ".md");
function code(source, lang) {
  const start = source.indexOf("```" + lang + "\n");
  assert.ok(start >= 0, "Missing " + lang + " example");
  return source.slice(start + lang.length + 4).split("\n```")[0];
}

async function checkSite(page, url) {
  await page.goto(url);
  assert.equal(await page.title(), "Overview · BrainBrowser Docs");
  assert.equal(await page.locator("h1").textContent(), "Explore a scan. Reproduce a finding.");
  assert.equal((await fetch(url + "package.json")).status, 404);
  for (const name of ["t1.nii.gz", "bold.nii.gz", "anatomy.nii.gz", "cortex.bin"]) {
    assert.equal((await fetch(url + "examples/" + name)).status, 404);
  }
  await checkGuideLinks(page);
  const download = await page.locator("article [download]").getAttribute("href");
  assert.equal(download, await page.locator("footer [download]").first().getAttribute("href"));
  assert.equal(await page.locator(".snippet code").first().textContent(), "npm install " + download);
  await page.getByRole("button", { name: "Copy code" }).first().click();
  await page.locator(".snippet [data-message]").waitFor();
  for (const [phrase, target] of [["download viewer", "index.html#embed-the-viewer"],
    ["blank screen", "troubleshooting.html#the-viewer-is-blank"],
    ["cannot find module", "troubleshooting.html#the-viewer-is-blank"]]) {
    await page.locator("#query").fill(phrase);
    assert.equal(await page.locator("#matches a").first().getAttribute("href"), target);
  }
  await page.locator("#query").clear();
  await page.locator("#query").blur();
  await page.keyboard.press("/");
  await page.keyboard.type("React");
  await page.keyboard.press("Enter");
  await page.waitForURL(url + "integrations.html#react");
  await page.locator(".links a").first().click();
  await page.getByRole("searchbox", { name: "Search API" }).fill("viewer.load");
  await page.locator('#results a[href="#viewer-load"]').click();
  await page.waitForURL(url + "api.html#viewer-load");
  await page.setViewportSize({ width: 375, height: 810 });
  await page.goto(url);
  await page.locator("#menu").click();
  await page.locator("#navigation").getByRole("link", { name: "Open a scan", exact: true }).click();
  await page.waitForURL(url + "getting-started.html");
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.setViewportSize({ width: 1280, height: 800 });
}

async function install(page, dir) {
  const files = [];
  for (const link of await page.locator("footer a[download]").all()) {
    const download = page.waitForEvent("download");
    await link.click();
    const file = await download;
    const name = file.suggestedFilename();
    await file.saveAs(join(dir, name));
    files.push("./" + name);
  }
  assert.equal(files.length, 2);
  for (const source of [read("README.md"), guide("overview"), guide("installation")]) {
    assert.equal(code(source, "sh"), "npm install " + files[0]);
  }
  assert.ok(guide("installation").includes("npm install --offline --ignore-scripts " + files[0]));
  const run = (...args) => execFileSync(process.execPath, args, { cwd: dir, encoding: "utf8" });
  writeFileSync(join(dir, "package.json"), '{"private":true,"type":"module"}');
  run(process.env.npm_execpath, "install", "--offline", "--ignore-scripts", files[0]);
  const app = JSON.parse(read(join(dir, "package.json")));
  assert.equal(app.dependencies["@brainbrowser/viewer"], "file:" + files[0].slice(2));
  run(process.env.npm_execpath, "ci", "--offline", "--ignore-scripts");
  assert.equal(run("--input-type=module", "-e",
    'import { createViewer } from "@brainbrowser/viewer"; console.log(typeof createViewer)').trim(), "function");
  await checkMeasurementGuides(dir);
  await checkFormatGuides(page.context().browser(), dir);
  const starter = await fetch(new URL("examples/starter.mjs", page.url()));
  assert.ok(starter.ok);
  await checkStarters(page.context().browser(), dir, ["html"], await starter.text());
  run(process.env.npm_execpath, "install", "--offline", "--ignore-scripts", files[1]);
  const pkg = id => join(dir, "node_modules/@brainbrowser", id);
  for (const id of ["viewer", "geometry"]) {
    const { version } = JSON.parse(read(join(pkg(id), "package.json")));
    assert.ok(read(join(pkg(id), "dist/api.html")).includes(version));
  }
  const readme = id => read(join(pkg(id), "README.md"));
  await checkGeometryExamples(dir);
  await checkViewerExamples(dir, page.context().browser());
  writeFileSync(join(dir, "viewer.mts"), code(readme("viewer"), "ts"));
  writeFileSync(join(dir, "typed.mts"), code(guide("integrations"), "ts"));
  run(resolve("test/node_modules/typescript/bin/tsc"), "--strict", "--target", "es2022", "--module", "nodenext",
    "viewer.mts", "typed.mts");
  assert.deepEqual(read(join(pkg("viewer"), "dist/viewer/index.mjs")), read("build/docs/examples/vendor/viewer/index.mjs"));
}

// The browser resolves the same bare import as an application bundler.
// The module tree under /examples/vendor/ is installed by the site build.
async function checkRecipes(page, url, dir) {
  const recipes = guide("integrations");
  const pair = guide("embedding");
  const assets = {
    "scan.js": code(recipes, "js"), "main.js": code(recipes, "javascript"),
    "viewer.js": read(join(dir, "viewer.mjs")),
    "typed.js": read(join(dir, "typed.mjs")), "host.mjs": code(pair, "js")
  };
  const imports = '{"imports":{"@brainbrowser/viewer":"./vendor/viewer/index.mjs"}}';
  await page.route(url + "examples/*", route => {
    const file = route.request().url().split("/").at(-1);
    if (file === "first.html") return route.fulfill({ contentType: "text/html", body: code(guide("first-viewer"), "html") });
    if (file === "pair.html") return route.fulfill({ contentType: "text/html", body: code(pair, "html"),
      headers: { "Content-Security-Policy": policy } });
    if (file === "app.html") return route.fulfill({ contentType: "text/html",
      body: code(recipes, "html") + `<output></output><script type="importmap">${imports}</script><script type="module" src="main.js"></script>` });
    if (Object.hasOwn(assets, file)) return route.fulfill({ contentType: "text/javascript", body: assets[file] });
    return route.continue();
  });
  const file = { name: "example.nii", mimeType: "application/octet-stream", buffer: Buffer.from(sample()) };
  async function closeScan() {
    const close = page.getByRole("button", { name: "Close scan" });
    await close.click();
    assert.equal(await page.locator("canvas").count(), 0);
    assert.ok(await close.isDisabled());
    assert.equal(await page.evaluate(() => document.activeElement.id), "file");
  }
  // Run the complete, unmodified HTML that a reader copies from First viewer.
  await page.goto(url + "examples/first.html");
  const picker = page.locator("#file");
  const message = page.locator("#status");
  await picker.setInputFiles({ ...file, buffer: Buffer.from("incomplete") });
  await message.filter({ hasText: "Could not open" }).waitFor();
  assert.equal(await page.locator("canvas").count(), 0);
  for (let i = 0; i < 2; i++) {
    await picker.setInputFiles(file);
    await message.filter({ hasText: "Scan ready" }).waitFor();
    assert.equal(await page.locator("canvas").count(), 3);
  }
  await closeScan();
  assert.equal(await message.textContent(), "");

  await page.goto(url + "examples/app.html");
  await page.locator("#file").setInputFiles(file);
  await page.locator("canvas").first().waitFor();
  await closeScan();
  const outputs = await page.evaluate(async () => {
    const host = document.querySelector("#viewer");
    const out = document.querySelector("output");
    const status = document.querySelector("#status");
    const file = document.querySelector("#file");
    const { sample } = await import("./sample.mjs");
    const scan = new File([sample()], "sample.nii");
    const values = [];
    for (const name of ["viewer", "typed"]) {
      const { mount } = await import("./" + name + ".js");
      const close = name === "viewer" ? mount(host, scan, out) : mount(host, scan, status, out);
      for (let i = 0; i < 100 && !out.value.includes("144"); i++) await new Promise(r => setTimeout(r, 15));
      values.push(out.value);
      close();
      if (out.value || file.files.length || host.childElementCount || host.getAttribute("aria-label") !== "Brain scan") {
        throw Error("Host state changed after disposal");
      }
    }
    return values;
  });
  assert.deepEqual(outputs, ["Value 144", "Frame 1 · Value 144"]);
  await page.goto(url + "examples/pair.html");
  await page.locator("#file").setInputFiles(file);
  await page.locator("#right output").filter({ hasText: "value 144" }).waitFor();
  assert.equal(await page.locator("canvas").count(), 2);
  await closeScan();
}

const dir = mkdtempSync(join(tmpdir(), "brainbrowser reader "));
const { url, server } = await serveDocs();
let browser;
try {
  browser = await chromium.launch();
  const page = await browser.newPage();
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", msg => { if (msg.type() === "error") errors.push(msg.text()); });
  page.on("request", req => { if (!req.url().startsWith(url)) errors.push(req.url()); });
  await checkSite(page, url);
  await install(page, dir);
  await checkSearchAccess(page, url);
  await checkGallery(page, url, false);
  await checkExampleCode(page, url, false);
  checkEditions(resolve(import.meta.dirname, "../build/docs"));
  await checkLanguage(page, url, false);
  await checkQC(page, url);
  await checkExamples(page, url);
  await checkRecipes(page, url, dir);
  assert.deepEqual(errors, []);
  console.log("Docs links, search, downloads, offline installation, first viewer, playback, findings and host recipes passed");
} finally {
  await browser?.close();
  server.close();
  rmSync(dir, { recursive: true, force: true });
}
