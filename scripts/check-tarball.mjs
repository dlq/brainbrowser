// SPDX-License-Identifier: AGPL-3.0-or-later
// Shared by the two offline consumer tests, run from their package roots.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { packageFiles, verifyBuild } from "./package-contents.mjs";

const json = path => JSON.parse(readFileSync(path, "utf8"));
const hash = path => createHash("sha256").update(readFileSync(path)).digest("hex");

export function installCandidate(directory) {
  const manifest = json("package.json");
  const root = resolve("../..");
  const id = basename(process.cwd());
  const expected = packageFiles(root, id, manifest);
  const npm = (cwd, ...args) => execFileSync(process.execPath, [process.env.npm_execpath, ...args],
    { cwd, stdio: "inherit" });
  const archive = join(directory, manifest.name.slice(1).replace("/", "-") + "-" + manifest.version + ".tgz");
  function pack() {
    npm(process.cwd(), "pack", "--loglevel=error", "--pack-destination", directory);
    return hash(archive);
  }
  const digest = pack();
  assert.equal(pack(), digest, "Independent package builds must have the same bytes");
  console.log(manifest.name, manifest.version, "SHA-256", digest);
  npm(directory, "install", "--offline", "--ignore-scripts", "--no-audit", "--no-fund", archive);
  const installed = join(directory, "node_modules", manifest.name);
  verifyInstalled(root, installed, expected);
  verifyBuild(root, id, expected);
  return installed;
}

export function verifyInstalled(root, installed, expected) {
  const actual = readdirSync(installed, { recursive: true, withFileTypes: true })
    .filter(file => !file.isDirectory())
    .map(file => {
      assert(file.isFile(), "Unexpected package entry " + file.name);
      return join(file.parentPath, file.name).slice(installed.length + 1).replaceAll("\\", "/");
    });
  assert.deepEqual(actual.sort(), [...expected.keys()].sort(), "Unexpected installed package contents");
  for (const [target, source] of expected) {
    assert.equal(hash(join(installed, target)), hash(join(root, source)), "Changed installed file " + target);
  }
  // A repository-relative link can work in the checkout but break after npm install.
  execFileSync(process.execPath, [join(import.meta.dirname, "check-docs.mjs"), installed], { stdio: "pipe" });
}
