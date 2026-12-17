// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import niftiFixture from "./nifti1-fixture.js";
import { browserTree } from "./verify-accessibility.mjs";

export async function verifyVoxelEntry(page, url) {
  await page.goto(url + "viewer/");
  await page.waitForFunction(() => !document.getElementById("volume").disabled);
  await page.selectOption("#volume", "off");
  await page.click("#trace");
  const signal = page.getByRole("slider", { name: "Signal frame" });
  const timeline = page.getByRole("slider", { name: "Frame", exact: true });
  await page.locator("#play").focus();
  await page.keyboard.press("Tab");
  assert(await timeline.evaluate(node => document.activeElement === node));
  await page.keyboard.press("ArrowRight");
  assert.equal(await timeline.inputValue(), "2");
  assert.equal(await page.textContent("#scalar"), "Value 137");
  const afterTab = await browserTree(page);
  if (afterTab) {
    afterTab.slider("Frame", 2, 12, true);
    afterTab.slider("Signal frame", 2, 12, false);
  }
  await page.keyboard.press("Home");
  await signal.focus();
  assert(await signal.evaluate(node => document.activeElement === node));
  assert.equal(await signal.getAttribute("aria-valuemin"), "1");
  assert.equal(await signal.getAttribute("aria-valuemax"), "12");
  await page.fill("#point", "56, 36, ");
  await page.click("#play");
  await page.waitForFunction(() => document.getElementById("time").valueAsNumber > 1);
  assert.equal(await page.textContent("#play"), "Pause");
  for (const [key, frame] of [["Home", 1], ["ArrowLeft", 1], ["ArrowRight", 2], ["End", 12], ["ArrowLeft", 11]]) {
    await signal.press(key);
    assert.equal(await page.textContent("#play"), "Play");
    assert.equal(await signal.getAttribute("aria-valuenow"), String(frame));
    assert.equal(await timeline.inputValue(), String(frame));
    assert.equal(await page.textContent("#scalar"), "Value " + (135 + frame));
  }
  assert.equal(await signal.getAttribute("aria-valuetext"), "Frame 11 of 12, 10 seconds, Value 146");
  const afterSeek = await browserTree(page);
  if (afterSeek) {
    afterSeek.slider("Frame", 11, 12, false);
    const chart = afterSeek.slider("Signal frame", 11, 12, true);
    assert.match(chart.description.value, /Voxel 40, 48, 36 .* 12 frames/);
  }
  assert.equal(await page.inputValue("#point"), "56, 36, ");

  // Stored [i, j, k] maps to RAS indices [6-j, i, k] and mm [10-2j, 3i-15, 20+4k].
  const bytes = niftiFixture([5, 7, 9], [3, 2, 4], 4,
    [[0, -2, 0, 10], [3, 0, 0, -15], [0, 0, 4, 20]], (i, j, k, t) => i + 10 * j + 100 * k + 1000 * t);
  const open = async () => {
    await page.setInputFiles("#local", { name: "axes.nii", mimeType: "application/octet-stream", buffer: Buffer.from(bytes) });
    await page.waitForFunction(() => document.getElementById("frame-number").textContent === "1 / 4" &&
      !document.getElementById("volume").disabled);
  };
  const jump = async text => {
    await page.fill("#point", text);
    await page.press("#point", "Enter");
  };
  await open();
  await jump("1, 2, 3");
  assert.equal(await page.textContent("#scalar"), "Value 321");
  await page.selectOption("#space", "rasVoxel");
  assert.equal(await page.inputValue("#point"), "4, 1, 3");
  await jump("2 3 1");
  assert.equal(await page.textContent("#scalar"), "Value 143");
  await jump("2 3 1.2");
  assert.equal(await page.getAttribute("#point", "aria-invalid"), "true");
  await page.selectOption("#space", "worldMM");
  assert.equal(await page.inputValue("#point"), "2, -6, 24");
  for (const text of ["6,,32", "1000 0 0", "NaN 0 0"]) {
    await jump(text);
    assert(await page.isVisible("#point-error"));
    assert.equal(await page.textContent("#scalar"), "Value 143");
  }
  await jump("6.25, -11.75, 32.25");
  assert(await page.isHidden("#point-error"));
  assert.equal(await page.inputValue("#point"), "6, -12, 32");
  assert.equal(await page.textContent("#world"), "Stored voxel 1, 2, 3");
  assert.equal(await page.textContent("#scalar"), "Value 321");

  const header = new DataView(bytes);
  header.setUint8(123, 8); // seconds, unknown spatial units
  await open();
  assert(await page.isDisabled("#space option[value=worldMM]"));
  assert(await page.isEnabled("#space option[value=rasVoxel]"));
  await page.selectOption("#space", "rasVoxel");
  header.setInt16(254, 0, true); // no spatial transform
  await open();
  assert(await page.isDisabled("#space option[value=rasVoxel]"));
  assert.equal(await page.inputValue("#space"), "storedVoxel");
  assert.equal(await page.textContent("#world"), "World position unavailable");
  await jump("1 2 3");
  assert.equal(await page.textContent("#scalar"), "Value 321");
  await page.setViewportSize({ width: 390, height: 844 });
  assert(await page.evaluate(() => document.body.scrollWidth <= innerWidth &&
    document.querySelector("#mount .brainbrowser-slices canvas").clientWidth > 300));
  console.log("Viewer demo passed RAS entry, missing geometry, draft and signal keyboard checks");
}
