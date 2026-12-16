// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { serveReview } from "./review-server.mjs";

export async function verifyReview(browser) {
  const { server, url } = await serveReview();
  const errors = [];
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  page.setDefaultTimeout(10000);
  page.on("pageerror", e => errors.push(e.message));
  page.on("requestfailed", req => errors.push(req.url()));
  const text = selector => page.locator(selector).textContent();
  const sample = side => text("#" + side + " .reading span:first-child");
  const pixel = (x, y) => page.locator("#b canvas").evaluate((canvas, [x, y]) =>
    [...canvas.getContext("2d").getImageData(x, y, 1, 1).data], [x, y]);
  const upload = async record => {
    await page.locator("#file").setInputFiles({
      name: "review.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(record))
    });
  };
  try {
    await page.goto(url);
    assert.equal(await text("#world"), "(34, 0, 0)");
    assert.equal(await text("#a .reading span:last-child"), "i, j, k = (130, 96, 4)");
    assert.equal(await text("#b .reading span:last-child"), "i, j, k = (62, 96, 4)");
    assert.equal(await sample("a"), "A = 600");
    assert.equal(await sample("b"), "B = 680");
    assert.equal(await text("#delta"), "80");
    await page.click("#difference");
    assert.deepEqual(await pixel(130, 96), [255, 158, 58, 255]);
    assert.deepEqual(await pixel(60, 142), [75, 179, 255, 255]);
    await page.click("#link");
    assert.equal(await text("#delta"), "Unavailable");
    assert.ok(await page.isDisabled("#difference"));
    const b = page.locator("#b .pick");
    await b.press("Shift+ArrowUp");
    assert.equal(await sample("a"), "A = 600");
    assert.equal(await sample("b"), "B = 700");
    assert.match(await text("#a .meta"), /t = 0/);
    await b.press("ArrowRight");
    assert.equal(await text("#world"), "(35, 0, 0)");
    assert.match(await text("#a .reading"), /130, 96/);
    await b.press("l");
    assert.match(await text("#a .reading"), /131, 96/);
    assert.equal(await text("#delta"), "100");

    // Click the visible location after mirroring, including the inverse screen transform.
    await page.selectOption("#convention", "radiological");
    const box = await b.boundingBox();
    await b.click({ position: { x: box.width * 62.5 / 193, y: box.height / 2 } });
    assert.equal(await text("#world"), "(34, 0, 0)");
    await page.fill("#note", "Check <edge>");
    await page.locator("#note").press("l");
    assert.equal(await page.isChecked("#link"), true);
    await page.fill("#note", "Check <edge>");
    await page.click("#save");
    const [download] = await Promise.all([page.waitForEvent("download"), page.click("#export")]);
    const finding = JSON.parse(await readFile(await download.path(), "utf8"));
    assert.equal(finding.note, "Check <edge>");
    assert.equal(finding.value, 700);
    assert.equal(finding.state.source.id, "phantom-b");
    assert.deepEqual(finding.state.storedVoxel, [62, 96, 4]);
    await page.locator("#a .pick").press("Shift+ArrowRight");
    assert.equal(await text("#world"), "(34, 0, 1)");
    await page.click("#restore");
    assert.equal(await text("#world"), "(34, 0, 0)");

    await page.reload();
    assert.ok(await page.isDisabled("#export"));
    await upload(finding);
    await page.locator("#status").filter({ hasText: "Verified" }).waitFor();
    assert.equal(await text("#source"), "B (linked)");
    assert.equal(await page.inputValue("#convention"), "radiological");
    assert.equal(await page.inputValue("#note"), finding.note);
    assert.equal(await sample("b"), "B = 700");
    await b.press("ArrowLeft");
    await upload({ ...finding, value: 999 });
    await page.locator("#status").filter({ hasText: "value has changed" }).waitFor();
    assert.equal(await text("#world"), "(35, 0, 0)");
    finding.state.source.revision = "other";
    await upload(finding);
    await page.locator("#status").filter({ hasText: "revision" }).waitFor();
    assert.equal(await text("#world"), "(35, 0, 0)");
    await page.setViewportSize({ width: 360, height: 780 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    assert.deepEqual(errors, []);
    console.log("Review passed linked picks, signed differences, portable JSON and rejection without movement");
  } finally {
    await page.close();
    server.close();
  }
}
