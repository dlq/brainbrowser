// SPDX-License-Identifier: AGPL-3.0-or-later
// After npm run pack:local and npm ci --prefix test/integrations.
// Exercise private host output in scratch space. Never stage it for Pages.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";
import { sample } from "../../examples/consumer/sample.mjs";
import { packageFiles } from "../../scripts/package-contents.mjs";

const root = resolve(import.meta.dirname, "../..");
const credit = readFileSync(join(root, "license-header.txt"), "utf8");
const change = "16–19 December 2026 · The dlq/brainbrowser fork added the TypeScript geometry library and viewer.";
const viridis = "Viridis colour data (CC0) by Nathaniel J. Smith, Stefan van der Walt and Eric Firing.";
const entries = {
  viewer: `
    import { createViewer, readScalarImage } from "@brainbrowser/viewer";
    export async function show(node, bytes) {
      const v = createViewer(node);
      await v.load(bytes);
      return v;
    }
    export async function inspect(bytes) {
      return (await readScalarImage(bytes)).sample({ space: "storedVoxel", xyz: [24, 24, 24] }, 0);
    }`,
  geometry: `
    import { decodeNifti, measureVoxel } from "@brainbrowser/geometry";
    export async function inspect(bytes) {
      return measureVoxel(decodeNifti(bytes), { space: "storedVoxel", xyz: [24, 24, 24] }, [0]).samples[0].value;
    }`
};

async function check(dir, id, contents) {
  const { version } = JSON.parse(readFileSync(join(root, "src", id, "package.json")));
  const archive = join(root, "build", id, "brainbrowser-" + id + "-" + version + ".tgz");
  writeFileSync(join(dir, "package.json"), '{"private":true,"type":"module"}');
  const [command, ...args] = process.env.npm_execpath ? [process.execPath, process.env.npm_execpath] : ["npm"];
  execFileSync(command, [...args, "install", "--offline", "--ignore-scripts", "--no-audit", "--no-fund",
    "--no-save", "--no-package-lock", "--cache", join(dir, "cache"), archive], { cwd: dir, timeout: 45000 });
  const installed = join(dir, "node_modules", "@brainbrowser", id);
  const manifest = JSON.parse(readFileSync(join(installed, "package.json")));
  assert.equal(manifest.version, version);
  writeFileSync(join(dir, "app.mjs"), contents);

  const component = manifest.name + " " + version;
  const banner = "/*! BrainBrowser component " + component + " | SPDX-License-Identifier: " + manifest.license +
    " | See NOTICE.txt, LICENSE and source/ */";
  const outdir = join(dir, "web");
  const options = {
    absWorkingDir: dir, entryPoints: ["app.mjs"], platform: "browser", format: "esm", target: "es2022",
    outdir, bundle: true, splitting: true, minify: true
  };
  // Report the default. A future bundler may preserve more notices.
  const plain = (await build({ ...options, write: false })).outputFiles.filter(f => f.path.endsWith(".js"));
  const notices = plain.filter(f => f.text.includes("SPDX-License-Identifier: " + manifest.license));
  await build({ ...options, banner: { js: banner } });
  const chunks = readdirSync(outdir).filter(f => f.endsWith(".js"));
  assert.ok(chunks.includes("app.js"));
  if (id === "viewer") assert.ok(chunks.some(f => f.startsWith("volume3d-")), "Missing lazy 3D chunk");
  for (const chunk of chunks) assert.ok(readFileSync(join(outdir, chunk), "utf8").startsWith(banner), chunk);

  // This host supplies the historical credit from the checkout. The package
  // files below cover BrainBrowser only, excluding host code and build tools.
  const noticePath = join(outdir, "NOTICE.txt");
  const credits = id === "viewer" ? change + "\n" + viridis : change;
  writeFileSync(noticePath, "BrainBrowser component " + component + "\n" + credits + "\n\nHistorical credit\n" + credit);
  const notice = readFileSync(noticePath, "utf8");
  assert.ok(notice.includes(change) && notice.endsWith(credit));
  assert.match(notice, /Copyright \(C\) 2011[\s\S]*McGill University/);
  if (id === "viewer") assert.ok(notice.includes(viridis));
  let sources = 0;
  for (const [path, original] of packageFiles(root, id, manifest)) {
    if (path !== "LICENSE" && (!original.startsWith("src/") || original.includes("/dist/"))) continue;
    const output = path === "LICENSE" ? join(outdir, path) : join(outdir, "source", original);
    mkdirSync(dirname(output), { recursive: true });
    copyFileSync(join(installed, path), output);
    assert.deepEqual(readFileSync(output), readFileSync(join(root, original)), path);
    if (original.endsWith(".mts")) sources++;
  }
  const { inspect } = await import(pathToFileURL(join(outdir, "app.js")));
  assert.equal(await inspect(sample()), 144);
  console.log(id, version, "default SPDX chunks", notices.length + "/" + plain.length,
    "verified " + chunks.length + " banners, NOTICE.txt, LICENSE, " + sources + " sources and voxel 144");
}

for (const [id, contents] of Object.entries(entries)) {
  const dir = mkdtempSync(join(tmpdir(), "private host "));
  try { await check(dir, id, contents); }
  finally { rmSync(dir, { recursive: true, force: true }); }
}
