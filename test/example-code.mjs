// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";

export async function checkExampleCode(page, base, published) {
  for (const path of ["examples/playback.html", ...(published ? ["controls.html"] : [])]) {
    await page.goto(base + path + "#example-code");
    const panel = page.locator("#example-code[open]");
    await panel.locator("pre code").waitFor();
    const source = panel.locator("code");
    const select = panel.locator("select");
    for (const file of await select.locator("option").allTextContents()) {
      await select.selectOption(file);
      const raw = panel.locator(".raw");
      if (file === "HTML") {
        assert.ok(await raw.isHidden());
        assert.match(await source.textContent(), /<script /);
      } else {
        const url = await raw.evaluate(a => a.href);
        assert.equal(url, base + "examples/" + file);
        const text = await page.evaluate(async url => (await fetch(url)).text(), url);
        assert.equal(await source.textContent(), text.replaceAll("\r\n", "\n"));
      }
    }
    await panel.locator("button").click();
    await panel.locator("button", { hasText: /Copied|Selected/ }).waitFor();
    await panel.locator("summary").click();
    await panel.waitFor({ state: "detached" });
  }
}
