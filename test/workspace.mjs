// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import niftiFixture from "./nifti1-fixture.js";

// Open the public CC0 excerpts as local files. Follow one selection across
// tools and verify that replacing the file clears all scan-specific state.
export async function checkWorkspace(page, base) {
  const file = kind => resolve(import.meta.dirname, "../build/pages/examples/" + kind + ".nii.gz");
  const status = page.locator("#status"), readout = page.locator("#readout");
  const axial = page.locator('#viewer canvas[data-plane="axial"]');
  const frame = page.locator("#frame"), volume = page.locator("#volume");
  const expectValue = value => readout.filter({ hasText: value }).waitFor();
  const requests = [];
  const collect = request => requests.push(request.url());
  await page.goto(base + "examples/index.html");
  await status.filter({ hasText: "T1-weighted MRI" }).waitFor();
  await page.locator("#bold").click();
  await page.locator(".anatomy").waitFor();
  await frame.press("End");
  await page.locator("#save").click();
  await frame.press("Home");
  await page.locator("#restore").click();
  await expectValue("Voxel 26, 32, 28 · Value 173.868");
  assert.doesNotMatch(await readout.textContent(), / · B /);
  await page.locator("#compare").click();
  assert.ok(await page.locator(".anatomy").isHidden());
  await page.locator("#registered").check();
  await page.locator("#second").setInputFiles(file("anatomy"));
  await expectValue("Value 173.868 · B 198");
  await page.locator("#compare").click();
  assert.ok(await page.locator(".anatomy").isVisible());
  assert.equal(await frame.inputValue(), "8");
  await page.locator(".anatomy canvas").first().dispatchEvent("contextlost");
  await page.locator(".signal-caption").filter({ hasText: "T1 reference unavailable" }).waitFor();
  await frame.press("Home");
  await expectValue("Voxel 26, 32, 28 · Value 174.348");
  const links = () => page.locator("nav a").evaluateAll(items => items.map(link => link.href));
  const before = await links();
  page.on("request", collect);
  try {
    await page.locator("#file").setInputFiles(file("bold"));
    await status.filter({ hasText: /Local file .*8 frames/ }).waitFor();
    await expectValue("Voxel 26, 32, 28 · Value 174.348");
    await page.locator(".signal-stats").filter({ hasText: "Mean 170.309 · Δ +4.039" }).waitFor();
    const plot = page.locator(".signal-plot");
    const graph = await plot.boundingBox();
    await plot.click({ position: { x: graph.width * 0.71, y: graph.height / 2 } });
    await expectValue("Voxel 26, 32, 28 · Value 160.304");
    assert.equal(await page.locator("#counter").textContent(), "6 / 8");
    await axial.press("ArrowRight");
    const selected = "Voxel 27, 32, 28 · Value 203.797";
    await expectValue(selected);
    await page.locator("#save").click();
    const finding = JSON.parse(await page.locator("#record").textContent());
    assert.deepEqual(finding.state.storedVoxel, [27, 32, 28]);
    assert.equal(finding.state.frame, 5);
    assert.equal(finding.value, 203.7969512939453);
    assert.doesNotMatch(JSON.stringify(finding), /bold\.nii/);
    await axial.press("ArrowLeft");
    await frame.press("Home");
    await page.locator("#play").click();
    await page.waitForFunction(() => document.querySelector("#frame").valueAsNumber > 1);
    await page.getByRole("button", { name: "Pause", exact: true }).press("Enter");
    assert.equal(await page.locator("#play").textContent(), "Play");
    await page.locator("#restore").click();
    await page.locator("#feedback").filter({ hasText: "Verified and restored" }).waitFor();
    await expectValue(selected);
    assert.equal(await frame.inputValue(), "6");
    assert.match(await page.locator("#precision").textContent(), /Frame index 5 · Value 203\.7969512939453/);

    await volume.click();
    const corner = page.locator('canvas[aria-description*="cutaway right anterior superior"]');
    await corner.or(page.locator("#feedback").filter({ hasText: "WebGL2" })).waitFor();
    assert.equal(await volume.getAttribute("aria-pressed"), "true");
    if (await corner.isVisible()) {
      await page.getByLabel("Cut corner").selectOption({ index: 1 });
      await page.locator('canvas[aria-description*="cutaway left anterior superior"]').waitFor();
    }
    await axial.press("ArrowLeft");
    await page.locator("#restore").click();
    await expectValue(selected);
    await page.locator('canvas[aria-label="3D volume"]').waitFor({ state: "detached" });
    assert.equal(await volume.getAttribute("aria-pressed"), "false");
    assert.equal(await readout.textContent(), selected);
    assert.equal(await frame.inputValue(), "6");
    assert.ok(await plot.isVisible());
    assert.ok(await page.locator("#corners").isHidden());
    assert.equal(await page.locator("#corners button").count(), 0);
    await volume.click();
    await volume.click();
    assert.equal(await volume.getAttribute("aria-pressed"), "false");

    // Frame index 1 lies between the first two of 4,096 plotted samples.
    const long = niftiFixture([2, 2, 2], [1, 1, 1], 8193,
      [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0]], (i, j, k, t) => t === 1 ? 77 : 8);
    await page.locator("#file").setInputFiles({
      name: "long.nii", mimeType: "application/octet-stream", buffer: Buffer.from(long)
    });
    await status.filter({ hasText: "8193 frames" }).waitFor();
    await frame.press("ArrowRight");
    await expectValue("Value 77");
    await page.locator(".signal-stats").filter({ hasText: "Sample mean 8.000 · Δ +69.000" }).waitFor();
    assert.equal(await plot.locator("circle").getAttribute("cy"), "12");
    assert.match(await frame.getAttribute("aria-valuetext"), /Frame 2 of 8193, frame index 1/);

    await page.locator("#file").setInputFiles(file("t1"));
    await status.filter({ hasText: /Local file .*1 frame/ }).waitFor();
    const centre = "Voxel 88, 96, 88 · Value 48";
    await expectValue(centre);
    assert.equal(await plot.count(), 0);
    assert.ok(await frame.isHidden());
    assert.ok(await page.locator("#restore").isDisabled());
    assert.equal(await page.locator("#record").textContent(), "");
    const [download] = await Promise.all([page.waitForEvent("download"), page.locator("#png").click()]);
    assert.equal(download.suggestedFilename(), "brainbrowser.png");
    const png = await readFile(await download.path());
    assert.equal(png.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
    assert.equal(png.readUInt32BE(16), 3 * png.readUInt32BE(20), "Three square slice panels");

    // An identical image has known registration and expected values at every point.
    const slice = () => axial.evaluate(canvas => canvas.toDataURL());
    const original = await slice();
    await page.locator("#compare").click();
    const second = page.locator("#second"), registered = page.locator("#registered");
    assert.ok(await second.isDisabled());
    await registered.check();
    assert.ok(await second.isEnabled());
    await second.setInputFiles(file("t1"));
    await expectValue(centre + " · B 48");
    assert.ok(original !== await slice(), "Image B should tint the slice");
    await page.locator("#opacity").press("Home");
    assert.ok(original === await slice(), "Zero opacity should reproduce the original slice");
    await page.locator("#opacity").press("End");
    await axial.press("ArrowRight");
    const next = "Voxel 89, 96, 88 · Value 39";
    await expectValue(next + " · B 39");
    assert.equal(page.url(), base + "examples/index.html");
    assert.deepEqual(await links(), before, "Local scans must not change navigation links");
    await page.locator("#remove").click();
    assert.equal(await readout.textContent(), next);
    assert.ok(await second.isDisabled());
    assert.ok(!await registered.isChecked());
    await page.locator("#close").click();
    assert.equal(await page.locator("#viewer canvas").count(), 0);
    assert.ok(await page.locator("#tools").isHidden());
    assert.ok(await second.isDisabled());
    assert.ok(!await registered.isChecked());
    for (const id of ["readout", "feedback", "precision", "record", "comparison"]) {
      assert.equal(await page.locator("#" + id).textContent(), "");
    }
  } finally {
    page.off("request", collect);
  }
  assert.deepEqual(requests, [], "Working with local scans must not send requests");
}
