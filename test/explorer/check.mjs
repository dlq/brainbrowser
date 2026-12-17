// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { launchGraphicsBrowser } from "../graphics-browser.mjs";
import { nativeAssets, verifyNative } from "./sidebar.mjs";
import { installViewer } from "../embedding/install.mjs";
import { embeddingAssets } from "../verify-embedding.mjs";

const source = "10cde4f7b747c8ab97c9766cd6238edaafdf1e78";
const base = "https://explorer.test/";
const [checkout, ...args] = process.argv.slice(2);
if (!checkout) throw Error("Pass the read-only BIDS Explorer checkout, optional --control and engines");
const control = args.includes("--control");
const engines = args.filter(a => a !== "--control");
if (!engines.length) engines.push("chromium");
assert.ok(engines.every(e => ["chromium", "firefox", "webkit"].includes(e)));

function compile(dist, read, add) {
  // Check the browser contract against the installed declarations and the
  // host's own ViewerAdapter interface. Both relative paths match the routes.
  const root = join(scratch, "contract");
  for (const dir of ["prototype/web", "src/core", "src/test", "src/webview"]) {
    mkdirSync(join(root, dir), { recursive: true });
  }
  symlinkSync(dist, join(root, "vendor"), "junction");
  const { sharedBids, sharedViewer } = JSON.parse(read("module-boundaries.json"));
  const paths = [
    ...sharedBids.map(name => "src/core/" + name),
    ...sharedViewer.map(name => "src/webview/" + name),
    "src/test/viewerFixture", "src/webview/niftiStream", "src/webview/niftiClient",
    "src/webview/imageViewClient", "src/webview/signalPlotClient",
    ...["viewer", "provider", "bids-explorer", "synthetic", "descriptions", "niivue"].map(n => "prototype/web/" + n)
  ];
  for (const path of paths) writeFileSync(join(root, path + ".ts"), read(path + ".ts"));
  const adapters = ["adapter", "native"];
  for (const name of adapters) copyFileSync(new URL(name + ".mts", import.meta.url), join(root, "prototype/web/" + name + ".mts"));
  const types = "src/webview/imageViewTypes.d.ts";
  writeFileSync(join(root, types), read(types));
  const tsc = (...args) => execFileSync(process.execPath, [join(import.meta.dirname, "../node_modules/typescript/bin/tsc"),
    "--module", "esnext", "--moduleResolution", "bundler", "--target", "ES2022", ...args], { cwd: root, stdio: "inherit" });
  tsc("--strict", ...adapters.map(name => "prototype/web/" + name + ".mts"));
  for (const name of adapters) {
    const path = "prototype/web/" + name + ".mjs";
    add(path, readFileSync(join(root, path)));
  }
  add("prototype/web/brainbrowser.js", 'export { openBrainBrowser } from "./adapter.mjs";');
  // Transpile only the selected host modules. The host has its own type
  // checks, package dependencies and build. None are invoked here.
  tsc("--noCheck", "--noResolve", ...paths.map(path => path + ".ts"));
  for (const path of paths) add(path + ".js", readFileSync(join(root, path + ".js")));
}

function assets(dist) {
  const files = embeddingAssets(dist, base);
  const add = (path, body, contentType = "text/javascript") => files.set(base + path, { body, contentType });
  const git = (...args) => execFileSync("git", ["--no-replace-objects", "-C", checkout, ...args],
    { env: { ...process.env, GIT_NO_LAZY_FETCH: "1" } }).toString();
  const read = path => git("cat-file", "blob", source + ":" + path);
  compile(dist, read, add);
  nativeAssets(read, add);
  for (const path of ["prototype/web/viewer.css", "prototype/web/explorer.css"]) add(path, read(path), "text/css");
  add("prototype/web/viewer.html", read("prototype/web/viewer.html"), "text/html");
  for (const path of git("ls-tree", "-r", "--name-only", source, "prototype/icons").trim().split("\n")) {
    if (path.endsWith(".svg")) add(path.replace("prototype/", "prototype/web/"), read(path), "image/svg+xml");
  }
  add("prototype/web/icons/imaging.svg", read("media/icons/imaging-light.svg"), "image/svg+xml");
  add("stream.mjs", readFileSync(new URL("stream.mjs", import.meta.url)));
  if (control) {
    const js = readFileSync(join(checkout, "node_modules/@niivue/niivue/dist/index.js"));
    assert.equal(createHash("sha256").update(js).digest("hex"),
      "d6c2be4feb1ad53b2ac76b4196da8d8fd2263b662b511c55ca0fd127eb6a6532", "Expected NiiVue 0.69.0");
    add("prototype/vendor/niivue.js", js);
  }
  add("", '<!doctype html><meta charset="utf-8"><link rel="icon" href="./icon.svg"><body>', "text/html");
  return files;
}

// Reproduce docs/research/evidence.md at RAS voxel (9,17,8). The two
// extra affines change only the header. All expected values are computed
// from stored indices, never from the renderer's inverse transform.
const voxel = [9,17,8];
const cases = [
  { name: "native", stored: [9,17,8], world: [-14,-7.5,-12], pixel: [198,284], first: 87, right: 88 },
  { name: "reflected", stored: [22,17,8], world: [-76,-7.5,-12], pixel: [198,284], first: 100, right: 99,
    matrix: [-2,0,0,-32, 0,2.5,0,-50] },
  { name: "permuted", stored: [17,30,8], world: [-107,-16,-12], pixel: [138,243], first: 121, right: 119,
    matrix: [0,-2.5,0,-32, 2,0,0,-50] }
];

async function open(page, matrix) {
  await page.evaluate(async rows => {
    await import("./prototype/web/bids-explorer.js");
    const { syntheticProvider } = await import("./prototype/web/synthetic.js");
    const provider = syntheticProvider();
    const explorer = document.createElement("bids-explorer");
    explorer.provider = { ...provider, async read(...args) {
      const bytes = await provider.read(...args);
      if (rows && args[0].path.endsWith(".nii")) {
        const header = new DataView(bytes);
        rows.forEach((v,i) => header.setFloat32(280 + i * 4, v, true));
      }
      return bytes;
    }};
    document.body.replaceChildren(explorer);
  }, matrix);
  await page.locator("#backend").selectOption("BrainBrowser");
  const folder = "sub-01/ses-01/func", scan = folder + "/sub-01_ses-01_task-rest_bold.nii";
  for (const path of ["sub-01", "sub-01/ses-01", folder]) {
    await page.locator('[data-path="' + path + '"]').click();
  }
  await page.locator('[data-acquisition="' + scan + '"]').click();
  await page.locator('[data-path="' + scan + '"]').click();
}

async function inspect(page, backend, { name, stored, world, pixel, first, right }) {
  if (backend !== "BrainBrowser") await page.locator("#backend").selectOption(backend);
  await page.getByText(backend + " ready.", { exact: true }).waitFor();
  assert.equal(page.frames().length, 2);
  assert.match(await page.getByRole("row", { name: /EchoTime/ }).textContent(), /0\.031.*0\.028/);
  const frame = page.frameLocator("iframe");
  const get = id => frame.locator("#" + id);
  const go = async (space, coordinates) => {
    await get("space").selectOption(space);
    for (const [i, axis] of ["x","y","z"].entries()) {
      await frame.locator("input[name=" + axis + "]").fill(String(coordinates[i]));
    }
    await frame.getByRole("button", { name: "Go", exact: true }).click();
  };
  async function verify(t) {
    assert.equal(await get("voxel-position").textContent(), "Voxel " + voxel.join(", "));
    assert.equal(await get("voxel-physical").textContent(), "Physical " + world.join(", ") + " mm");
    assert.equal(await get("frame-position").textContent(), (t + 1) + " / 8");
    const value = first + 4 * t;
    assert.equal(await get("voxel-value").textContent(), "Value " + value);
    const x = Number(await get("signal-cursor").getAttribute("x1"));
    assert.ok(Math.abs(x - (5 + 440 * t / 7)) < 1e-6);
    if (backend === "BrainBrowser") {
      const axial = frame.locator('canvas[data-plane="axial"]');
      assert.deepEqual(await axial.evaluate((c, [x,y]) =>
        [...c.getContext("2d").getImageData(x,y,1,1).data], pixel), [value, value, value, 255]);
      assert.ok((await axial.getAttribute("aria-description")).startsWith(
        "Stored voxel " + stored.join(", ") + ". Frame " + t + ". Value " + value + "."));
    }
  }
  await go("voxel", voxel);
  await get("signal").waitFor();
  assert.match(await get("signal-label").textContent(), /Time \(s\).*NIfTI header/);
  const trace = (await get("signal-path").getAttribute("d")).split(" ");
  assert.equal(trace.length, 16);
  for (let t = 0; t < 8; t++) {
    assert.ok(Math.abs(Number(trace[2 * t + 1]) - (65 - 60 * t / 7)) < 1e-6);
    if (t) await get("frame").press("ArrowRight");
    await verify(t);
  }
  await go("voxel", [0,0,0]);
  assert.equal(await get("voxel-value").textContent(), "Value 0");
  await go("physical", world);
  await verify(7);
  await go("physical", [1000,0,0]);
  await get("position-error").waitFor();
  await verify(7);
  if (name === "native") {
    await get("playback-rate").selectOption("10");
    await get("play").click();
    await frame.getByText("8 / 8", { exact: true }).waitFor();
    assert.equal(await get("play").textContent(), "Play");
    await verify(7);
  }
  if (backend === "BrainBrowser") {
    const canvas = frame.locator('canvas[data-plane="axial"]');
    await canvas.press("ArrowRight");
    assert.equal(await get("voxel-value").textContent(), "Value " + (right + 28));
    const rect = await canvas.boundingBox();
    await canvas.click({ position: { x: pixel[0] * rect.width / 512, y: pixel[1] * rect.height / 512 } });
    await verify(7);
  }
  console.log(backend, name, "RAS voxel", voxel, "mm", world, "frame 3", first + 12);
}

async function check(engine, files) {
  const browser = await launchGraphicsBrowser(engine);
  try {
    const page = await browser.newPage({ serviceWorkers: "block" });
    page.setDefaultTimeout(12000);
    const errors = [];
    page.on("pageerror", e => errors.push(e.message));
    await page.context().route("**/*", route => {
      const url = route.request().url();
      if (files.has(url)) return route.fulfill(files.get(url));
      errors.push(url);
      return route.abort();
    });
    await page.goto(base);
    for (const fixture of cases) {
      await open(page, fixture.matrix);
      await inspect(page, "BrainBrowser", fixture);
      if (control) await inspect(page, "NiiVue", fixture);
      await page.locator("bids-explorer").evaluate(el => el.remove());
      await page.waitForFunction(() => window.length === 0);
      console.log(engine, browser.version(), fixture.name, control ? "BrainBrowser and NiiVue" : "BrainBrowser");
    }
    // A rank-deficient sform has no unambiguous RAS voxel mapping. Fail
    // closed in this adapter even if stored-index viewing is possible.
    await open(page, [0,0,0,0, 0,2.5,0,-50]);
    await page.getByText(/Could not open scan.*unambiguous voxel orientation/).waitFor();
    assert.equal(await page.locator("iframe").count(), 0);
    await page.locator("bids-explorer").evaluate(el => el.remove());
    for (const version of [1, 2]) {
      for (const truncated of [false, true]) {
        for (const host of [true, false]) {
          const log = await page.evaluate(async options => (await import("./stream.mjs")).compareReaders(...options),
            [host, version, truncated]);
          assert.deepEqual(log, [[8,87,[-14,-7.5,-12],87], truncated ? ["rejected",0] : [8,115,[-14,-7.5,-12],115,14]]);
        }
      }
    }
    await verifyNative(page, base, engine, control, errors);
    assert.deepEqual(errors, []);
    console.log(engine, "verified both NIfTI-1/2 first-frame readers, selection recovery and truncated tail rejection");
  } finally {
    await browser.close();
  }
}

const scratch = mkdtempSync(join(tmpdir(), "brainbrowser-explorer-"));
try {
  const files = assets(installViewer(scratch));
  for (const engine of engines) await check(engine, files);
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
