// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";

export async function verifySurface(page) {
  const save = page.locator("#save-surface");
  const vertex = index => page.locator("#surface-vertex-" + index);
  const pressed = index => vertex(index).getAttribute("aria-pressed");
  const readout = () => page.locator("#surface-readout").textContent();
  const world = () => page.locator("#world").textContent();
  const toggle = page.locator("#surface-link");
  const scan = page.locator("#a .pick");

  assert.ok(await page.locator("#signal").evaluate(el => el.scrollHeight <= el.clientHeight + 1));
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
  assert.ok(await save.isDisabled());
  assert.match(await readout(), /No vertex within 5 mm/);
  await scan.press("ArrowDown");
  assert.equal(await pressed(3), "true");

  assert.ok(await save.isEnabled());
  await toggle.uncheck();
  assert.ok(await save.isDisabled());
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

export async function verifySurfaceFinding(page, { upload, exported, status }) {
  await page.reload();
  const mode = page.locator("#surface-mode");
  const readout = () => page.textContent("#surface-readout");
  await mode.selectOption("dense");
  await page.fill("#dense-id", "81410");
  await page.click("#dense-pick");
  await page.press("#frame", "ArrowRight");
  assert.equal(await page.textContent("#world"), "(34, 0, 0)");
  assert.match(await readout(), /Vertex 81410 /);
  await page.fill("#note", "Check <fold>");
  await page.click("#save-surface");
  assert.match(await page.textContent("#surface-status"), /81410 .*frame 1/);
  await page.click("#surface-status a");
  assert.equal(await page.evaluate(() => document.activeElement.id), "export");
  const record = await exported();
  assert.equal(record.note, "");
  assert.equal(record.volume.note, "");
  assert.equal(record.vertex, 81410);
  assert.equal(record.from, "vertex");
  assert.equal(record.volume.state.frame, 1);
  assert.deepEqual(record.volume.state.storedVoxel, [130,96,4]);
  await page.check("#include-note");
  const saved = await exported();
  assert.deepEqual(saved, { ...record, note: "Check <fold>" });
  await page.reload();
  await page.click("#surface-vertex-3");
  await page.uncheck("#surface-link");
  await page.fill("#note", "Current note");
  for (const [change, error] of [
    [{ mesh: { ...saved.mesh, revision: "2" } }, "revision"],
    [{ registration: "same-world" }, "registration"],
    [{ scalar: saved.scalar + 1 }, "measurement"]
  ]) {
    await upload({ ...saved, ...change });
    await status(error);
    assert.equal(await mode.inputValue(), "patch");
    assert.ok(!await page.isChecked("#surface-link"));
    assert.equal(await page.textContent("#world"), "(22, 0, 2)");
    assert.equal(await page.inputValue("#note"), "Current note");
  }
  await upload(saved);
  await status("Verified and reopened the surface");
  assert.equal(await mode.inputValue(), "dense");
  assert.ok(await page.isChecked("#surface-link"));
  assert.equal(await page.inputValue("#note"), saved.note);
  assert.equal(await page.inputValue("#frame"), "1");
  assert.match(await readout(), /Vertex 81410 /);
  await mode.selectOption("patch");
  await mode.selectOption("dense");
  assert.match(await readout(), /Vertex 81409 /);
  await page.click("#restore");
  assert.match(await readout(), /Vertex 81410 /);
  await mode.selectOption("patch");
  await page.click("#surface-vertex-3");
  for (let n = 0; n < 5; n++) await page.press("#a .pick", "ArrowUp");
  await page.click("#save-surface");
  const reverse = await exported();
  assert.equal(reverse.from, "volume");
  assert.equal(reverse.vertex, 3);
  await page.click("#surface-vertex-4");
  await upload(reverse);
  await status("Verified and reopened the surface");
  assert.match(await readout(), /Vertex 3 .*5\.0 mm/);
  assert.equal(await page.textContent("#world"), "(22, 5, 2)");
}
