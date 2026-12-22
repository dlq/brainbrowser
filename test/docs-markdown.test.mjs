// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import test from "node:test";
import { guideLines, headingId, plainHeading } from "../scripts/docs/markdown.mjs";
import { frenchGuide } from "../scripts/docs/locales.mjs";

test("shared guide parser keeps examples atomic and preserves heading positions", () => {
  const code = "```sh\n# Heading in code\n<!-- code -->\n```";
  const source = "# [Viewer](guide.md)\n" + code + "\n## `Load()`\n## Load";
  const entries = [...guideLines(source.replaceAll("\n", "\r\n"), "guide")];
  assert.deepEqual(entries.map(({ kind, line }) => [kind, line]),
    [["heading", 1], ["code", 2], ["heading", 6], ["heading", 7]]);
  assert.equal(entries[1].text, code);
  const ids = new Set();
  for (const entry of entries.filter(entry => entry.kind === "heading")) ids.add(headingId(entry.title, ids));
  assert.deepEqual([...ids], ["viewer", "load", "load-1"]);
  assert.equal(plainHeading(entries[2].title), "Load()");
  assert.equal(frenchGuide("guide", source, "# Visionneuse\n<!-- code -->\n## Charger\n## Charger"),
    "# Visionneuse\n" + code + "\n## Charger\n## Charger");
});

test("both guide validation and code injection reject malformed fences or slots", () => {
  const template = "# Visionneuse\n<!-- code -->";
  for (const source of ["# Viewer\n```sh\nrun", "# Viewer\n~~~sh\nrun\n~~~", "# Viewer\n<!-- code -->"]) {
    assert.throws(() => [...guideLines(source, "guide")], /guide:2/);
    assert.throws(() => frenchGuide("guide", source, template), /guide:2/);
  }
  assert.throws(() => frenchGuide("guide", "# Viewer", template), /needs 0 code slots, got 1/);
  assert.throws(() => frenchGuide("guide", "# Viewer\n```\nrun\n```", "# Visionneuse"), /needs 1 code slots, got 0/);
  assert.throws(() => frenchGuide("guide", "# Viewer", "# Visionneuse\n```\nrun\n```"), /use <!-- code -->/);
});
