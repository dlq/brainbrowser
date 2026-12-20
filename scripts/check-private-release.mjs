// SPDX-License-Identifier: AGPL-3.0-or-later
// Use only the local tarballs from test:candidate. No publishing mode, registry
// credentials, lifecycle scripts or inherited npm configuration.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { inspectArchive } from "./archive-contents.mjs";
import { packageFiles } from "./package-contents.mjs";

const root = resolve(import.meta.dirname, "..");
const json = path => JSON.parse(readFileSync(path, "utf8"));
export function checkMetadata(manifest, id) {
  assert.equal(manifest.private, true, "Previews must stay private");
  assert.equal(manifest.name, "@brainbrowser/" + id);
  assert.match(manifest.version, /^0\.0\.0-dev\.\d+$/);
  assert.equal(manifest.publishConfig, undefined, "Unexpected publication settings");
  for (const hook of ["prepublish", "prepublishOnly", "publish", "postpublish"]) {
    assert.equal(manifest.scripts?.[hook], undefined, "Unexpected " + hook + " hook");
  }
  assert.equal(manifest.repository?.type, "git");
  assert.equal(manifest.repository.url, "git+https://github.com/dlq/brainbrowser.git");
  assert.equal(manifest.repository.directory, "src/" + id);
  const site = "https://dlq.ca/brainbrowser/";
  assert.equal(manifest.homepage, site + (id === "geometry" ? "geometry.html" : ""));
  assert.equal(manifest.bugs?.url, site + "troubleshooting.html#ask-for-help");
}

export function checkReceipt(pkg, bytes, receipt) {
  assert.equal(receipt?.id, pkg.name + "@" + pkg.version);
  assert.equal(receipt.size, pkg.bytes);
  assert.equal(receipt.integrity, "sha512-" + createHash("sha512").update(bytes).digest("base64"));
  const files = receipt.files.map(f => [f.path, f.size]);
  assert.deepEqual(files.sort(), pkg.members.map(m => [m.path.slice("package/".length), m.bytes]).sort());
}

// Exercise the proposed version without making a publishable manifest.
// Only the version and its two documentation references may differ.
export function betaManifest(preview, number = 1) {
  checkMetadata(preview, "viewer");
  assert(number === 1 || number === 2, "Unexpected rehearsal version");
  return { ...preview, version: "1.0.0-beta." + number };
}

export function packBeta(scratch, pkg, preview, offline, number) {
  const manifest = betaManifest(preview, number);
  const stage = join(scratch, "viewer");
  const expected = new Map(pkg.members.map(m => [m.path, m.sha256]));
  for (const [file, source] of packageFiles(root, "viewer", preview)) {
    let bytes = readFileSync(join(root, source));
    if (["package.json", "README.md", "dist/api.html"].includes(file)) {
      assert.equal(createHash("sha256").update(bytes).digest("hex"), expected.get("package/" + file), file);
      const text = bytes.toString();
      assert(text.includes(preview.version), "Missing viewer version in " + file);
      bytes = Buffer.from(text.replaceAll(preview.version, manifest.version));
      expected.set("package/" + file, createHash("sha256").update(bytes).digest("hex"));
    }
    const target = join(stage, file);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, bytes);
  }
  assert.deepEqual(json(join(stage, "package.json")), manifest);
  const file = "brainbrowser-viewer-" + manifest.version + ".tgz";
  offline(stage, "pack", "--pack-destination", scratch, "--silent");
  const bytes = readFileSync(join(scratch, file));
  const members = inspectArchive(file, bytes, expected, 32 * 1024 * 1024);
  return { manifest, file, bytes, members };
}

export function privateTools(scratch) {
  const env = {
    PATH: process.env.PATH, SystemRoot: process.env.SystemRoot,
    HOME: scratch, USERPROFILE: scratch, TMPDIR: scratch, TEMP: scratch, TMP: scratch
  };
  const run = (cwd, ...args) => execFileSync(process.execPath, args, { cwd, env, stdio: "inherit" });
  const flags = ["--ignore-scripts", "--no-audit", "--no-fund", "--no-update-notifier",
    "--userconfig", join(scratch, "user.npmrc"), "--globalconfig", join(scratch, "global.npmrc")];
  const offline = (cwd, ...args) => execFileSync(process.execPath, [
    process.env.npm_execpath, ...args, ...flags, "--offline", "--cache", join(cwd, "cache"),
    "--registry=https://registry.invalid/"
  ], { cwd, env, encoding: "utf8", timeout: 45000 });
  function checkConsumer(cwd, manifest) {
    assert.deepEqual(json(join(cwd, "node_modules", manifest.name, "package.json")), manifest);
    copyFileSync(join(root, "test/private-build/consumer.mjs"), join(cwd, "consumer.mjs"));
    copyFileSync(join(root, "test/nifti1-fixture.js"), join(cwd, "nifti1-fixture.cjs"));
    run(cwd, "consumer.mjs", manifest.name, manifest.version);
  }
  return { env, flags, run, offline, checkConsumer };
}

function check(pkg, beta = false) {
  const id = pkg.name.split("/")[1];
  const archive = join(root, pkg.path);
  const preview = json(join(root, "src", id, "package.json"));
  checkMetadata(preview, id);
  const scratch = mkdtempSync(join(tmpdir(), "brainbrowser-" + id + "-"));
  try {
    const install = mkdtempSync(join(scratch, "install-"));
    const ci = mkdtempSync(join(scratch, "ci-"));
    const { run, offline, checkConsumer } = privateTools(scratch);

    // Inspect exactly the bytes we will install. Never accept flags from the caller.
    const original = readFileSync(archive);
    assert.equal(createHash("sha256").update(original).digest("hex"), pkg.sha256, "Candidate changed");
    const { manifest, file, bytes, members } = beta ? packBeta(scratch, pkg, preview, offline) :
      { manifest: preview, file: basename(archive), bytes: original, members: pkg.members };
    const { name, version } = manifest;
    if (!beta) writeFileSync(join(scratch, file), bytes);
    const output = offline(scratch, "publish", "--dry-run", "--tag=next", "--json", "--loglevel=error", "./" + file);
    const receipt = JSON.parse(output)[name];
    checkReceipt({ name, version, bytes: bytes.length, members }, bytes, receipt);
    console.log(receipt.id, "offline npm dry run passed", receipt.integrity);

    writeFileSync(join(install, "package.json"), '{"private":true,"type":"module"}');
    writeFileSync(join(install, file), bytes);
    offline(install, "install", "./" + file);
    assert.deepEqual(json(join(install, "package.json")).dependencies, { [name]: "file:" + file });
    const lock = json(join(install, "package-lock.json"));
    assert.deepEqual(Object.keys(lock.packages).sort(), ["", "node_modules/" + name]);
    assert.equal(lock.packages["node_modules/" + name].integrity, receipt.integrity);

    // Relocate just the app manifest, lock and tarball. No installed modules or warm cache.
    for (const entry of ["package.json", "package-lock.json", file]) {
      copyFileSync(join(install, entry), join(ci, entry));
    }
    offline(ci, "ci");
    for (const cwd of [install, ci]) checkConsumer(cwd, manifest);

    // Resolve declarations for every entry point, even ones the typed client doesn't use.
    const entries = Object.keys(manifest.exports).map((key, i) =>
      `export * as api${i} from ${JSON.stringify(name + key.slice(1))};`);
    writeFileSync(join(ci, "entries.mts"), entries.join("\n"));
    const viewer = id === "viewer";
    const client = viewer ? "test/viewer-types.mts" : "src/geometry/scripts/sample.mts";
    copyFileSync(join(root, client), join(ci, "client.mts"));
    const tsc = join(root, "test/node_modules/typescript/bin/tsc");
    run(ci, tsc, "--strict", "--noEmitOnError", "--module", "NodeNext", "--target", "ES2022",
      "--lib", viewer ? "ES2022,DOM,DOM.Iterable" : "ES2022", "entries.mts", "client.mts");
    run(ci, "client.mjs");
    console.log(name, version, "offline install, clean npm ci and strict TypeScript client passed");
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

export function committedInventory() {
  const inventory = JSON.parse(execFileSync(process.execPath, [join(root, "scripts/candidate-inventory.mjs")],
    { cwd: root, encoding: "utf8", maxBuffer: 8 * 1024 * 1024 }));
  assert.deepEqual(inventory.source.differingPaths, [], "Rehearse a committed candidate");
  return inventory;
}

if (import.meta.main) {
  assert.equal(process.argv.length, 2, "The private rehearsal accepts no arguments");
  assert(process.env.npm_execpath, "Run npm run test:release");
  const inventory = committedInventory();
  for (const pkg of inventory.packages) check(pkg);
  check(inventory.packages.find(pkg => pkg.name === "@brainbrowser/viewer"), true);
  console.log("Private rehearsal passed at", inventory.source.commit, "without publication");
}
