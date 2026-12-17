// SPDX-License-Identifier: AGPL-3.0-or-later
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { installCandidate } from "../../../scripts/check-tarball.mjs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const consumer = mkdtempSync(join(tmpdir(), "brainbrowser-geometry-"));
const run = (args, cwd) => execFileSync(process.execPath, args, { cwd, stdio: "inherit" });
try {
  // Exercise prepack, then test an actual install outside this checkout.
  writeFileSync(join(consumer, "package.json"), '{"private":true,"type":"module"}');
  const manifest = JSON.parse(readFileSync("package.json", "utf8"));
  installCandidate(consumer);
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
