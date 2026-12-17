// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { installViewer } from "./embedding/install.mjs";
import niftiFixture from "./nifti1-fixture.js";

const base = "https://embed.test/portal/tools/scan/";
const policy = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; " +
  "worker-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'";

export function embeddingAssets(dist, origin) {
  const responses = new Map();
  const add = (path, contentType, body) => responses.set(origin + path, {
    contentType, body, headers: { "Content-Security-Policy": policy, "X-Content-Type-Options": "nosniff" }
  });
  // Firefox probes the origin root for a default icon, even under a nested mount.
  add("icon.svg", "image/svg+xml", '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>');
  add("", "text/html", `<!doctype html><meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <link rel="icon" href="./icon.svg"><link rel="stylesheet" href="./host.css"><script type="module" src="./host.mjs"></script>
    <input id="before" aria-label="Before">
    <section id="a" aria-label="First"><output aria-live="off"></output></section>
    <input id="note" aria-label="Note" value="abc">
    <section id="b" aria-label="Second"><output aria-live="off"></output></section>
    <input id="after" aria-label="After">`);
  add("host.css", "text/css", "section { max-width: 280px } canvas:focus { outline: 2px solid navy }");
  add("host.mjs", "text/javascript", readFileSync(new URL("./embedding/host.mjs", import.meta.url)));
  add("ramp.nii", "application/octet-stream", Buffer.from(niftiFixture([5, 5, 3], [1, 1, 1], 4,
    [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0]], (i, j, k, t) => i + 10 * j + 100 * k + 1000 * t)));
  for (const dir of ["viewer", "geometry"]) {
    for (const name of readdirSync(join(dist, dir))) {
      if (name.endsWith(".mjs")) add("vendor/" + dir + "/" + name, "text/javascript", readFileSync(join(dist, dir, name)));
    }
  }
  return responses;
}

// Inspect the browser's own accessibility tree, including computed live
// regions. A plain output element would also announce every playback frame.
async function accessibility(page) {
  const message = "Stored voxel 3, 2, 1. Frame 0. Value 123.";
  const names = ["axial slice 1. Left L, right R, top A, bottom P.", "axial slice 1. Left R, right L, top A, bottom P."];
  for (const [index, name] of ["First", "Second"].entries()) {
    const mount = page.getByRole("region", { name }).getByRole("group", { name: "Volume slices" });
    assert.equal(await mount.getByRole("application", { name: names[index], exact: true }).count(), 1);
    assert.equal(await mount.getByRole("status").textContent(), index ? "" : message);
  }
  if (page.context().browser().browserType().name() !== "chromium") return;
  const session = await page.context().newCDPSession(page);
  try {
    const { nodes } = await session.send("Accessibility.getFullAXTree");
    const property = (node, name) => node.properties.find(p => p.name === name)?.value.value;
    const byRole = role => nodes.filter(node => !node.ignored && node.role.value === role);
    const panels = byRole("application");
    assert.deepEqual(panels.map(n => n.name.value), names);
    assert.deepEqual(panels.map(n => !!property(n, "focused")), [true, false]);
    assert.ok(panels[0].description.value.startsWith(message));
    assert.match(property(panels[0], "keyshortcuts"), /ArrowRight/);
    const live = byRole("status").filter(n => property(n, "live"));
    assert.deepEqual(live.map(n => [property(n, "live"), property(n, "atomic")]),
      [["polite", true], ["polite", true]]);
    const text = live.map(n => byRole("StaticText").filter(t => n.childIds.includes(t.nodeId))
      .map(t => t.name.value).join(""));
    assert.deepEqual(text, [message, ""]);
  } finally {
    await session.detach();
  }
}

async function controls(page, touch) {
  const a = page.locator("#a canvas"), b = page.locator("#b canvas");
  const values = () => page.locator("output").allTextContents();
  const pixel = canvas => canvas.evaluate(c => [...c.getContext("2d").getImageData(64, 64, 1, 1).data]);
  assert.deepEqual(await values(), ["122", "122"]);
  assert.deepEqual(await pixel(a), [140, 140, 140, 255]);
  assert.deepEqual(await pixel(b), [255, 177, 0, 255]);
  assert.deepEqual(await page.evaluate(() => [devicePixelRatio, matchMedia("(prefers-reduced-motion: reduce)").matches,
    document.documentElement.scrollWidth <= innerWidth, document.getAnimations().length]),
    [touch ? 2 : 1, touch, true, 0]);

  await page.locator("#before").focus();
  async function tab(selector, key = "Tab") {
    await page.keyboard.press(key);
    assert.equal(await page.evaluate(s => document.activeElement.matches(s), selector), true, selector);
  }
  await tab("#a canvas");
  await page.keyboard.press("ArrowRight");
  assert.deepEqual(await values(), ["123", "122"]);
  await accessibility(page);
  await tab("#note");
  const note = page.locator("#note");
  await note.evaluate(input => input.setSelectionRange(2, 2));
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.type("r");
  assert.equal(await note.inputValue(), "arbc");
  await tab("#b canvas");
  await page.keyboard.press("ArrowRight");
  assert.deepEqual(await values(), ["123", "121"]);
  await tab("#after");
  await tab("#b canvas", "Shift+Tab");
  if (touch) {
    for (const canvas of [a, b]) await canvas.tap({ position: { x: 36, y: 36 } });
    assert.deepEqual(await values(), ["140", "144"]);
  }
}

async function concurrent(page) {
  const initial = Number(await page.locator("#b output").textContent());
  await page.evaluate(() => {
    for (const item of [embedding.a, embedding.b]) {
      item.source.hold = true;
      item.viewer.play(10);
    }
  });
  await page.waitForFunction(() => embedding.a.source.release && embedding.b.source.release, null, { timeout: 5000 });
  const status = await page.evaluate(async () => {
    const { a, b } = embedding;
    const playing = a.viewer.playing && b.viewer.playing;
    a.lifetime.abort();
    const aborted = a.source.signal.aborted && !b.source.signal.aborted;
    a.viewer.dispose();
    a.viewer.dispose();
    embedding.a = await embedding.primary();
    a.source.release();
    b.source.release();
    return [playing, aborted, a.viewer.disposed, a.viewer.playing, b.viewer.playing];
  });
  assert.deepEqual(status, [true, true, true, false, true]);
  await page.waitForFunction(() => !embedding.b.viewer.playing, null, { timeout: 5000 });
  assert.deepEqual(await page.evaluate(() => [embedding.a.viewer.selection.value, embedding.b.viewer.selection.frame,
    document.querySelectorAll("canvas").length, embedding.errors]), [122, 3, 2, []]);
  assert.equal(await page.locator("#b output").textContent(), String(initial + 3000));
  assert.deepEqual(await page.getByRole("group").getByRole("status").allTextContents(), ["", ""]);
  await page.evaluate(() => {
    const { a, b } = embedding;
    a.off();
    a.viewer.setPosition({ space: "storedVoxel", xyz: [0, 0, 0] });
    b.viewer.dispose();
    a.viewer.dispose();
  });
  assert.equal(await page.locator("#a output").textContent(), "122");
  assert.equal(await page.locator(".brainbrowser-viewer").count(), 0);
}

async function check(browser, files, touch) {
  const page = await browser.newPage({
    viewport: touch ? { width: 390, height: 844 } : { width: 1100, height: 800 },
    hasTouch: touch, deviceScaleFactor: touch ? 2 : 1, reducedMotion: touch ? "reduce" : "no-preference"
  });
  const errors = [];
  const requests = new Set();
  try {
    page.setDefaultTimeout(10000);
    page.on("pageerror", error => errors.push(error.message));
    page.on("worker", () => errors.push("unexpected worker"));
    page.context().on("serviceworker", () => errors.push("unexpected service worker"));
    await page.addInitScript(() => {
      document.addEventListener("securitypolicyviolation", event => console.error(event.violatedDirective));
    });
    page.on("requestfailed", request => errors.push(request.url()));
    page.on("console", entry => { if (entry.type() === "error") errors.push(entry.text()); });
    // Intercept only this browser context. A missing or external request fails closed.
    await page.context().route("**/*", route => {
      const url = route.request().url();
      requests.add(url);
      return files.has(url) ? route.fulfill(files.get(url)) : route.abort();
    });
    const response = await page.goto(base);
    assert.equal(response.headers()["content-security-policy"], policy);
    await page.waitForFunction(() => !!window.embedding);
    await controls(page, touch);
    await concurrent(page);
    assert.ok(requests.has(base + "vendor/viewer/index.mjs"));
    assert.ok([...requests].every(url => files.has(url) && !/surface|volume3d/.test(url)));
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
}

export async function verifyEmbedding(browser) {
  const temp = mkdtempSync(join(tmpdir(), "brainbrowser-embed-"));
  try {
    const files = embeddingAssets(installViewer(temp), base);
    await check(browser, files, false);
    await check(browser, files, true);
    console.log("Packed viewer passed offline CSP, two mounts, playback cancellation, accessible names, focus and touch");
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}
