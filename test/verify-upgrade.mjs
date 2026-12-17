// SPDX-License-Identifier: AGPL-3.0-or-later
// Recreate a known previous archive from local Git history. Only the pinned
// revision is executed. No branch checkout, registry or published package.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const revision = "9a23239d81244e3b8725351faf83c3f51b82a065";
const expected = "848b69097bf7ecde8007e1872eaa740468674eaf1c6c396de37dc9629fc2e3cd";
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
        { env: { ...process.env, BROWSER_ENGINE: engine, BB_REQUIRE_OVERLAY: "1" }, stdio: "inherit" });
    }
  }
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
