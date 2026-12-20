// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { starterSource } from "../scripts/starters.mjs";
import { checkContrast, enlargedText } from "./consumer-access.mjs";

async function checkStarterGuide(page) {
  const link = page.locator("article a.starter-download");
  assert.equal(await link.getAttribute("download"), "starter.mjs");
  assert.equal(await link.getAttribute("href"), "examples/starter.mjs");
  const script = await link.evaluate(async a => (await fetch(a.href)).text());
  assert.equal(script, starterSource(path => readFileSync(new URL("../" + path, import.meta.url), "utf8")));
  const choice = page.locator(".starter-choice select");
  assert.equal(await choice.inputValue(), "html");
  for (const kind of ["html", "typescript", "react", "vue"]) {
    await choice.selectOption(kind);
    const visible = page.locator("#start-a-new-project ~ .snippet:visible .shell");
    assert.equal(await visible.textContent(), [
      "node starter.mjs " + kind, "cd brainbrowser-" + kind,
      kind === "html" ? "npm install --offline --ignore-scripts" : "npm install --ignore-scripts",
      "npm run build", "python3 -m http.server 8000 --bind 127.0.0.1 --directory site"
    ].join("\n"));
  }
  const viewport = page.viewportSize();
  try {
    await page.setViewportSize({ width: 320, height: 760 });
    await checkContrast(page, ".starter-download,.starter-choice,.starter-choice select");
    await enlargedText(page);
  } finally {
    await page.evaluate(() => document.documentElement.style.removeProperty("font-size"));
    await page.setViewportSize(viewport);
  }
}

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
      if (!demo || !source || demo.origin !== location.origin ||
        source.href !== demo.href.split("#")[0] + "#example-code") {
        errors.push(card.textContent);
      } else {
        const response = await fetch(demo.href);
        if (!response.ok || !(await response.text()).includes('id="example-code"')) errors.push(source.href);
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
    const image = await visible.locator("img").boundingBox();
    const action = await visible.getByRole("button", { name: /Preview/ }).boundingBox();
    assert.ok(image.width <= 240 && image.x + image.width <= action.x, "A single result keeps its compact row");
    await visible.getByRole("button", { name: /Preview/ }).press("Enter");
    await page.locator("#frame:enabled").waitFor();
    assert.ok(await page.locator('[data-scan="bold"]').evaluate(el => document.activeElement === el));
  } else {
    assert.equal(await gallery.locator("[data-preview]").count(), 0);
  }
  await gallery.locator(".gallery-summary a").click();
  await page.waitForURL(base + "integrations.html#start-a-new-project");
  await checkStarterGuide(page);
}
