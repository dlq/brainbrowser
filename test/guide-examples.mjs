// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { enlargedText } from "./consumer-access.mjs";

export async function checkGuideExamples(page, base, live) {
  const viewport = page.viewportSize();
  const panel = page.locator(".preview[data-guide]");
  const button = name => panel.getByRole("button", { name, exact: true });
  const slices = panel.locator("canvas[data-plane]");
  const axial = panel.locator('canvas[data-plane="axial"]').first();
  const readout = panel.locator("#readout");
  const status = panel.locator("#status");
  async function checkPoint(fragment) {
    const link = panel.locator("#expand");
    assert.ok(await link.isVisible());
    assert.equal(await link.getAttribute("href"), "examples/index.html#" + fragment);
  }
  const centre = "Voxel 88, 96, 88 · Value 48";
  const right = "Voxel 89, 96, 88 · Value 39";
  async function open(guide) {
    await page.goto(base + guide + ".html");
    await page.locator('[data-guide="' + guide + '"][data-ready="true"]').waitFor();
    try {
      await page.setViewportSize({ width: 320, height: 700 });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), guide);
      await enlargedText(page);
    } finally {
      await page.evaluate(() => document.documentElement.style.removeProperty("font-size"));
      await page.setViewportSize(viewport);
    }
  }

  await open("viewer");
  assert.equal(await slices.count(), 9);
  await panel.getByLabel("Layout").selectOption("axial");
  assert.equal(await slices.count(), 1);
  await axial.press("ArrowRight");
  assert.equal(await readout.textContent(), right);
  await checkPoint("t1/89,96,88/0");
  await button("Reset").click();
  await readout.filter({ hasText: centre }).waitFor();
  assert.equal(await slices.count(), 3);

  await open("dicom");
  const coords = panel.locator(".coordinates");
  const world = "RAS 0.50, 5.37, -8.90 mm · LPS -0.50, -5.37, -8.90 mm";
  assert.equal(await coords.textContent(), world);
  await button("Radiological").click();
  assert.equal(await coords.textContent(), world);
  await axial.press("ArrowRight");
  assert.equal(await readout.textContent(), "Voxel 87, 96, 88 · Value 81");

  await open("embedding");
  await axial.press("ArrowRight");
  await button("Close second viewer").click();
  assert.equal(await slices.count(), 1);
  await button("Reopen second viewer").click();
  await button("Close second viewer").waitFor();
  assert.equal(await slices.count(), 2);
  assert.equal(await readout.textContent(), right);

  await open("deformation");
  assert.equal(await status.textContent(), "Mapped voxel 103, 96, 88 · Value 110");
  await panel.getByRole("slider").press("Home");
  await axial.press("ArrowRight");
  assert.equal(await status.textContent(), "Mapped voxel 64, 96, 88 · Value 103");
  await checkPoint("t1/89,96,88/0");

  await open("review");
  await button("Save finding").click();
  await axial.press("ArrowRight");
  assert.equal(await panel.locator(".finding-comparison").textContent(), "1.0 mm from saved voxel · Value change -9");
  await button("Restore finding").press("Enter");
  await status.filter({ hasText: "Verified and restored" }).waitFor();
  assert.equal(await readout.textContent(), centre);

  await open("inspection");
  const plot = panel.locator(".signal-plot");
  assert.equal((await plot.locator("polyline").getAttribute("points")).split(" ").length, 8);
  await panel.getByRole("slider").press("End");
  await readout.filter({ hasText: "Value 173.868" }).waitFor();
  await checkPoint("bold/26,32,28/7");
  assert.equal(await plot.locator("line").getAttribute("x1"), "588");
  await plot.click({ position: { x: 4, y: 50 } });
  await readout.filter({ hasText: "Value 174.348" }).waitFor();

  await open("surface-link");
  assert.match(await status.textContent(), /Vertex 70364 /);
  await button("Next point").press("Enter");
  const cortex = panel.locator("canvas.cortex");
  const selection = async () => {
    assert.match(await status.textContent(), /Vertex 134598 /);
    assert.equal(await readout.textContent(), "Voxel 33, 130, 112 · Value 77");
  };
  // Compare against this browser's own rendering after the next scheduled draw.
  const snapshot = () => cortex.evaluateHandle(canvas => {
    const image = canvas.toDataURL();
    return () => canvas.toDataURL() === image;
  });
  await selection();
  await checkPoint("t1/33,130,112/0");
  const lateral = await snapshot();
  await cortex.scrollIntoViewIfNeeded();
  const box = await cortex.boundingBox();
  await page.mouse.move(box.x + box.width * 0.4, box.y + box.height * 0.5);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.6, { steps: 4 });
  await page.mouse.up();
  await page.waitForFunction(matches => !matches(), lateral);
  await selection();
  await button("Lateral").click();
  await page.waitForFunction(matches => matches(), lateral);
  await cortex.press("ArrowRight");
  await page.waitForFunction(matches => !matches(), lateral);
  const turned = await snapshot();
  await cortex.press("ArrowUp");
  await page.waitForFunction(matches => !matches(), turned);
  await Promise.all([lateral.dispose(), turned.dispose()]);
  await selection();
  await cortex.click();
  assert.match(await status.textContent(), /Left cortex · Vertex /);
  assert.notEqual(await readout.textContent(), "Voxel 33, 130, 112 · Value 77");
  await button("Medial").click();
  await cortex.click();
  assert.match(await status.textContent(), /Left cortex · Vertex /);
  assert.notEqual(await readout.textContent(), "Voxel 33, 130, 112 · Value 77");
  const beforeMove = await readout.textContent();
  await slices.press("ArrowUp");
  assert.notEqual(await readout.textContent(), beforeMove);
  assert.match(await status.textContent(), /Left cortex · Vertex /);

  await open("cutaway");
  const volume = panel.locator('canvas[aria-label="3D volume"]');
  if (await volume.isVisible()) {
    await panel.getByLabel("Cut corner").selectOption({ index: 1 });
    await panel.locator('canvas[aria-description*="cutaway left anterior superior"]').waitFor();
    await button("Cutaway").press("Enter");
    await panel.locator('canvas[aria-description*="No cutaway"]').waitFor();
    await axial.press("ArrowRight");
    await checkPoint("cutaway/89,96,88/0");
    await button("Reset view").click();
    assert.equal(await readout.textContent(), centre);
    await panel.locator('canvas[aria-description*="cutaway right anterior superior"]').waitFor();
    if (live) return;
    await volume.dispatchEvent("webglcontextlost");
  }
  await button("Retry 3D").waitFor();
  assert.match(await status.textContent(), /WebGL2/);
  assert.equal(await slices.count(), 3);
  await axial.press("ArrowRight");
  assert.equal(await readout.textContent(), right);
  await checkPoint("cutaway/89,96,88/0");
  await panel.locator("#expand").click();
  await page.locator("#readout").filter({ hasText: right }).waitFor();
  await page.locator('#volume[aria-pressed="true"]').waitFor();
}
