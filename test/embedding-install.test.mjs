// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { installViewer } from "./embedding/install.mjs";

test("isolated viewer prepack includes all offline API generator dependencies", t => {
  const scratch = mkdtempSync(join(tmpdir(), "brainbrowser-embed-install-"));
  t.after(() => rmSync(scratch, { recursive: true, force: true }));
  const dist = installViewer(scratch);
  const reference = readFileSync(join(dist, "api.html"), "utf8");
  assert.match(reference, /<title>BrainBrowser.*<\/title>/);
  assert.match(reference, /<h1>API reference<\/h1>/);
});
