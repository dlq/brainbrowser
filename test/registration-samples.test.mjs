// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import project from "../package.json" with { type: "json" };
import { verifySamples } from "./registration/check-samples.mjs";
import images from "./registration/sample-digests.json" with { type: "json" };

const commit = "a".repeat(40);
const viewer = { name: "@brainbrowser/viewer", version: "0.0.0-dev.53", sha256: "b".repeat(64) };
const inventory = {
  schemaVersion: 1, source: { commit, differingPaths: [] }, packages: [{ ...viewer, bytes: 1, private: true }]
};
const tools = {
  python: "3.14.0", nibabel: "5.5.0", numpy: "2.5.5",
  node: "v" + readFileSync(join(import.meta.dirname, "../.nvmrc"), "utf8").trim(),
  npm: project.packageManager.split("@")[1]
};
const report = { schemaVersion: 1, status: "verified", commit, viewer, tools, samplesPerOrder: 91962338, images };

test("a retained report must match the exact private candidate and pinned results", () => {
  assert.equal(verifySamples(report, inventory), report);
  for (const mutate of [
    r => r.status = "skipped",
    r => r.commit = "c".repeat(40),
    r => r.viewer.version = "0.0.0-dev.52",
    r => r.viewer.sha256 = "0".repeat(64),
    r => r.tools.npm = "0.0.0",
    r => r.tools.python = "3.13.0",
    r => r.tools.nibabel = "0.0.0",
    r => r.samplesPerOrder--,
    r => delete r.images["brain.mgz"],
    r => r.images["ribbon.mgz"].source = "d".repeat(64),
    r => r.images["functional.nii"].storedVoxel.shape[3]--,
    r => r.images["sym.nii.gz"].rasVoxel.sha256 = "e".repeat(64),
    r => r.images["structural.nii"].storedVoxel.sha256 = "f".repeat(64),
    r => r.path = "unexpected"
  ]) {
    const altered = structuredClone(report);
    mutate(altered);
    assert.throws(() => verifySamples(altered, inventory), assert.AssertionError, String(mutate));
  }
  const dirty = { ...inventory, source: { commit, differingPaths: ["package.json"] } };
  assert.throws(() => verifySamples(report, dirty), /differ/);
  assert.throws(() => verifySamples(report, { ...inventory, packages: [] }), /one viewer/);
});

test("a changed archive fails before npm, sampling or JSON output", t => {
  const dir = mkdtempSync(join(tmpdir(), "brainbrowser-tamper-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, "samples.json"), JSON.stringify({ tools, images }));
  writeFileSync(join(dir, "inventory.json"), JSON.stringify(inventory));
  writeFileSync(join(dir, "viewer.tgz"), "x");
  const script = join(import.meta.dirname, "registration/check-samples.mjs");
  const result = spawnSync(process.execPath, [script, dir, "inventory.json", "viewer.tgz"], {
    cwd: dir, encoding: "utf8", env: { ...process.env, PATH: dir }
  });
  assert.equal(result.status, 1);
  assert.equal(result.stdout, "");
  assert.match(result.stderr, /Unexpected viewer archive/);
});
