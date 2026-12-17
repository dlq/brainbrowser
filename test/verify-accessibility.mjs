// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";

// Playwright role locators exercise each engine. Chromium also exposes its
// computed accessibility tree, including descriptions and live regions.
// This checks what the browser exposes, not what a screen reader speaks.
export async function browserTree(page) {
  if (page.context().browser().browserType().name() !== "chromium") return;
  const session = await page.context().newCDPSession(page);
  try {
    const { nodes } = await session.send("Accessibility.getFullAXTree");
    const role = name => nodes.filter(n => !n.ignored && n.role.value === name);
    const property = (node, name) => node.properties.find(p => p.name === name)?.value.value;
    const text = node => role("StaticText").filter(n => node.childIds.includes(n.nodeId))
      .map(n => n.name.value).join("");
    function slider(name, frame, count, focused) {
      const matches = role("slider").filter(node => node.name.value === name);
      assert.equal(matches.length, 1, name);
      const [control] = matches;
      assert.equal(property(control, "focusable"), true);
      assert.equal(!!property(control, "focused"), focused);
      assert.deepEqual([property(control, "valuemin"), control.value.value, property(control, "valuemax")],
        [1, frame, count], name);
      return control;
    }
    return { role, property, text, slider };
  } finally {
    await session.detach();
  }
}
