// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import playwright from "playwright";
import { installViewer } from "../embedding/install.mjs";
import { embeddingAssets } from "../verify-embedding.mjs";

const base = "https://portal.test/brain/";
const [checkout, ...engines] = process.argv.slice(2);
if (!checkout) throw new Error("Usage: node test/portal/check.mjs /path/to/cbrain [chromium webkit firefox]");
if (!engines.length) engines.push("chromium");
assert.ok(engines.every(engine => ["chromium", "firefox", "webkit"].includes(engine)));

function files(dist) {
  const assets = embeddingAssets(dist, base);
  function script(name, body) {
    assets.set(base + name, { contentType: "text/javascript", body });
  }
  // Read the reviewed Git blobs. The checkout can be on another branch.
  function pinned(blob, repo = checkout) {
    return execFileSync("git", ["--no-replace-objects", "-C", repo, "cat-file", "blob", blob],
      { env: { ...process.env, GIT_NO_LAZY_FETCH: "1" } });
  }
  script("jquery.js", pinned("066d72c7e3a2e836467229a2d9467389738b61aa"));
  script("ui.js", pinned("7d4ff1cec10c7258403b0777b27436db5a822ba0", import.meta.dirname));
  script("chosen.js", pinned("4ad164751dee339cadedd33813e5ddebe02543e6"));
  script("cbrain.js", pinned("bc117dcc0f5dcad4351a88746351ce971e672b61"));
  for (const name of ["panels.mjs", "host.mjs"]) script(name, readFileSync(new URL(name, import.meta.url)));
  const qc = (side, index) => `<div class="qc_panel qc_${side}_panel">
    <form class="ajax_form" data-target="#qc_${side}_panel" data-type="html">
      <div class="ajax_element" id="qc_${side}_panel" data-method="POST"
        data-url="./userfiles/quality_control_panel" data-data='{"index":${index},"target":"qc_${side}_panel"}'></div>
    </form></div>`;
  assets.get(base).body = `<!doctype html><meta charset="utf-8">
    <link rel="icon" href="./icon.svg"><link rel="stylesheet" href="./host.css">
    <script src="./jquery.js"></script><script src="./ui.js"></script>
    <body id="cbrain">
    <div id="cbrain-loading-templates" hidden><div class="loading-progress"><span>Loading</span></div></div>
    <select class="request_on_change" name="viewer" data-target="#userfile_viewer" data-url="./userfiles/7/display">
      <option>summary</option><option>scan</option></select>
    <div id="userfile_viewer"><div class="display_userfile">Summary</div></div>
    <button class="button hide_qc_panel">1 panel</button>
    <div id="quality_control_table">${qc("left", -1)}${qc("right", 0)}</div>
    <script src="./chosen.js"></script><script src="./cbrain.js"></script><script type="module" src="./host.mjs"></script>`;
  return assets;
}

const viewer = '<section data-brainbrowser><output aria-live="off"></output></section>';
function panel(id) {
  return `<div id="sub_viewer_${id}"><div class="ajax_onclick_show_element" id="link${id}"
    data-replace="sub_viewer_${id}" data-url="./userfiles/${id}/display?viewer=scan">
    <span class="sub_viewable_link">Synthetic ${id}</span></div></div>`;
}

async function verify(engine, assets) {
  const browser = await playwright[engine].launch();
  try {
    const page = await browser.newPage({ serviceWorkers: "block" });
    page.setDefaultTimeout(8000);
    const errors = [];
    page.on("pageerror", e => errors.push(e.message));
    page.on("console", e => { if (e.type() === "error") errors.push(e.text()); });
    page.on("requestfailed", request => errors.push(request.url()));
    await page.context().route("**/*", route => {
      const request = route.request();
      const url = request.url();
      if (assets.has(url)) return route.fulfill(assets.get(url));
      const html = body => route.fulfill({ contentType: "text/html", body });
      if (url === base + "userfiles/quality_control_panel" && request.method() === "POST") {
        const params = new URLSearchParams(request.postData());
        if (params.get("index") === "-1" && params.get("target") === "qc_left_panel") return html(panel(1));
        if (params.get("index") === "0" && params.get("target") === "qc_right_panel") return html(panel(2));
      }
      if ([1, 2, 7].some(id => url === base + "userfiles/" + id + "/display?viewer=scan")) return html(viewer);
      if (url === base + "userfiles/7/display?viewer=summary") return html("<p>Summary</p>");
      errors.push(url);
      return route.abort();
    });
    await page.goto(base);
    // Perform the clicks normally issued by the inline default QC partial.
    for (const id of [1, 2]) await page.locator("#link" + id).click();
    const countCallbacks = () => page.evaluate(() => portal.pauseAll());
    const left = page.locator("#qc_left_panel");
    const right = page.locator("#qc_right_panel");
    const ready = async host => host.getByText("122", { exact: true }).waitFor();
    const pixel = host => host.locator("canvas").evaluate(c => [...c.getContext("2d").getImageData(64, 64, 1, 1).data]);
    await ready(left);
    await ready(right);
    assert.deepEqual(await pixel(left), [140, 140, 140, 255]);
    await left.locator("canvas").press("ArrowRight");
    assert.deepEqual(await page.locator("output").allTextContents(), ["123", "122"]);
    await page.locator(".hide_qc_panel").click();
    await right.waitFor({ state: "hidden" });
    await page.locator(".hide_qc_panel").click();
    await ready(right);
    assert.deepEqual(await pixel(right), [140, 140, 140, 255]);
    assert.equal(await countCallbacks(), 2);

    // The real delegated change handler requests and installs a viewer, then
    // replaces it with a non-viewer fragment. The QC mounts must survive.
    const dropdown = page.locator("select");
    await dropdown.selectOption("scan", { force: true });
    await ready(page.locator("#userfile_viewer"));
    assert.equal(await countCallbacks(), 3);
    await dropdown.selectOption("summary", { force: true });
    await page.locator("#userfile_viewer p").waitFor();
    assert.equal(await countCallbacks(), 2);

    await page.evaluate(() => {
      const item = portal.get("qc_left_panel");
      item.hold = true;
      item.viewer.play(10);
      portal.old = item;
      portal.other = portal.get("qc_right_panel");
    });
    await page.waitForFunction(() => !!portal.old.release);
    // Simulate the jQuery UJS response at the boundary where cbrain.js
    // consumes the fragment. Repeat a notification on its parent as well.
    const replace = body => page.evaluate(html => {
      const target = jQuery("#qc_left_panel");
      target.closest("form").trigger("ajax:success", [html]);
      target.trigger("new_content");
    }, body);
    const cdp = engine === "chromium" ? await page.context().newCDPSession(page) : null;
    const memory = [];
    const updates = 100;
    for (let i = 1; i <= updates; i++) {
      await replace(viewer);
      await ready(left);
      if (i === 1) {
        assert.deepEqual(await page.evaluate(() => {
          const { old } = portal;
          old.release();
          delete portal.old;
          return [old.request.aborted, old.signal.aborted, old.viewer.disposed, old.viewer.playing];
        }), [true, true, true, false]);
      }
      assert.equal(await countCallbacks(), 2);
      if (cdp && i % 10 === 0) {
        await cdp.send("HeapProfiler.collectGarbage");
        const { usedSize, backingStorageSize } = await cdp.send("Runtime.getHeapUsage");
        memory.push({ update: i, heapBytes: usedSize, backingBytes: backingStorageSize,
          ...await cdp.send("Memory.getDOMCounters") });
      }
    }
    assert.equal(await page.evaluate(() => portal.other === portal.get("qc_right_panel")), true);
    assert.deepEqual(await pixel(left), [140, 140, 140, 255]);
    await right.locator("canvas").press("ArrowRight");
    assert.deepEqual(await page.locator("output").allTextContents(), ["122", "123"]);

    // An error or empty response may never trigger new_content.
    await page.evaluate(() => jQuery("#qc_left_panel").empty().length);
    assert.equal(await countCallbacks(), 1);
    await page.evaluate(() => { portal.stop(); portal.stop(); });
    await replace(viewer);
    assert.equal(await countCallbacks(), 0);
    assert.equal(await page.locator(".brainbrowser-viewer").count(), 0);
    const stats = await page.evaluate(() => portal.stats);
    assert.deepEqual(stats, { mounts: 3 + updates, disposed: 3 + updates, callbacks: 8 + 2 * updates, stale: 0, errors: [] });
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({ engine, version: browser.version(), updates, stats, memory }));
  } finally {
    await browser.close();
  }
}

const temp = mkdtempSync(join(tmpdir(), "brainbrowser-portal-"));
try {
  const assets = files(installViewer(temp));
  for (const engine of engines) await verify(engine, assets);
} finally {
  rmSync(temp, { recursive: true, force: true });
}
