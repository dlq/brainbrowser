// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";

export async function verifySurface(page) {
  const vertex = index => page.locator("#surface-vertex-" + index);
  const pressed = index => vertex(index).getAttribute("aria-pressed");
  const readout = () => page.locator("#surface-readout").textContent();
  const world = () => page.locator("#world").textContent();
  const toggle = page.locator("#surface-link");
  const scan = page.locator("#a .pick");

  assert.equal(await pressed(4), "true");
  assert.match(await readout(), /Landmark · Vertex 4 · Scalar 1\.25 · A 600 · 0\.0 mm/);
  await vertex(3).click();
  assert.equal(await world(), "(22, 0, 2)");
  assert.equal(await pressed(3), "true");

  // Reverse probes include the 5 mm boundary and clear the selection beyond it.
  for (let n = 0; n < 5; n++) await scan.press("ArrowUp");
  assert.equal(await pressed(3), "true");
  assert.match(await readout(), /5\.0 mm/);
  await scan.press("ArrowUp");
  assert.equal(await page.locator('#surface-mesh [aria-pressed="true"]').count(), 0);
  assert.match(await readout(), /No vertex within 5 mm/);
  await scan.press("ArrowDown");
  assert.equal(await pressed(3), "true");

  await toggle.uncheck();
  const before = await world();
  await vertex(5).press("Enter");
  assert.equal(await pressed(5), "true");
  assert.equal(await readout(), "Registration off · Right edge · Vertex 5 · Scalar 0.5");
  assert.equal(await world(), before);
  await scan.press("ArrowDown");
  assert.equal(await pressed(5), "true");
  const moved = await world();
  assert.notEqual(moved, before);
  await toggle.check();
  assert.equal(await world(), moved);
  assert.equal(await pressed(3), "true");
  assert.match(await readout(), /4\.0 mm/);

  await vertex(4).click();
  assert.equal(await world(), "(34, 0, 0)");
  assert.equal(await pressed(4), "true");

  const mode = page.locator("#surface-mode");
  await mode.selectOption("dense");
  const canvas = page.locator("#dense-mesh");
  await canvas.waitFor();
  assert.match(await readout(), /Landmark · Vertex 81409 .*A 600/);
  const box = await canvas.boundingBox();
  await canvas.click({ position: { x: box.width * 0.58, y: box.height / 2 } });
  assert.notEqual(await world(), "(34, 0, 0)");
  assert.match(await readout(), /Vertex .* · A /);
  const picked = await world();
  await canvas.press("ArrowRight");
  await page.waitForFunction(() => document.querySelector("#dense-mesh").dataset.angle !== "0,0");
  assert.equal(await world(), picked);
  await page.click("#dense-reset");
  assert.equal(await canvas.getAttribute("data-angle"), "0,0");
  const id = page.locator("#dense-id");
  await toggle.uncheck();
  await id.fill("81409");
  await id.press("Enter");
  assert.match(await readout(), /^Registration off · Landmark · Vertex 81409/);
  assert.equal(await world(), picked);
  await toggle.check();
  await id.fill("81409");
  await page.click("#dense-pick");
  assert.equal(await world(), "(34, 0, 0)");
  await scan.press("ArrowRight");
  assert.doesNotMatch(await readout(), /Vertex 81409 /);
  await mode.selectOption("patch");
  await vertex(4).click();
  assert.equal(await world(), "(34, 0, 0)");
}
