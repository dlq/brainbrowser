// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const consumer = mkdtempSync(join(tmpdir(), "brainbrowser-geometry-"));
const npm = process.env.npm_execpath;
const run = (args, cwd) => execFileSync(process.execPath, args, { cwd, stdio: "inherit" });
try {
  // Exercise prepack, then test an actual install outside this checkout.
  run([npm, "pack", "--loglevel=error", "--pack-destination", consumer], process.cwd());
  writeFileSync(join(consumer, "package.json"), '{"private":true,"type":"module"}');
  const manifest = JSON.parse(readFileSync("package.json", "utf8"));
  const [archive] = readdirSync(consumer).filter(name => name.endsWith(".tgz"));
  assert.ok(archive, "npm pack produced a tarball");
  run([npm, "install", "--offline", "--ignore-scripts", "--no-audit", "--no-fund", "./" + archive], consumer);
  const installed = join(consumer, "node_modules", manifest.name);
  assert.deepEqual(readFileSync(join(installed, "LICENSE")), readFileSync("../../LICENSE"));
  for (const file of Object.values(manifest.exports)) {
    const name = file.slice("./dist/".length, -".mjs".length);
    assert.deepEqual(readFileSync(join(installed, name + ".mts")), readFileSync(name + ".mts"));
    for (const extension of [".mjs", ".mjs.map", ".d.mts", ".d.mts.map"]) {
      assert.ok(readFileSync(join(installed, "dist", name + extension)).length);
    }
  }
  for (const file of ["consumer.mjs", "consumer.mts", "sample.mts"]) {
    copyFileSync(join("scripts", file), join(consumer, file));
  }
  const specifiers = Object.keys(manifest.exports).map(key => manifest.name + key.slice(1));
  run(["--input-type=module", "--eval", "for (const id of process.argv.slice(1)) await import(id);", ...specifiers], consumer);
  run(["consumer.mjs"], consumer);
  // Compile and execute a typed client of the installed NIfTI bridge.
  run([resolve("node_modules/typescript/bin/tsc"), "--strict", "--noEmitOnError", "--outDir", "compiled", "--module", "NodeNext",
    "--target", "ES2022", "--lib", "ES2022", "consumer.mts", "sample.mts"], consumer);
  run(["compiled/sample.mjs"], consumer);
  console.log("Installed ESM and strict TypeScript consumers passed.");
} finally {
  rmSync(consumer, { recursive: true, force: true });
}
