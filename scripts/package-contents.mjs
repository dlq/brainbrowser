// SPDX-License-Identifier: AGPL-3.0-or-later
// Both the raw archive inspector and the offline installation tests use
// the same file list. Derive it from sources, never from generated dist.
import { writeReference } from "./api-reference.mjs";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, posix } from "node:path";

// A matching tarball can reproduce a damaged notice. Revisit these pins
// with the package review whenever the project's terms change.
const license = "AGPL-3.0-or-later";
const licenseSha256 = "f6d95a08e9bf34f0131eab7c44b09628a67be3e9e2158f19405990b0df0873f5";
const noticeSha256 = {
  viewer: "d4dc9be66fcfd95cd4c75e191468b87503a88dafd9b088596182b4565dd3c2fa",
  geometry: "6409e9a72b3beab16b94a3b9c0dd4cb9a803354f1419ec05208d620a5b616547"
};

export function packageFiles(root, id, manifest) {
  assert(["geometry", "viewer"].includes(id));
  assert.equal(manifest.name, "@brainbrowser/" + id);
  assert(/^[0-9]+\.[0-9]+\.[0-9]+-dev\.[0-9]+$/.test(manifest.version), "Expected private candidate version");
  assert.equal(manifest.private, true);
  assert.equal(manifest.license, license);
  for (const key of ["dependencies", "optionalDependencies", "bundleDependencies", "bundledDependencies", "peerDependencies"]) {
    assert.equal(manifest[key], undefined, "Unexpected runtime dependency field " + key);
  }
  for (const key of ["preinstall", "install", "postinstall"]) {
    assert.equal(manifest.scripts?.[key], undefined, "Unexpected " + key);
  }
  const dir = "src/" + id;
  const expected = new Map([["LICENSE", "LICENSE"], ["README.md", dir + "/README.md"],
    ["NOTICE.txt", dir + "/NOTICE.txt"],
    ["package.json", dir + "/package.json"], ["dist/api.html", dir + "/dist/api.html"]]);
  const viewer = id === "viewer";
  for (const group of viewer ? ["geometry", "viewer"] : ["geometry"]) {
    const input = viewer ? "dist/source/" + group + "/" : "";
    const output = viewer ? "dist/" + group + "/" : "dist/";
    for (const file of readdirSync(join(root, "src", group))) {
      if (!file.endsWith(".mts") && file !== "tsconfig.json") continue;
      expected.set(input + file, "src/" + group + "/" + file);
      if (!file.endsWith(".mts")) continue;
      for (const ext of [".mjs", ".mjs.map", ".d.mts", ".d.mts.map"]) {
        const target = output + file.slice(0, -4) + ext;
        expected.set(target, dir + "/" + target);
      }
    }
  }
  // A declaration or source map can be present in the tarball but cannot
  // serve an ESM import. Check both sides of each public entry point.
  const entry = viewer ? "./dist/viewer/index.mjs" : "./dist/index.mjs";
  assert.equal(manifest.exports?.["."], entry, "Missing or incorrect root export");
  for (const [key, target] of Object.entries(manifest.exports)) {
    assert(typeof target === "string" && target.startsWith("./dist/") && target.endsWith(".mjs") &&
      expected.has(target.slice(2)), "Invalid runtime export " + key);
    const types = target.replace(/\.mjs$/, ".d.mts");
    assert(expected.has(types.slice(2)), "Missing declaration for " + key);
    if (key === ".") assert.equal(manifest.types, types, "Mismatched root declaration");
  }
  return expected;
}

// Dist and the tarball can agree even when both contain stale outputs.
// Recompile just the matching source and config files in a new directory.
// Never execute a package script or unpack archive content here.
export function verifyBuild(root, id, expected) {
  const viewer = id === "viewer";
  const compiler = join(root, viewer ? "test" : "src/geometry", "node_modules/typescript/bin/tsc");
  const project = "src/" + id;
  const scratch = mkdtempSync(join(tmpdir(), "brainbrowser-rebuild-"));
  try {
    for (const source of expected.values()) {
      if (source.startsWith(project + "/dist/")) continue;
      const target = join(scratch, source);
      mkdirSync(dirname(target), { recursive: true });
      copyFileSync(join(root, source), target);
      if (source === "LICENSE" || source === project + "/NOTICE.txt") {
        const digest = createHash("sha256").update(readFileSync(target)).digest("hex");
        assert.equal(digest, source === "LICENSE" ? licenseSha256 : noticeSha256[id],
          "Changed package " + posix.basename(source));
      } else if (source.endsWith(".mts")) {
        assert.equal(readFileSync(target, "utf8").split(/\r?\n/, 1)[0], "// SPDX-License-Identifier: " + license,
          "Missing or changed SPDX notice in " + source);
      }
    }
    const args = [compiler, "-p", ".", "--outDir", "dist"];
    if (viewer) args.push("--sourceRoot", "../source");
    execFileSync(process.execPath, args, { cwd: join(scratch, project), stdio: ["ignore", "inherit", "inherit"] });
    writeReference(scratch, id);
    for (const [file, source] of expected) {
      if (!source.startsWith(project + "/dist/")) continue;
      const output = readFileSync(join(scratch, source));
      assert(output.equals(readFileSync(join(root, source))), "Independent TypeScript build differs at " + source);
      if (file.endsWith(".map")) {
        const map = JSON.parse(output);
        const input = file.replace(/^dist\//, viewer ? "dist/source/" : "").replace(/(?:\.mjs|\.d\.mts)\.map$/, ".mts");
        assert.deepEqual(map.sources.map(path => posix.join(posix.dirname(file), map.sourceRoot ?? "", path)), [input]);
      }
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}
