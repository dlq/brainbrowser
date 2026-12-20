// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { checkContrast, enlargedText } from "./consumer-access.mjs";

export async function checkGallery(page, base, publishing) {
  await page.goto(base + "examples.html#example-gallery");
  const gallery = page.locator(".gallery");
  const search = gallery.getByRole("searchbox");
  const category = gallery.getByRole("combobox");
  const visible = gallery.locator("li:visible");
  const count = publishing ? 10 : 4;
  assert.equal(await visible.count(), count);
  assert.equal(await gallery.locator("img").count(), publishing ? count : 0);
  const bad = await gallery.evaluate(async element => {
    const errors = [];
    for (const card of element.querySelectorAll("li")) {
      const [demo, source] = card.querySelectorAll("a");
      if (!demo || !source || !source.pathname.endsWith(".mjs")) errors.push(card.textContent);
      else for (const link of [demo, source]) {
        if (link.origin !== location.origin || !(await fetch(link.href)).ok) errors.push(link.href);
      }
      const image = card.querySelector("img");
      if (image) {
        image.loading = "eager";
        await image.decode();
      }
    }
    return errors;
  });
  assert.deepEqual(bad, []);
  await category.selectOption("Review");
  await search.fill("QC");
  assert.equal(await visible.count(), 1);
  assert.equal(await visible.locator("h3 a").getAttribute("href"), "examples/review.html");
  await search.fill("4d");
  assert.equal(await visible.count(), 0);
  assert.match(await gallery.getByRole("status").textContent(), /No examples match/);
  await gallery.getByRole("button", { name: "Clear filters" }).press("Enter");
  assert.ok(await search.evaluate(el => document.activeElement === el));
  assert.equal(await visible.count(), count);
  await search.fill("4D playback");
  await page.evaluate(() => { location.hash = "example-qc"; });
  await gallery.locator("#example-qc").waitFor();
  assert.equal(await search.inputValue(), "");
  const viewport = page.viewportSize();
  try {
    await page.setViewportSize({ width: 320, height: 760 });
    await checkContrast(page, ".gallery *");
    await enlargedText(page);
  } finally {
    await page.evaluate(() => document.documentElement.style.removeProperty("font-size"));
    await page.setViewportSize(viewport);
  }
  await search.fill("4D playback");
  assert.equal(await visible.count(), 1);
  if (publishing) {
    await visible.getByRole("button", { name: /Preview/ }).press("Enter");
    await page.locator("#frame:enabled").waitFor();
    assert.ok(await page.locator('[data-scan="bold"]').evaluate(el => document.activeElement === el));
  } else {
    assert.equal(await gallery.locator("[data-preview]").count(), 0);
  }
}
