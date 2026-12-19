// SPDX-License-Identifier: AGPL-3.0-or-later
// Compare an installed viewer against the independent atlas.py references.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { installViewer } from "../embedding/install.mjs";
import { launchGraphicsBrowser } from "../graphics-browser.mjs";
import { embeddingAssets } from "../embedding/assets.mjs";

const [directory, ...engines] = process.argv.slice(2);
if (!engines.length) throw Error("Pass the atlas.py directory and at least one browser");
assert.ok(engines.every(name => ["chromium", "firefox", "webkit"].includes(name)));
const sha256 = bytes => createHash("sha256").update(bytes).digest("hex");
const { sources, fiducials } = JSON.parse(readFileSync(join(directory, "reference.json")));
const base = "https://atlas.test/";
const scans = [
  ["res-01_T1w", fiducials.first, 10000],
  ["sym", fiducials.second, 100]
];

// atlas.py checks the oriented 193 × 229 × 193 mm grid. Project voxel
// centres into the 448 px image area without using the viewer's geometry.
function panels([i, j, k], radio) {
  const pixel = (offset, longest = 229) => Math.floor(256 + offset * 448 / longest);
  const x = radio ? 96 - i : i - 96;
  const lr = radio ? "R, right L" : "L, right R";
  return [
    ["axial", k, pixel(x), pixel(114 - j), lr + ", top A, bottom P"],
    ["coronal", j, pixel(x, 193), pixel(96 - k, 193), lr + ", top S, bottom I"],
    ["sagittal", i, pixel(114 - j), pixel(96 - k), "A, right P, top S, bottom I"]
  ];
}

async function checkPanels(page, expected, radio, gray, label) {
  const voxel = expected.storedVoxel;
  const selection = () => page.evaluate(() => {
    const { storedVoxel, rasVoxel, worldMM, value, frame } = viewer.selection;
    return { storedVoxel, rasVoxel, worldMM, value, frame };
  });
  assert.deepEqual(await selection(), expected, label);
  for (const [plane, slice, x, y, directions] of panels(voxel, radio)) {
    const message = label + " " + plane;
    const canvas = page.locator('canvas[data-plane="' + plane + '"]');
    const hit = await canvas.evaluate((node, [x, y]) => {
      const { left, top, width, height } = node.getBoundingClientRect();
      const rgba = [...node.getContext("2d").getImageData(x, y, 1, 1).data];
      return { left, top, width, height, rgba, name: node.getAttribute("aria-label") };
    }, [x, y]);
    assert.equal(hit.name, plane + " slice " + slice + ". Left " + directions + ".", message);
    assert.deepEqual(hit.rgba, [gray, gray, gray, 255], message);
    assert.deepEqual([hit.width, hit.height], [512, 512], message);
    // Stay on the same slice but require the click to move both axes.
    const depth = { axial: 2, coronal: 1, sagittal: 0 }[plane];
    const adjacent = voxel.map((n, axis) => axis === depth ? n : n + 1);
    await page.evaluate(xyz => viewer.setPosition({ space: "storedVoxel", xyz }), adjacent);
    assert.deepEqual((await selection()).storedVoxel, adjacent, message);
    // MouseEvent coordinates are integral. For a fractional panel
    // origin, the first integer inside the requested pixel rounds up.
    await page.mouse.click(Math.ceil(hit.left) + x, Math.ceil(hit.top) + y);
    assert.deepEqual(await selection(), expected, message);
  }
}

async function checkScan(page, [name, ref, high], otherFinding) {
  const buffer = readFileSync(join(directory, name + ".nii.gz"));
  const source = { id: "template", revision: sha256(buffer) };
  assert.equal(source.revision, sources[name]);
  assert.deepEqual(ref.ids, Array.from({ length: 32 }, (_, i) => String(i + 1)));
  const findings = [];
  for (const radio of [false, true]) {
    await page.goto(base);
    await page.setInputFiles("input", { name: name + ".nii.gz", mimeType: "application/gzip", buffer });
    // Start the second mount with a different window so the pixel check
    // also verifies that the finding restored the intensity range.
    await page.evaluate(async ({ high, radio }) => {
      const { createViewer } = await import("./vendor/viewer/index.mjs");
      window.viewer = createViewer(document.querySelector("main"), {
        display: { cursor: false, window: [0, radio ? 1 : high] }
      });
      await viewer.load(document.querySelector("input").files[0]);
    }, { high, radio });
    assert.equal(await page.locator("canvas").count(), 3);
    if (!radio && otherFinding) {
      // Both scans have identical geometry. Reject the previous scan's
      // finding by revision before attempting to restore its sample.
      const before = await page.evaluate(() => viewer.selection);
      await assert.rejects(
        page.evaluate(({ source, otherFinding }) =>
          viewer.restoreFinding(source, JSON.parse(otherFinding)), { source, otherFinding }),
        /Source or revision has changed/
      );
      assert.deepEqual(await page.evaluate(() => viewer.selection), before);
    }
    for (const [index, id] of ref.ids.entries()) {
      const label = name + " AFID " + id + (radio ? " radiological" : " neurological");
      const voxel = ref.centres[index];
      const expected = { storedVoxel: voxel, rasVoxel: voxel, worldMM: ref.world[index], value: ref.values[index], frame: 0 };
      const gray = Math.round(255 * expected.value / high);
      if (!radio) {
        const saved = await page.evaluate(({ xyz, source, id }) => {
          viewer.setPosition({ space: "worldMM", xyz });
          return JSON.stringify(viewer.captureFinding(source, "AFID " + id));
        }, { xyz: ref.xyz[index], source, id });
        findings.push(saved);
      } else {
        const note = await page.evaluate(async ({ source, saved }) => {
          const restored = await viewer.restoreFinding(source, JSON.parse(saved));
          // The portable finding omits cursor visibility. Hide the
          // restored crosshair before sampling the underlying image.
          viewer.setDisplay({ convention: "radiological", cursor: false });
          return restored.note;
        }, { source, saved: findings[index] });
        assert.equal(note, "AFID " + id, label);
      }
      await checkPanels(page, expected, radio, gray, label);
    }
    await page.evaluate(() => viewer.dispose());
    assert.equal(await page.locator("canvas").count(), 0);
  }
  console.log(name, source.revision, findings.length, "findings reopened, 3 planes × 2 conventions verified");
  return findings[0];
}

async function verify(engine, assets) {
  const browser = await launchGraphicsBrowser(engine);
  try {
    console.log(engine, browser.version());
    const page = await browser.newPage({ serviceWorkers: "block", viewport: { width: 1600, height: 640 } });
    const errors = [];
    page.on("pageerror", e => errors.push(e.message));
    await page.context().route("**/*", route => {
      const asset = assets.get(route.request().url());
      if (asset && route.request().method() === "GET") return route.fulfill(asset);
      errors.push(route.request().url());
      return route.abort();
    });
    let previous;
    for (const scan of scans) previous = await checkScan(page, scan, previous);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}

const temp = mkdtempSync(join(tmpdir(), "bb-afids-"));
try {
  const assets = embeddingAssets(installViewer(temp), base);
  const host = join(temp, "host");
  const archive = readdirSync(host).find(file => file.endsWith(".tgz"));
  console.log(archive, sha256(readFileSync(join(host, archive))));
  assets.get(base).body = '<!doctype html><link rel="icon" href="icon.svg"><link rel="stylesheet" href="host.css">' +
    '<input type="file"><main></main>';
  assets.get(base + "host.css").body = "main { width: 1540px }";
  for (const engine of engines) await verify(engine, assets);
} finally {
  rmSync(temp, { recursive: true, force: true });
}
