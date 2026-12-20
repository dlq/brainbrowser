// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { gzipSync } from "node:zlib";
import nifti from "./nifti1-fixture.js";

// Keep the installed examples verbatim, supplying the host's DOM, file,
// registration and pick callbacks. The application supplies Three.js.
export async function checkViewerExamples(dir, browser) {
  const pkg = join(dir, "node_modules/@brainbrowser/viewer");
  const readme = readFileSync(join(pkg, "README.md"), "utf8");
  const blocks = [...readme.matchAll(/^```(js|ts)\n([\s\S]*?)\n```$/gm)];
  const code = lang => blocks.filter(match => match[1] === lang).map(match => match[2]);
  assert.deepEqual([code("ts").length, code("js").length], [5, 7], "Review new viewer examples");
  const [mount, centre, playback, mask, png] = code("ts");
  const [language, load, measure, finding, mesh, lines, split] = code("js");

  // The first block also supplies createViewer. The mask block imports Viewer.
  writeFileSync(join(dir, "readme.mts"), `
${mount}
const element = document.querySelector("main")!;
${centre}
${playback}
${mask}
async function save() {
  ${png}
  return image;
}
export { viewer, attachPlayback, showMask, save };
`);
  execFileSync(process.execPath, [resolve("test/node_modules/typescript/bin/tsc"),
    "--strict", "--module", "nodenext", "--target", "es2022", "readme.mts"], { cwd: dir, stdio: "inherit" });

  const scripts = {
    "language.mjs": `
${language}
const english = viewer.locale;
viewer.setLocale("fr-CA", frCA);
export const result = [english, viewer.locale, offset, stamp];
viewer.dispose();`,
    "scan.mjs": `
import { createViewer } from "@brainbrowser/viewer";
import { viewer, attachPlayback, showMask, save } from "./readme.mjs";
const url = "./reflected.nii.gz", signal = new AbortController().signal;
const values = [], console = { log: value => values.push(value) };
${measure}
${load}
stop();
const { storedVoxel, rasVoxel, worldMM } = viewer.selection;
const button = document.querySelector("button");
const detach = attachPlayback(viewer, button);
const labels = [button.textContent];
button.click();
await Promise.resolve();
labels.push(button.textContent);
button.click();
await Promise.resolve();
labels.push(button.textContent);
detach();
await viewer.setFrame(3);
const file = new File([await (await fetch(url)).blob()], "scan.nii.gz");
const otherViewer = createViewer(document.querySelector("aside"));
await otherViewer.load(file);
const noteElement = document.querySelector("output");
${finding}
await showMask(viewer, file, signal);
const png = await save();
export const result = [storedVoxel[0], rasVoxel[0], worldMM[0], values, labels,
  noteElement.textContent, otherViewer.selection.frame, otherViewer.selection.value,
  viewer.selection.overlay.value, png.type, png.size > 0];
otherViewer.dispose();
viewer.dispose();`,
    "shapes.mjs": `
const scene = new THREE.Scene();
const raycaster = new THREE.Raycaster(new THREE.Vector3(0.1, 0.1, 2), new THREE.Vector3(0, 0, -1));
const vertices = new Float32Array([0,0,0, 1,0,0, 0,1,0]);
const indices = new Uint16Array([0,1,2]), values = [0.75, 0.5, 0.25];
const model = { vertices, shapes: [{ indices: new Uint16Array([0,1]) }] };
export const result = [];
function showOriginalVertex(index, point, scalar) { result.push(index, scalar); }
function showEndpoints(pair, index) { result.push(pair, index); }
${mesh}
${lines}
result.push(scene.children.length);`,
    "split.mjs": `
import * as THREE from "three";
const scene = new THREE.Scene();
// The medial view shifts the left part by -100 and separateHalves adds -5.
const raycaster = new THREE.Raycaster(new THREE.Vector3(-105, 0.9, 2), new THREE.Vector3(0, 0, -1));
const vertices = new Float32Array([0,-1,-1, 0,1,-1, 0,0,1, 1,-1,-1, 1,1,-1, 1,0,1]);
const leftIndices = new Uint16Array([0,1,2]), rightIndices = new Uint16Array([3,4,5]);
export const result = [];
function showVertex(part, index) { result.push(part, index); }
${split}
result.push(scene.children.length);`
  };
  const archive = gzipSync(Buffer.from(nifti.navigation([-2, 0, 0, 2.5])));
  const { name, exports } = JSON.parse(readFileSync(join(pkg, "package.json"), "utf8"));
  const imports = Object.fromEntries(Object.entries(exports).map(([path, file]) => [name + path.slice(1), file]));
  imports.three = "./three.module.js";
  const page = await browser.newPage();
  const base = "https://viewer.test/";
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  try {
    await page.route("**/*", route => {
      const url = route.request().url();
      if (!url.startsWith(base)) return route.abort();
      const file = url.slice(base.length);
      if (!file) return route.fulfill({ contentType: "text/html", body: `<!doctype html>
        <script type="importmap">${JSON.stringify({ imports })}</script>
        <main></main><aside></aside><button></button><output></output>` });
      if (Object.hasOwn(scripts, file)) return route.fulfill({ contentType: "text/javascript", body: scripts[file] });
      if (file === "reflected.nii.gz") return route.fulfill({ body: archive });
      if (file === "readme.mjs") return route.fulfill({ path: join(dir, file) });
      if (/^three\.(module|core)\.js$/.test(file)) return route.fulfill({ path: join("test/node_modules/three/build", file) });
      if (/^dist\/(viewer|geometry)\/[\w-]+\.mjs$/.test(file)) return route.fulfill({ path: join(pkg, file) });
      return route.abort();
    });
    await page.goto(base);
    const run = file => page.evaluate(async file => (await import("./" + file)).result, file);
    const [en, fr, offset, stamp] = await run("language.mjs");
    assert.deepEqual([en, fr, offset], ["en-CA", "fr-CA", "2,5\u00a0s"]);
    assert.match(stamp, /2024/);
    // Intensity = 20 + i + 2j + 3k + 4t. At (15,20,12), frame 3
    // measures 123 and the fixed frame-zero overlay measures 111.
    assert.deepEqual(await run("scan.mjs"), [15, 16, -62, [111], ["Play", "Pause", "Play"],
      "Check this point", 3, 123, 111, "image/png", true]);
    assert.equal(await page.locator("canvas").count(), 0);
    assert.deepEqual(await run("shapes.mjs"), [0, 0.75, [0, 1], 0, 0]);
    assert.deepEqual(await run("split.mjs"), ["left", 2, 0]);
    assert.deepEqual(errors, []);
    console.log("Installed viewer README examples passed");
  } finally {
    await page.close();
  }
}
