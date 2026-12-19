// SPDX-License-Identifier: AGPL-3.0-or-later
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { installCandidate } from "./check-tarball.mjs";

const dir = mkdtempSync(join(tmpdir(), "brainbrowser-viewer-"));
const run = (...args) => execFileSync(process.execPath, args, { cwd: dir, stdio: "inherit" });
try {
  writeFileSync(join(dir, "package.json"), '{"private":true,"type":"module"}');
  installCandidate(dir);
  copyFileSync(resolve("../../test/viewer-types.mts"), join(dir, "client.mts"));
  run(resolve("../../test/node_modules/typescript/bin/tsc"), "--strict", "--module", "nodenext", "--target", "ES2022", "client.mts");
  run("client.mjs");
  // Only the optional surface host brings Three.js declarations. Keep
  // these out of the dependency-free client and the packed artifacts.
  symlinkSync(resolve("../../test/node_modules/@types"), join(dir, "node_modules/@types"), "junction");
  copyFileSync(resolve("../../test/surface-types.mts"), join(dir, "surface-types.mts"));
  run(resolve("../../test/node_modules/typescript/bin/tsc"), "--strict", "--module", "nodenext",
    "--exactOptionalPropertyTypes", "--noUncheckedIndexedAccess", "--declaration", "--emitDeclarationOnly",
    "surface-types.mts");
  console.log("Installed viewer typed client and all headless imports passed.");
} finally {
  rmSync(dir, { recursive: true, force: true });
}
