// SPDX-License-Identifier: AGPL-3.0-or-later
// Opt-in smoke test for two trusted local viewer archives. Install the
// packages offline in separate hosts and exchange JSON sessions and findings.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import playwright from "playwright";
import { embeddingAssets } from "./verify-embedding.mjs";
import { verifyPairedRollback } from "./verify-paired-rollback.mjs";

const engine = process.env.BROWSER_ENGINE ?? "chromium";
const archives = process.argv.slice(2);
assert.ok(["chromium", "webkit", "firefox"].includes(engine));
assert.equal(archives.length, 2, "Pass the previous and candidate viewer tarballs, in that order");
const root = mkdtempSync(join(tmpdir(), "bb-rollback-"));
let browser;

async function install(file, id) {
  const cwd = join(root, id);
  mkdirSync(cwd);
  writeFileSync(join(cwd, "package.json"), '{"private":true}');
  const archive = resolve(file);
  const digest = createHash("sha256").update(readFileSync(archive)).digest("hex");
  const args = ["install", "--offline", "--ignore-scripts", "--no-package-lock", "--no-save",
    "--no-fund", "--no-audit", "--cache", join(cwd, "cache"), archive];
  if (process.env.npm_execpath) execFileSync(process.execPath, [process.env.npm_execpath, ...args], { cwd });
  else execFileSync("npm", args, { cwd });
  const pkg = join(cwd, "node_modules/@brainbrowser/viewer");
  const manifest = JSON.parse(readFileSync(join(pkg, "package.json"), "utf8"));
  assert.equal(manifest.name, "@brainbrowser/viewer");
  console.log(id, manifest.version, digest);
  const entry = createRequire(join(cwd, "client.mjs")).resolve("@brainbrowser/viewer/geometry");
  const geometry = await import(pathToFileURL(entry));
  return { digest, dist: join(pkg, "dist"), version: manifest.version, geometry };
}

async function check({ dist, version }, record, overlay = null, addLayer = false, tinted = null) {
  const url = "https://rollback.test/app/";
  const assets = embeddingAssets(dist, url);
  assets.get(url).body = '<!doctype html><title>Rollback</title><main></main>';
  const page = await browser.newPage();
  try {
    await page.route("**/*", route => {
      const file = assets.get(route.request().url());
      return file ? route.fulfill(file) : route.abort();
    });
    await page.goto(url);
    return await page.evaluate(async ({ saved, overlay, addLayer, tinted, refuseTint }) => {
      const { createViewer, readScalarImage } = await import("./vendor/viewer/index.mjs");
      const host = document.querySelector("main");
      const viewer = createViewer(host);
      const source = { id: "ramp", revision: "1" };
      const bytes = new Uint8Array(await (await fetch("./ramp.nii")).arrayBuffer());
      try {
        await viewer.load(bytes, { mode: "paged", maxBytes: 704, chunkBytes: 160 });
        const binding = (overlay || addLayer) && viewer.setOverlay && {
          image: await readScalarImage(new Blob([bytes])), registration: "same-world",
          source: { id: "mask", revision: "1" }
        };
        if (overlay) {
          let rejected = false;
          try { await viewer.restore(source, overlay); } catch { rejected = true; }
          if (!rejected || viewer.selection.frame !== 0) throw Error("Lost overlay during rollback");
          if (binding) {
            await viewer.restore(source, overlay, binding);
            if (viewer.selection.overlay?.value !== 121) throw Error("Lost slice label during rollback");
            if (tinted && refuseTint) {
              rejected = false;
              try { await viewer.restore(source, tinted, binding); } catch { rejected = true; }
              if (!rejected || JSON.stringify(viewer.capture(source)) !== JSON.stringify(overlay)) {
                throw Error("Ignored 3D setting or changed state");
              }
            } else if (tinted) {
              await viewer.restore(source, tinted, binding);
              if (JSON.stringify(viewer.capture(source)) !== JSON.stringify(tinted)) throw Error("Lost 3D tint");
            }
          }
        }
        if (saved) {
          let rejected = false;
          const before = JSON.stringify(viewer.capture(source));
          try { await viewer.restore({ ...source, revision: "changed" }, saved); }
          catch { rejected = true; }
          if (!rejected) throw Error("Unexpected revision accepted");
          if (JSON.stringify(viewer.capture(source)) !== before) throw Error("Rejected revision changed the view");
          await viewer.restore(source, saved);
        } else {
          viewer.setPosition({ space: "storedVoxel", xyz: [1, 2, 1] });
          await viewer.setFrame(3);
          viewer.setDisplay({ layout: "axial", window: [0, 4096], zoom: 1.25,
            convention: "radiological", colorMap: "hot", cursor: false });
        }
        const { frame, worldMM, storedVoxel, value } = viewer.selection;
        const session = JSON.parse(JSON.stringify(viewer.capture(source)));
        const png = await viewer.exportPNG(256);
        const result = { frame, worldMM, storedVoxel, value, session, image: png.size > 0 && png.type };
        if (overlay) result.replayedLayer = Boolean(binding);
        if (addLayer && binding) {
          // Resolve the layer independently in the installed package. Its
          // pinned frame stays at zero while the base remains on frame three.
          const layer = { ...binding, frame: 0, opacity: 1, style: { kind: "labels", color: [0,255,0] } };
          viewer.setOverlay(layer);
          result.layered = JSON.parse(JSON.stringify(viewer.capture(source)));
          await viewer.reset();
          await viewer.restore(source, result.layered, binding);
          if (viewer.selection.value !== 3121 || viewer.selection.overlay?.value !== 121) {
            throw Error("Changed registered sample after restoring");
          }
          viewer.setOverlay({ ...layer, volume: "tint" });
          result.withTint = JSON.parse(JSON.stringify(viewer.capture(source)));
        }
        return result;
      } finally {
        viewer.dispose();
        if (host.childElementCount) throw Error("Stale DOM after rollback");
      }
    }, { saved: record, overlay, addLayer, tinted, refuseTint: version === "0.0.0-dev.8" });
  } finally {
    await page.close();
  }
}

try {
  const prior = await install(archives[0], "previous");
  const candidate = await install(archives[1], "candidate");
  assert.notEqual(prior.digest, candidate.digest, "Compare distinct builds");
  verifyPairedRollback(prior, candidate);
  browser = await playwright[engine].launch();
  const expected = { frame: 3, worldMM: [1, 2, 1], storedVoxel: [1, 2, 1], value: 3121, image: "image/png" };
  const first = await check(prior, null);
  assert.deepEqual(first, { ...expected, session: first.session });
  const { layered, withTint, ...upgraded } = await check(candidate, first.session, null, true);
  assert.deepEqual(upgraded, first);
  if (layered) assert.equal(layered.overlay.value, 121);
  if (process.env.BB_REQUIRE_TINT === "1") assert.equal(withTint?.overlay.volume, "tint");
  const tinted = withTint?.overlay.volume ? withTint : null;
  const { replayedLayer, ...restored } = await check(prior, upgraded.session, layered, false, tinted);
  assert.deepEqual(restored, first);
  if (layered) assert.equal(replayedLayer, !/^0\.0\.0-dev\.[0-7]$/.test(prior.version));
  console.log(engine, "verified upgrade and plain session rollback" +
    (layered ? ", unresolved overlay refusal" : "") + (replayedLayer ? ", layer replay" : "") +
    (replayedLayer && tinted ? (prior.version === "0.0.0-dev.8" ? ", 3D tint refusal" : ", 3D tint replay") : ""));
} finally {
  await browser?.close();
  rmSync(root, { recursive: true, force: true });
}
