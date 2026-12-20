// SPDX-License-Identifier: AGPL-3.0-or-later
// Exercise the exact Pages directory at a project URL, or verify a deployment.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { gunzipSync } from "node:zlib";
import { chromium, firefox, webkit } from "playwright";
import { thumbnails } from "../scripts/gallery.mjs";
import { checkWorkspace } from "./workspace.mjs";
import { checkQC } from "./qc.mjs";
import { checkEditions, checkLanguage } from "./locales.mjs";
import { checkExampleCode } from "./example-code.mjs";
import { checkGallery } from "./gallery.mjs";
import { scans } from "../examples/consumer/scans.mjs";
import { checkContrast, enlargedText, checkSearchAccess } from "./consumer-access.mjs";
import { checkGuideExamples } from "./guide-examples.mjs";
import { checkExamples, checkGuideLinks } from "./consumer-examples.mjs";

const repository = "https://github.com/" + (process.env.GITHUB_REPOSITORY ?? "dlq/brainbrowser");
const live = process.argv[2];
const base = live ?? "https://example.github.io/brainbrowser/";
const output = resolve(import.meta.dirname, "../build/pages");

// Read NIfTI-1 sforms independently of the viewer. The 1 mm and 3 mm
// voxel centres differ by one T1 sample at the start of each axis.
function checkReferenceGrid() {
  function header(name, shape, transform) {
    const data = gunzipSync(readFileSync(join(output, "examples", name + ".nii.gz")));
    assert.deepEqual([42, 44, 46].map(offset => data.readInt16LE(offset)), shape);
    assert.equal(data.readInt16LE(254), 4, "NIFTI_XFORM_MNI_152");
    assert.deepEqual(transform.map((_, i) => data.readFloatLE(280 + 4 * i)), transform);
    return data;
  }
  header("bold", [53, 65, 56], [3, 0, 0, -78, 0, 3, 0, -114, 0, 0, 3, -78]);
  const t1 = header("anatomy", [159, 195, 168], [1, 0, 0, -79, 0, 1, 0, -115, 0, 0, 1, -79]);
  assert.equal(t1.readInt16LE(70), 2, "uint8");
  const at = (i, j, k) => t1[t1.readFloatLE(108) + (3 * i + 1) + 159 * ((3 * j + 1) + 195 * (3 * k + 1))];
  assert.equal(at(26, 32, 28), 198);
  assert.equal(at(27, 32, 28), 222);
}

async function preview(page) {
  const files = new Map();
  for (const file of readdirSync(output, { recursive: true, withFileTypes: true })) {
    if (file.isDirectory()) continue;
    const path = join(file.parentPath, file.name);
    const name = path.slice(output.length + 1).replaceAll("\\", "/");
    const thumbnail = thumbnails.some(file => name === "examples/gallery/" + file);
    assert.ok(file.isFile() && (thumbnail || /^(?:fr\/)?(?:[\w-]+\.html|(?:docs|api)\.css|(?:docs|search|language)\.js|examples\/(?:LICENSE|cortex\.bin|(?:t1|bold|anatomy)\.nii\.gz|\w+\.(?:html|mjs|css)|vendor\/(?:geometry|viewer)\/[\w-]+\.mjs))$/.test(name)),
      "Unexpected public file " + name);
    if (name.endsWith(".html")) {
      const html = readFileSync(path, "utf8");
      const fr = name.startsWith("fr/");
      const safe = name === (fr ? "fr/integrations.html" : "integrations.html") ?
        html.replace(`<a class="starter-download" download="starter.mjs" href="${fr ? "../" : ""}examples/starter.mjs">`, "") : html;
      assert.doesNotMatch(safe, /<a [^>]*(?:\bdownload\b|href="(?:https?:\/\/(?:127\.0\.0\.1|localhost)|\/|[^"]*\.tgz))/i);
    }
    files.set(base + name, path);
  }
  await page.route("**/*", route => {
    const url = route.request().url();
    const path = files.get(url.endsWith("/") ? url + "index.html" : url);
    return path ? route.fulfill({ path }) : route.abort();
  });
}

// Switch from playback through both anatomy demos without leaving the page.
async function checkAnatomyViews(page) {
  const panel = page.locator(".preview");
  const openPoint = panel.locator("#open-point");
  const status = panel.locator("#status");
  const readout = panel.locator("#readout");
  async function select(name, href) {
    await panel.getByRole("button", { name, exact: true }).press("Enter");
    assert.equal(await panel.locator('[data-scan][aria-pressed="true"]').textContent(), name);
    assert.equal(await panel.locator("#expand").getAttribute("href"), href);
  }

  await select("3D cutaway", "cutaway.html");
  const volume = panel.locator('canvas[aria-description*="cutaway right anterior superior"]');
  await volume.or(status.filter({ hasText: "WebGL2" })).waitFor();
  assert.ok(await panel.locator("#frame").isHidden());
  assert.equal(await panel.locator(".signal-plot").count(), 0);
  await panel.locator('canvas[data-plane="axial"]').press("ArrowRight");
  await readout.filter({ hasText: "Voxel 89, 96, 88 · Value 39" }).waitFor();
  assert.equal(await openPoint.getAttribute("href"), "examples/index.html#cutaway/89,96,88/0");
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));

  await select("Linked cortical surfaces", "surface-link.html");
  await status.filter({ hasText: "Vertex 70364 " }).waitFor();
  assert.equal(await panel.locator('canvas[aria-label="3D volume"]').count(), 0);
  await panel.getByRole("button", { name: "Next point" }).click();
  await readout.filter({ hasText: "Voxel 33, 130, 112 · Value 77" }).waitFor();
  assert.equal(await openPoint.getAttribute("href"), "examples/index.html#t1/33,130,112/0");
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));

  await select("T1 MRI", "examples/index.html");
  await panel.locator("#reset:enabled").waitFor();
  assert.ok(await openPoint.isHidden());
  await readout.filter({ hasText: "Voxel 88, 96, 88 · Value 48" }).waitFor();
  assert.equal(await panel.locator("#viewer canvas").count(), 3);
  assert.equal(await panel.locator("canvas.cortex").count(), 0);
  assert.equal(await status.textContent(), "");
}

// Exercise the real samples independently of the offline synthetic checks.
async function checkMRI(page) {
  const readout = page.locator("#readout");
  const axial = page.locator('#viewer .brainbrowser-planes > .brainbrowser-slices canvas[data-plane="axial"]');
  const expectValue = value => readout.filter({ hasText: value }).waitFor();
  const centre = "Voxel 88, 96, 88 · Value 48";
  const first = "Voxel 26, 32, 28 · Value 174.348";
  const reset = page.locator("#reset");
  const select = name => page.locator('[data-scan="' + name + '"]').click();
  const requests = [];
  const collect = request => {
    if (/\.(nii\.gz|bin)$/.test(request.url())) requests.push(request.url());
  };
  page.on("request", collect);
  await page.goto(base + "examples.html");
  await expectValue(centre);
  assert.deepEqual(requests, [base + "examples/t1.nii.gz"]);
  page.off("request", collect);
  assert.equal(await page.locator("#viewer canvas").count(), 3);
  // A live drag must update the readout before pointer release.
  const box = await axial.boundingBox();
  const move = x => page.mouse.move(box.x + box.width * x, box.y + box.height / 2);
  await move(0.35);
  await page.mouse.down();
  await page.waitForFunction(text => document.querySelector("#readout").value !== text, centre);
  const held = await readout.textContent();
  await move(0.65);
  await page.waitForFunction(text => document.querySelector("#readout").value !== text, held);
  await page.mouse.up();
  await reset.click();
  await expectValue(centre);
  await axial.press("ArrowLeft");
  await expectValue("Voxel 87, 96, 88 · Value 81");
  await reset.click();
  await expectValue(centre);
  await checkContrast(page, ".preview *");

  if (!live) {
    // A slow transfer must not replace a more recent selection.
    for (const [kind, file] of [["bold", "bold.nii.gz"], ["surface", "cortex.bin"]]) {
      let release;
      const hold = new Promise(resolve => { release = resolve; });
      await page.route("**/" + file, async route => {
        await hold;
        await route.fallback();
      }, { times: 1 });
      const request = page.waitForRequest(base + "examples/" + file);
      await select(kind);
      await request;
      await select("t1");
      release();
      await expectValue(centre);
      assert.equal(await page.locator("canvas.cortex").count(), 0);
    }
    // A missing mesh leaves the linked T1 slices usable.
    await page.route("**/cortex.bin", route => route.abort(), { times: 1 });
    await select("surface");
    await page.locator("#status").filter({ hasText: "Showing the T1 slices" }).waitFor();
    await axial.press("ArrowRight");
    await expectValue("Voxel 89, 96, 88 · Value 39");
    // The anatomical backdrop is optional, including during playback.
    await page.route("**/anatomy.nii.gz", route => route.abort(), { times: 1 });
    await select("bold");
    await page.locator(".signal-caption").filter({ hasText: "T1 reference unavailable" }).waitFor();
    await page.locator("#frame:enabled").press("End");
    await expectValue("Value 173.868");
    assert.equal(await page.locator(".anatomy").count(), 0);
    await select("t1");
    await expectValue(centre);
    // A failed request must clear the stale measurement and permit retry.
    await page.route("**/bold.nii.gz", route => route.abort(), { times: 1 });
    await select("bold");
    await page.locator("#status").filter({ hasText: "Could not open" }).waitFor();
    assert.equal(await readout.textContent(), "");
    assert.ok(await reset.isDisabled());
  }

  await select("bold");
  await expectValue(first);
  // The provisional first frame can arrive while the slider is still disabled.
  const seekToEnd = () => page.locator("#frame:enabled").press("End");
  const plot = page.locator(".signal-plot");
  const stats = page.locator(".signal-stats");
  const change = page.getByRole("checkbox", { name: "Show change" });
  await stats.filter({ hasText: "Mean 170.309 · Δ +4.039" }).waitFor();
  assert.ok(await change.isChecked());
  assert.match(await page.locator(".signal-caption").textContent(), /4× speed/);
  const graph = await plot.boundingBox();
  await plot.click({ position: { x: graph.width * 0.71, y: 50 } });
  await expectValue("Value 160.304");
  await stats.filter({ hasText: "Mean 170.309 · Δ -10.005" }).waitFor();
  const reference = page.locator(".anatomy");
  await reference.waitFor();
  assert.equal(await reference.getAttribute("aria-hidden"), "true");
  assert.equal(await reference.locator("canvas").count(), 3);
  assert.match(await page.locator(".signal-caption").textContent(), /3 mm fMRI on 1 mm T1/);
  const image = () => axial.evaluate(canvas => canvas.toDataURL());
  const coloured = await image();
  await change.uncheck();
  assert.ok(await reference.isHidden());
  assert.ok(coloured !== await image(), "Turning the overlay off should change the rendered slice");
  await expectValue("Value 160.304");
  await change.check();
  assert.ok(await reference.isVisible());
  assert.ok(coloured === await image(), "Restoring the overlay should reproduce the slice");
  await reset.click();
  await expectValue(first);
  await page.locator("#frame:enabled").press("End");
  await expectValue("Value 173.868");
  assert.equal(await page.locator("#counter").textContent(), "8 / 8");
  await page.locator("#play").click();
  await expectValue(first);
  await page.getByRole("button", { name: "Pause" }).click();
  await page.setViewportSize({ width: 320, height: 700 });
  await checkContrast(page, ".preview *");
  await enlargedText(page);
  await checkAnatomyViews(page);
  assert.equal(page.url(), base + "examples.html");
  await page.setViewportSize({ width: 1280, height: 800 });

  await page.locator("#expand").click();
  await expectValue(centre);
  await page.locator("#close").click();
  await page.locator("#sample").click();
  await expectValue(centre);
  await page.goto(base + "examples.html");
  await select("bold");
  await seekToEnd();
  await axial.press("ArrowRight");
  const moved = await readout.textContent();
  assert.match(moved, /Voxel 27, 32, 28/);
  await page.locator("#expand").click();
  await page.waitForURL(base + "examples/index.html#bold/27,32,28/7");
  await expectValue(moved);
  assert.equal(await page.locator("#frame").inputValue(), "8");
  await page.goto(base + "examples/playback.html");
  await expectValue(first);
  await seekToEnd();
  await expectValue("Value 173.868");
  await stats.filter({ hasText: "Mean 170.309 · Δ +3.559" }).waitFor();
  await axial.press("ArrowRight");
  await expectValue(moved);
  async function follow(name, file) {
    await page.getByRole("link", { name, exact: true }).click();
    await page.waitForURL(base + "examples/" + file + ".html#bold/27,32,28/7");
    await expectValue(moved);
  }
  await follow("Findings", "findings");
  assert.match(await page.locator("#sample").textContent(), /Frame 8 of 8/);
  await page.locator("#save").click();
  const saved = JSON.parse(await page.locator("#record").textContent());
  assert.deepEqual(saved.state.storedVoxel, [27, 32, 28]);
  assert.equal(saved.state.frame, 7);
  assert.equal(saved.state.source.revision, scans.bold);
  await axial.press("ArrowLeft");
  await expectValue("Value 173.868");
  await page.locator("#restore").click();
  await expectValue(moved);
  await follow("Playback", "playback");
  assert.equal(await page.locator("#frame").inputValue(), "8");
  await follow("Viewer", "index");
  assert.equal(await page.locator("#frame").inputValue(), "8");

  await page.goto(base + "examples/findings.html");
  await expectValue(centre);
  await axial.press("ArrowRight");
  await page.locator("#save").click();
  const finding = JSON.parse(await page.locator("#record").textContent());
  assert.deepEqual(finding.state.storedVoxel, [89, 96, 88]);
  assert.equal(finding.value, 39);
  assert.equal(finding.state.source.revision, scans.t1);
  await axial.press("ArrowLeft");
  await expectValue(centre);
  await page.locator("#restore").click();
  await expectValue("Voxel 89, 96, 88 · Value 39");
  assert.equal(await page.getByRole("link", { name: "Try fMRI playback" }).getAttribute("href"), "./playback.html");
  await page.getByRole("link", { name: "Viewer", exact: true }).click();
  await page.waitForURL(base + "examples/index.html#t1/89,96,88/0");
  await expectValue("Voxel 89, 96, 88 · Value 39");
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
  checkReferenceGrid();
  if (!live) await preview(page);
  await page.goto(base);
  assert.equal(await page.getByRole("link", { name: "BrainBrowser Docs", exact: true }).count(), 1);
  await page.locator("#reset:enabled").waitFor();
  assert.equal(await page.locator("#viewer canvas").count(), 3);
  assert.equal(await page.locator("#readout").textContent(), "Voxel 88, 96, 88 · Value 48");
  await page.locator('canvas[data-plane="axial"]').press("ArrowRight");
  assert.equal(await page.locator("#readout").textContent(), "Voxel 89, 96, 88 · Value 39");
  const openFile = page.getByRole("link", { name: "Open your own NIfTI", exact: true });
  const embed = page.getByRole("link", { name: "Embed BrainBrowser in your app", exact: true });
  await page.locator('[data-scan="bold"]').click();
  assert.equal(await openFile.getAttribute("href"), "examples/index.html");
  assert.equal(await embed.getAttribute("href"), "installation.html");
  await page.locator("#frame:enabled").press("End");
  await page.locator("#readout").filter({ hasText: "Value 173.868" }).waitFor();
  await checkAnatomyViews(page);
  assert.equal(page.url(), base);
  assert.equal(await page.locator(".links a").last().getAttribute("href"), repository);
  const { version } = JSON.parse(readFileSync(new URL("../src/viewer/package.json", import.meta.url), "utf8"));
  const install = "npm install ./brainbrowser-viewer-" + version + ".tgz";
  const firstCommand = () => page.locator("article .shell").first().textContent();
  assert.equal(await firstCommand(), install);
  assert.equal(await page.locator("a[download]").count(), 0);
  await checkGuideLinks(page);
  await page.getByRole("link", { name: "API support and licence", exact: true }).first().click();
  await page.waitForURL(base + "support.html");
  assert.equal(await page.locator('#source-and-license').count(), 1);
  assert.equal(await page.getByRole("link", { name: "Download the source ZIP" }).getAttribute("href"),
    repository + "/archive/" + (process.env.GITHUB_SHA ?? "HEAD") + ".zip");
  const license = await page.locator('article a[href="examples/LICENSE"]').evaluate(async link =>
    (await fetch(link.href)).text());
  assert.equal(license, readFileSync(new URL("../LICENSE", import.meta.url), "utf8"));
  await page.goto(base + "index.html");
  await page.locator("#reset:enabled").waitFor();
  await openFile.click();
  await page.waitForURL(base + "examples/index.html");
  await page.locator("#status").filter({ hasText: "T1-weighted MRI" }).waitFor();
  await checkWorkspace(page, base);
  await page.goto(base + "index.html");
  await embed.click();
  await page.waitForURL(base + "installation.html");
  assert.equal(await firstCommand(), install);
  assert.equal(await page.getByRole("link", { name: "source ZIP" }).getAttribute("href"),
    repository + "/archive/" + (process.env.GITHUB_SHA ?? "HEAD") + ".zip");
  await page.getByRole("link", { name: "Build your first viewer", exact: true }).click();
  await page.waitForURL(base + "first-viewer.html");
  assert.match(await page.locator("article .snippet").first().textContent(), /createViewer\(host\)/);
  await page.locator("#query").fill("React");
  await page.locator('#matches a[href="integrations.html#react"]').click();
  await page.waitForURL(base + "integrations.html#react");
  await page.locator('.links a[href="api.html"]').click();
  await page.waitForURL(base + "api.html");
  await page.locator("#search").fill("viewer.load");
  await page.locator('#results a[href="#viewer-load"]').click();
  await page.waitForURL(base + "api.html#viewer-load");
  await page.locator('a[href="classic-api.html"]').click();
  await page.waitForURL(base + "classic-api.html");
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
  await checkMRI(page);
  await checkExamples(page, base);
  await checkGuideExamples(page, base, live);
  await checkGallery(page, base, true);
  await checkExampleCode(page, base, true);
  if (!live) checkEditions(output);
  await checkLanguage(page, base, true);
  await checkQC(page, base);
  assert.deepEqual(errors, []);
  console.log(engine, "passed Pages links, searches, contrast, reflow, keyboard focus, guide embeds, MRI preview and real and synthetic examples at", base);
} finally {
  await browser.close();
}
