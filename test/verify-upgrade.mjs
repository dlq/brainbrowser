// SPDX-License-Identifier: AGPL-3.0-or-later
// Recreate a known previous archive from local Git history. Only the pinned
// revision is executed. No branch checkout, registry or published package.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const revision = "85eb6d3e407113a850d0875625a7fe302c150925";
const expected = "ca15b5e629bc6d5eb16974b85954c1dfddd269e663ddb549e2c43ade74c2478a";
const root = resolve(import.meta.dirname, "..");
const engines = process.argv.slice(2);
if (!engines.length) engines.push("chromium");
for (const engine of engines) assert.ok(["chromium", "firefox", "webkit"].includes(engine));

function pack(base) {
  const cwd = join(base, "src/viewer");
  const args = ["pack", "--offline", "--silent", "--pack-destination", scratch];
  const name = execFileSync("npm", args, { cwd, encoding: "utf8" }).trim();
  assert.match(name, /^brainbrowser-viewer-[\w.-]+\.tgz$/);
  return join(scratch, name);
}

const scratch = mkdtempSync(join(tmpdir(), "bb-upgrade-"));
try {
  const input = execFileSync("git", ["archive", revision, "LICENSE", "scripts/prepare-viewer.mjs",
    "src/geometry", "src/viewer"], { cwd: root });
  execFileSync("tar", ["-xf", "-"], { cwd: scratch, input });
  // Reuse local build tools. A different compiler or npm must still
  // reproduce the trusted archive byte-for-byte before either test runs.
  mkdirSync(join(scratch, "test"));
  symlinkSync(join(root, "test/node_modules"), join(scratch, "test/node_modules"), "junction");
  const previous = pack(scratch);
  assert.equal(createHash("sha256").update(readFileSync(previous)).digest("hex"), expected);
  const candidate = pack(root);
  assert.notEqual(previous, candidate, "Bump the viewer version when changing a private archive");
  for (const engine of engines) {
    for (const file of ["verify-rollback.mjs", "verify-raster.mjs"]) {
      execFileSync(process.execPath, [join(import.meta.dirname, file), previous, candidate],
        { env: { ...process.env, BROWSER_ENGINE: engine }, stdio: "inherit" });
    }
  }
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
