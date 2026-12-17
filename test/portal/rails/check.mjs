// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import playwright from "playwright";
import { installViewer } from "../../embedding/install.mjs";
import { embeddingAssets } from "../../verify-embedding.mjs";
import { reviewCheck } from "./review-check.mjs";

const base = "https://portal.test/";
const [checkout, ...args] = process.argv.slice(2);
const handoff = args[0] === "--finding";
const finding = handoff ? args[1] : undefined;
if (!checkout || (handoff && !finding)) {
  throw new Error("Usage: node test/portal/rails/check.mjs ../cbrain [--finding DIR] [chromium webkit firefox]");
}
const engines = handoff ? args.slice(2) : args;
if (!engines.length) engines.push("chromium");
assert.ok(engines.every(engine => ["chromium", "webkit", "firefox"].includes(engine)));

function files(dist, jquery) {
  const assets = embeddingAssets(dist, base);
  assets.delete(base);
  assets.set(base + "userfiles/ramp.nii", assets.get(base + "ramp.nii"));
  assets.delete(base + "ramp.nii");
  const script = (path, body) => assets.set(base + path, { contentType: "text/javascript", body });
  function pinned(id, repo = checkout) {
    const bytes = execFileSync("git", ["--no-replace-objects", "-C", repo, "cat-file", "blob", id],
      { env: { ...process.env, GIT_NO_LAZY_FETCH: "1" } });
    assert.equal(createHash("sha1").update(`blob ${bytes.length}\0`).update(bytes).digest("hex"), id);
    return bytes;
  }
  script("ui.js", pinned("7d4ff1cec10c7258403b0777b27436db5a822ba0", import.meta.dirname));
  script("chosen.js", pinned("4ad164751dee339cadedd33813e5ddebe02543e6"));
  script("cbrain.js", pinned("bc117dcc0f5dcad4351a88746351ce971e672b61"));
  for (const name of ["jquery.js", "jquery_ujs.js"]) script(name, readFileSync(join(jquery, name)));
  for (const name of ["panels.mjs", "host.mjs"]) script(name, readFileSync(new URL("../" + name, import.meta.url)));
  if (finding) script("review.mjs", readFileSync(new URL("./review.mjs", import.meta.url)));
  return assets;
}

async function verify(engine, dist) {
  const args = ["exec", "ruby", join(import.meta.dirname, "serve.rb"), checkout];
  if (finding) args.push(finding);
  const rails = spawn("bundle", args, {
    env: { ...process.env, BUNDLE_GEMFILE: join(import.meta.dirname, "Gemfile"), BUNDLE_FROZEN: "true",
      BUNDLE_AUTO_INSTALL: "false", BUNDLE_DISABLE_VERSION_CHECK: "true" },
    stdio: ["pipe", "pipe", "inherit"]
  });
  const stopped = once(rails, "close");
  const replies = createInterface({ input: rails.stdout })[Symbol.asyncIterator]();
  async function receive() {
    const { done, value } = await replies.next();
    assert.ok(!done, "Rails fixture stopped unexpectedly");
    return JSON.parse(value);
  }
  function send(request) {
    rails.stdin.write(JSON.stringify(request) + "\n");
    return receive();
  }
  let browser;
  try {
    const assets = files(dist, (await receive()).jquery);
    browser = await playwright[engine].launch();
    const page = await browser.newPage({ serviceWorkers: "block" });
    page.setDefaultTimeout(8000);
    const errors = [], displays = [], targets = [];
    const review = finding && reviewCheck();
    let submissions = 0;
    page.on("pageerror", error => errors.push(error.message));
    page.on("console", event => {
      if (event.type() === "error" && !review?.expectedDenial(event)) errors.push(event.text());
    });
    page.on("requestfailed", request => errors.push(request.url()));
    await page.context().route("**/*", async route => {
      const request = route.request();
      const url = request.url();
      if (request.method() === "GET" && assets.has(url)) return route.fulfill(assets.get(url));
      try {
        assert.ok(url.startsWith(base), "Unexpected origin");
        const path = url.slice(base.length - 1);
        const method = request.method();
        const body = request.postData();
        const { accept, "x-requested-with": xhr, "x-csrf-token": token } = request.headers();
        if (path === "/userfiles/quality_control_panel") {
          assert.equal(xhr, "XMLHttpRequest");
          assert.ok(token);
          const params = new URLSearchParams(body);
          assert.deepEqual(params.getAll("file_ids[]"), review?.active ? ["6"] : ["1", "2", "3"]);
          if (params.has("target")) {
            targets.push(params.get("target"));
          } else {
            // UJS serializes form fields, not the form's data-target selector.
            const action = submissions % 2 ? "previous" : "next";
            assert.ok(params.has(action));
            assert.equal(params.get("index"), action === "next" ? "1" : "2");
            submissions++;
          }
        } else if (path.includes("/display?")) {
          assert.equal(xhr, "XMLHttpRequest");
          displays.push(Number(path.split("/")[2]));
        }
        // The Ruby process only dispatches the fixed paths and methods.
        const response = await send({ method, path, body, accept, xhr, token });
        if (response.bytes !== undefined) return route.fulfill(review.artifact(path, response));
        return route.fulfill({ contentType: "text/html", body: response.body });
      } catch (error) {
        errors.push(error.message);
        return route.abort();
      }
    });
    try {
      await page.goto(base);
      await page.getByRole("button", { name: "Start QC" }).click();
      const ready = id => page.locator(`[data-brainbrowser="${id}"]`).getByText("122", { exact: true }).waitFor();
      await ready(1);
      await ready(2);
      await page.locator("#qc_left_panel canvas").press("ArrowRight");
      assert.deepEqual(targets.sort(), ["qc_left_panel", "qc_right_panel"]);
      assert.deepEqual(displays.sort(), [1, 2]);
      await page.evaluate(() => { portal.first = portal.get("qc_left_panel"); });
      // Actual UJS form submissions. Keep the left viewer selected while
      // the right viewer alternates between the shared and public files.
      const updates = 100;
      for (let i = 0; i < updates; i++) {
        const action = i % 2 ? "previous" : "next";
        await page.locator(`#qc_right_panel input[name="${action}"]`).click();
        const id = i % 2 ? 2 : 3;
        await ready(id);
        assert.equal(displays[i + 2], id);
        assert.equal(await page.evaluate(() => portal.pauseAll()), 2);
      }
      assert.equal(displays.length, updates + 2);
      assert.equal(submissions, updates);
      assert.deepEqual(await page.locator("output").allTextContents(), ["123", "122"]);
      assert.equal(await page.evaluate(() => portal.first === portal.get("qc_left_panel")), true);
      await page.evaluate(() => portal.stop());
      assert.equal(await page.evaluate(() => portal.pauseAll()), 0);
      const stats = await page.evaluate(() => portal.stats);
      assert.deepEqual(stats, { mounts: updates + 2, disposed: updates + 2, callbacks: 2 * updates, stale: 0, errors: [] });
      const result = { engine, version: browser.version(), submissions, displays: displays.length, stats };
      if (review) {
        result.finding = await review.verify(page, base, send);
        assert.deepEqual(displays.slice(updates + 2), [6]);
        assert.deepEqual(targets.slice(2), ["qc_left_panel"]);
      }
      assert.deepEqual(errors, []);
      return result;
    } catch (error) {
      if (errors.length) console.error(errors);
      throw error;
    }
  } finally {
    rails.stdin.end();
    await browser?.close();
    assert.equal((await stopped)[0], 0);
  }
}

const temp = mkdtempSync(join(tmpdir(), "brainbrowser-qc-"));
try {
  const dist = installViewer(temp);
  for (const engine of engines) console.log(JSON.stringify(await verify(engine, dist)));
} finally {
  rmSync(temp, { recursive: true, force: true });
}
