// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

test("link validation extracts visible heading tokens and keeps duplicate suffixes", t => {
  const root = mkdtempSync(join(tmpdir(), "brainbrowser-doc-links-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const file = join(root, "guide.md");
  const heading = "# <em>Scan</em> [data](#scan-data)\n# Scan data\n";
  const check = () => spawnSync(process.execPath,
    [fileURLToPath(new URL("../scripts/check-docs.mjs", import.meta.url)), root], { encoding: "utf8" });
  writeFileSync(file, heading + "[Second](#scan-data-1)\n");
  assert.equal(check().status, 0);
  writeFileSync(file, heading + "[Missing](#scan-data-2)\n");
  const broken = check();
  assert.equal(broken.status, 1);
  assert.match(broken.stderr, /missing section #scan-data-2/);
});
