// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import test from "node:test";
import { escapeHTML } from "../scripts/docs/escape-html.mjs";

test("shared HTML escaping preserves the documentation generators' text and attribute contract", () => {
  assert.equal(escapeHTML(`<é & "quoted" 'text'> &amp;`),
    "&lt;é &amp; &quot;quoted&quot; 'text'&gt; &amp;amp;");
  assert.equal(escapeHTML(""), "");
});
