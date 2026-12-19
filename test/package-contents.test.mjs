// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { writeReference } from "../scripts/api-reference.mjs";
import { verifyInstalled } from "../scripts/check-tarball.mjs";
import { packageFiles, verifyBuild } from "../scripts/package-contents.mjs";

test("package entry points resolve to runtime modules with matching declarations", () => {
  const root = join(import.meta.dirname, "..");
  for (const id of ["geometry", "viewer"]) {
    const manifest = JSON.parse(readFileSync(join(root, "src", id, "package.json"), "utf8"));
    const entry = manifest.exports["."];
    const subpath = Object.keys(manifest.exports).find(key => key !== ".");
    const second = manifest.exports[subpath];
    assert.doesNotThrow(() => packageFiles(root, id, manifest));
    for (const change of [
      { exports: {} }, { exports: { [subpath]: second } },
      { exports: { ".": manifest.types } }, { exports: { ".": entry + ".map" } },
      { exports: { ".": entry, [subpath]: second + ".map" } },
      { exports: { ".": entry, [subpath]: "./dist/missing.mjs" } },
      { types: entry }, { types: second.replace(/\.mjs$/, ".d.mts") }
    ]) {
      assert.throws(() => packageFiles(root, id, { ...manifest, ...change }), /export|declaration/);
    }
  }
});

test("installed bytes, source files and an independent TypeScript build must agree", t => {
  // A two-module package built outside the checkout.
  const root = mkdtempSync(join(tmpdir(), "brainbrowser-contents-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const installed = join(root, "installed");
  const project = join(root, "src/viewer");
  const manifest = { name: "@brainbrowser/viewer", version: "0.0.0-dev.1", private: true,
    license: "AGPL-3.0-or-later", types: "./dist/viewer/index.d.mts", exports: { ".": "./dist/viewer/index.mjs" } };
  mkdirSync(join(root, "test"));
  symlinkSync(join(import.meta.dirname, "node_modules"), join(root, "test/node_modules"), "junction");
  for (const group of ["geometry", "viewer"]) {
    const dir = join(root, "src", group);
    mkdirSync(dir, { recursive: true });
    copyFileSync(join(import.meta.dirname, "../src", group, "tsconfig.json"), join(dir, "tsconfig.json"));
    const code = group === "geometry" ?
      "export const value = 321;\n" : 'export { value } from "../geometry/index.mjs";\n';
    writeFileSync(join(dir, "index.mts"), "// SPDX-License-Identifier: AGPL-3.0-or-later\n" + code);
  }
  copyFileSync(join(import.meta.dirname, "../LICENSE"), join(root, "LICENSE"));
  copyFileSync(join(import.meta.dirname, "../src/viewer/NOTICE.txt"), join(project, "NOTICE.txt"));
  const readme = "# Test\n[terms](LICENSE) [here](#test)";
  writeFileSync(join(project, "README.md"), readme);
  writeFileSync(join(project, "package.json"), JSON.stringify(manifest));
  execFileSync(process.execPath, [join(import.meta.dirname, "node_modules/typescript/bin/tsc"),
    "-p", ".", "--outDir", "dist", "--sourceRoot", "../source"], { cwd: project });
  writeReference(root, "viewer");
  const files = packageFiles(root, "viewer", manifest);
  for (const [file, source] of files) {
    mkdirSync(dirname(join(installed, file)), { recursive: true });
    copyFileSync(join(root, source), join(installed, file));
  }
  verifyInstalled(root, installed, files);
  verifyBuild(root, "viewer", files);
  // The upstream inputs and installed copies can lose the same notice.
  for (const [file, corrupt, message] of [
    ["LICENSE", text => text.slice(0, 100), /Changed package LICENSE/],
    ["NOTICE.txt", text => text.replace("McGill University", ""), /Changed package NOTICE/],
    ["dist/source/geometry/index.mts", text => text.slice(text.indexOf("\n") + 1), /SPDX.*geometry\/index/],
    ["dist/source/viewer/index.mts", text => text.replace("or-later", "only"), /SPDX.*viewer\/index/]
  ]) {
    const paths = [join(root, files.get(file)), join(installed, file)];
    const original = readFileSync(paths[0], "utf8");
    for (const path of paths) writeFileSync(path, corrupt(original));
    verifyInstalled(root, installed, files);
    assert.throws(() => verifyBuild(root, "viewer", files), message);
    for (const path of paths) writeFileSync(path, original);
  }
  // Matching source and installed bytes can still link outside the package.
  for (const dir of [project, installed]) writeFileSync(join(dir, "README.md"), "[terms](../../LICENSE)");
  assert.throws(() => verifyInstalled(root, installed, files), /outside documentation root/);
  for (const dir of [project, installed]) writeFileSync(join(dir, "README.md"), readme);
  for (const file of ["LICENSE", "NOTICE.txt", "README.md", "package.json", "dist/source/geometry/index.mts", "dist/api.html",
    "dist/viewer/index.mjs", "dist/viewer/index.mjs.map", "dist/geometry/index.d.mts", "dist/geometry/index.d.mts.map"]) {
    const target = join(installed, file);
    const original = readFileSync(target);
    writeFileSync(target, "changed");
    assert.throws(() => verifyInstalled(root, installed, files), /Changed installed file/);
    writeFileSync(target, original);
  }

  // A stale artifact copied into both places passes a byte comparison.
  for (const dir of [installed, project]) writeFileSync(join(dir, "dist/geometry/index.mjs"), "export const value = 0;");
  verifyInstalled(root, installed, files);
  assert.throws(() => verifyBuild(root, "viewer", files), /Independent TypeScript build differs.*index\.mjs/);
  writeFileSync(join(installed, "dist/scan.nii"), "unexpected");
  assert.throws(() => verifyInstalled(root, installed, files), /Unexpected installed package contents/);
  assert.throws(() => packageFiles(root, "viewer", { ...manifest, scripts: { install: "node index.mjs" } }),
    /Unexpected install/);
  assert.throws(() => packageFiles(root, "viewer", { ...manifest, dependencies: { runtime: "1" } }),
    /Unexpected runtime dependency/);
});
