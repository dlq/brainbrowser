// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { checkContrast, enlargedText } from "./consumer-access.mjs";

export async function checkQC(page, base) {
  await page.goto(base + "examples/review.html");
  await page.locator("#save:enabled").waitFor();
  const candidate = page.locator("#case"), mode = page.locator("#mode");
  const probe = page.locator("#probe"), record = page.locator("#record");
  const pixel = (x, y) => page.locator("#b canvas").evaluate((canvas, [x, y]) =>
    [...canvas.getContext("2d").getImageData(x, y, 1, 1).data].slice(0, 3), [x, y]);

  // RAS (34, 0, 0). The reflected candidate stores 96 − 34 instead of 96 + 34.
  assert.match(await page.locator("#a .reading").textContent(), /130, 96, 4/);
  assert.match(await page.locator("#b .reading").textContent(), /62, 96, 4/);
  assert.match(await probe.textContent(), /A = 600 · B = 680 · B − A = 80/);
  assert.deepEqual(await pixel(130, 96), [255, 158, 58]);
  assert.ok(await page.locator("#play").isHidden());
  assert.ok(await page.locator("#tile").isHidden());
  await mode.selectOption("side-by-side");
  await page.locator("#a .pick").click();
  // The CSS centre can round to either neighbour on a subpixel boundary.
  assert.match(await probe.textContent(), /\(-?[01], -?[01], 0\).*B − A = 0/);
  await page.locator("#a .pick").press("Enter");
  assert.match(await probe.textContent(), /0, 0, 0/);
  await page.locator("#reset").click();
  await mode.selectOption("checkerboard");
  assert.deepEqual(await pixel(130, 96), [153, 153, 157]); // 16 px even tile, A
  await page.locator("#tile").selectOption("32");
  assert.deepEqual(await pixel(130, 96), [173, 173, 177]); // 32 px odd tile, B
  await candidate.selectOption("shifted");
  assert.match(await page.locator("#b .reading").textContent(), /96, 124, 4/);
  await page.locator("#boundaries").check();
  assert.deepEqual(await pixel(138, 96), [255, 102, 211]);

  // B at 31.5 mm maps to A at 32 mm, but probing back from A reads 680 instead of 150.
  const reference = page.locator("#a .pick");
  await reference.press("ArrowLeft");
  await reference.press("ArrowLeft");
  assert.match(await probe.textContent(), /32, 0, 0.*B = 680/);
  await page.locator("#save").click();
  const fromB = JSON.parse(await record.inputValue());
  fromB.from = "b";
  fromB.b.state.storedVoxel = [96, 129, 4];
  fromB.b.state.worldMM = [31.5, 0, 0];
  fromB.b.value = 150;
  await reference.press("ArrowRight");
  await reference.press("ArrowRight");
  await page.locator("summary", { hasText: "Saved JSON" }).click();
  await record.fill(JSON.stringify(fromB));
  await page.locator("#restore").click();
  assert.match(await page.locator("#status").textContent(), /Could not verify/);
  assert.match(await probe.textContent(), /34, 0, 0/);

  await candidate.selectOption("warped");
  await page.locator("#frame").press("ArrowRight");
  assert.match(await page.locator("#b .reading").textContent(), /142, 96, 4/);
  assert.match(await probe.textContent(), /B − A = 100/);
  await mode.selectOption("flicker");
  assert.ok(await page.locator("#tile").isHidden());
  await page.locator("#swap").click();
  assert.deepEqual(await pixel(130, 96), [153, 153, 157]);
  assert.match(await probe.textContent(), /B = 700/);
  await page.locator("#save").click();
  await page.locator("#play").click();
  await page.locator("#b h2").filter({ hasText: "Showing B" }).waitFor();
  await page.locator("#reset").click();
  await page.locator("#b .pick").press("ArrowLeft");
  await page.locator("#slice").press("ArrowDown");
  const before = await probe.textContent();
  assert.match(before, /33, 0, -1/);
  const json = await record.inputValue();
  for (const change of [
    item => item.a.state.source.revision = "other",
    item => item.b.value++,
    item => item.segmentation.revision = "changed",
    item => item.registration.deformation.revision = "different",
    item => item.view.tileSize = 5
  ]) {
    const data = JSON.parse(json);
    change(data);
    await record.fill(JSON.stringify(data));
    await page.locator("#restore").click();
    assert.match(await page.locator("#status").textContent(), /Could not verify/);
    assert.equal(await probe.textContent(), before);
    assert.equal(await candidate.inputValue(), "phantom-b");
  }
  await record.fill(json);
  await page.locator("#restore").press("Enter");
  assert.match(await page.locator("#status").textContent(), /Verified and reopened/);
  assert.equal(await candidate.inputValue(), "warped");
  assert.match(await probe.textContent(), /34, 0, 0.*B − A = 100/);
  assert.equal(await page.locator("#b h2").textContent(), "Showing A");
  assert.equal(await page.locator("#play").textContent(), "Play flicker");
  assert.ok(await page.locator("#boundaries").isChecked());
  const viewport = page.viewportSize();
  try {
    await page.setViewportSize({ width: 320, height: 760 });
    await checkContrast(page);
    await enlargedText(page);
  } finally {
    await page.evaluate(() => document.documentElement.style.removeProperty("font-size"));
    await page.setViewportSize(viewport);
  }
}
