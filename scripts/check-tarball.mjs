// SPDX-License-Identifier: AGPL-3.0-or-later
// Shared by the two offline consumer tests, run from their package roots.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, posix } from "node:path";

const json = path => JSON.parse(readFileSync(path, "utf8"));
const hash = path => createHash("sha256").update(readFileSync(path)).digest("hex");

export function installCandidate(directory) {
  const manifest = json("package.json");
  assert.equal(manifest.private, true);
  assert.equal(manifest.dependencies, undefined);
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
  const viewer = manifest.name === "@brainbrowser/viewer";
  const expected = ["LICENSE", "README.md", "package.json"];
  for (const group of viewer ? ["viewer", "geometry"] : ["geometry"]) {
    const source = "../" + group;
    const out = viewer ? "dist/" + group + "/" : "dist/";
    const input = viewer ? "dist/source/" + group + "/" : "";
    for (const file of readdirSync(source).filter(name => name.endsWith(".mts") || name === "tsconfig.json")) {
      expected.push(input + file);
      assert.equal(hash(join(installed, input, file)), hash(join(source, file)));
      if (!file.endsWith(".mts")) continue;
      for (const extension of [".mjs", ".d.mts"]) {
        const target = out + file.slice(0, -4) + extension;
        expected.push(target, target + ".map");
        const map = json(join(installed, target + ".map"));
        assert.deepEqual(map.sources.map(name => posix.join(dirname(target), map.sourceRoot ?? "", name)), [input + file]);
      }
    }
  }
  const actual = readdirSync(installed, { recursive: true, withFileTypes: true })
    .filter(file => !file.isDirectory())
    .map(file => join(file.parentPath, file.name).slice(installed.length + 1).replaceAll("\\", "/"));
  assert.deepEqual(actual.sort(), expected.sort(), "Package must contain only the intended modules, sources and notices");
  assert.equal(hash(join(installed, "LICENSE")), hash("../../LICENSE"));
  return installed;
}
