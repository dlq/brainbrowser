// SPDX-License-Identifier: AGPL-3.0-or-later
// Compile into a clean, self-contained package with sources for both the DOM
// layer and the dependency-free measurement library.
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { resolve } from "node:path";

const viewer = resolve(import.meta.dirname, "../src/viewer");
const destination = resolve(viewer, "dist");
rmSync(destination, { recursive: true, force: true });
mkdirSync(resolve(viewer, "../../build/viewer"), { recursive: true });
copyFileSync(resolve(viewer, "../../LICENSE"), resolve(viewer, "LICENSE"));
execFileSync(process.execPath, [
  resolve(viewer, "../../test/node_modules/typescript/bin/tsc"),
  "-p", viewer, "--outDir", destination, "--sourceRoot", "../source"
], { stdio: "inherit" });
for (const name of ["geometry", "viewer"]) {
  const source = resolve(viewer, "..", name);
  const out = resolve(destination, "source", name);
  mkdirSync(out, { recursive: true });
  for (const file of readdirSync(source)) {
    if (file.endsWith(".mts") || file === "tsconfig.json") copyFileSync(resolve(source, file), resolve(out, file));
  }
}
