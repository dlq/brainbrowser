// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { gzipSync } from "node:zlib";
import { mghFixture } from "./mgh-fixture.mjs";
import niftiFixture from "./nifti1-fixture.js";

export async function verifyMaskDemo(page, url) {
  await page.goto(url + "viewer/");
  await page.waitForFunction(() => !document.getElementById("volume").disabled);
  await page.selectOption("#volume", "off");
  await page.uncheck("#crosshair");
  await page.click("#mask-toggle");
  const jump = async text => {
    await page.fill("#point", text);
    await page.press("#point", "Enter");
  };
  const label = () => page.textContent("#mask-value");
  // The projected centre of [56,36,36] on the sample's axial canvas.
  const pixel = () => page.locator('canvas[data-plane="axial"]').evaluate(canvas =>
    [...canvas.getContext("2d").getImageData(333, 310, 1, 1).data]);
  await jump("56 36 36");
  const original = await pixel();
  await page.fill("#point", "56, 36, ");
  await page.click("#mask-sample");
  assert(await page.isDisabled("#mask-tint"));
  await page.selectOption("#volume", "alongside");
  await page.waitForFunction(() => !document.getElementById("mask-tint").disabled ||
    document.getElementById("volume").value === "off");
  if (await page.isEnabled("#mask-tint")) {
    await page.check("#mask-tint");
    assert.match(await page.textContent("#mask-status"), /3D tint on/);
    assert.match(await page.locator(".brainbrowser-volume canvas").getAttribute("aria-description"),
      /Overlay frame 0. Value 1\./);
    await page.uncheck("#mask-tint");
    await page.selectOption("#volume", "off");
  }
  await page.selectOption("#mask-opacity", "1");
  assert.deepEqual(await pixel(), [255, 90, 50, 255]);
  assert.equal(await label(), "Label 1");
  await page.selectOption("#mask-mode", "boundaries");
  assert.deepEqual(await pixel(), original);
  await page.press("#time", "End");
  assert.equal(await label(), "Label 0");
  await page.click("#mask-remove");
  assert.equal(await page.inputValue("#point"), "56, 36, ");
  assert(await page.isHidden("#mask-value"));

  // Permuted indices [1,3,1] share RAS [16,-12,0] with the sample point.
  const labels = Buffer.from(niftiFixture([5,5,3], [1,1,1], 1,
    [[0,-1,0,19], [1,0,0,-13], [0,0,1,-1]], (i,j,k) => i === 1 && j === 3 && k === 1 ? 8 : 0));
  const file = (extension, buffer) => ({ name: "private-mask." + extension, mimeType: "application/octet-stream", buffer });
  const choose = async (extension, buffer) => {
    await page.setInputFiles("#mask-local", file(extension, buffer));
    assert(await page.isVisible("#mask-confirm"));
  };
  const apply = async () => {
    await page.click("#mask-apply");
    await page.waitForFunction(() => document.getElementById("mask-status").textContent !== "Checking labels…");
  };
  await page.setViewportSize({ width: 390, height: 844 });
  await choose("nii", labels);
  assert(await page.evaluate(() => document.body.scrollWidth <= innerWidth));
  assert(await page.isHidden("#mask-value"));
  await page.click("#mask-cancel");
  assert(await page.isHidden("#mask-confirm"));
  await choose("nii.gz", gzipSync(labels));
  await apply();
  assert.equal(await label(), "Label 8");
  assert.equal(await page.inputValue("#point"), "56, 36, ");
  assert.equal(await page.textContent("#frame-number"), "12 / 12");
  await page.press("#time", "Home");
  assert.equal(await label(), "Label 8");
  assert.equal(await page.textContent("#scalar"), "Value 240");

  // Check the actual caption text before it is rasterized and the saved
  // axial pixel afterwards. Neither the file name nor a path belongs here.
  await page.selectOption("#mask-opacity", "1");
  await page.evaluate(() => {
    const ctx = CanvasRenderingContext2D.prototype;
    const draw = ctx.fillText;
    const lines = [];
    ctx.fillText = function(text, ...rest) { lines.push(text); draw.call(this, text, ...rest); };
    window.readCaption = () => { ctx.fillText = draw; return lines.join(" "); };
  });
  const [download] = await Promise.all([page.waitForEvent("download"), page.click("#snapshot")]);
  const caption = await page.evaluate(() => window.readCaption());
  assert.match(caption, /Label 8/);
  assert.doesNotMatch(caption, /private-mask/);
  assert.equal(download.suggestedFilename(), "brainbrowser.png");
  const png = await readFile(await download.path());
  assert.deepEqual(await page.evaluate(async bytes => {
    const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    ctx.drawImage(bitmap, -333, -310);
    bitmap.close();
    return [...ctx.getImageData(0, 0, 1, 1).data];
  }, new Uint8Array(png)), [255, 90, 50, 255]);

  // A fractional value outside all visible planes must fail before attachment.
  const bad = Buffer.from(labels);
  bad.writeFloatLE(0.5, 112);
  bad.writeInt16LE(1, 352);
  await choose("nii", bad);
  await apply();
  assert.match(await page.textContent("#mask-status"), /integer labels/);
  assert.equal(await label(), "Label 8");
  const replacement = Buffer.from(labels);
  replacement.writeInt16LE(11, 352 + 2 * (1 + 5 * (3 + 5)));
  await choose("nii", replacement);
  await page.evaluate(() => {
    document.getElementById("mask-apply").click();
    document.getElementById("mask-remove").click();
  });
  assert.equal(await label(), "Label 8");
  await choose("nii", replacement);
  await apply();
  assert.equal(await label(), "Label 11");
  await page.click("#reset");
  await page.waitForFunction(() => document.getElementById("mask-value").hidden);
  assert.equal(await page.inputValue("#point"), "40, 48, 36");

  const scan = Buffer.from(mghFixture(0));
  await page.setInputFiles("#local", file("mgh", scan));
  await page.waitForFunction(() => document.getElementById("frame-number").textContent === "1 / 2" &&
    !document.getElementById("volume").disabled);
  assert(await page.isHidden("#mask-sample"));
  await jump("1 3 2");
  await choose("mgh", scan);
  await apply();
  assert(await page.isHidden("#mask-value"), "multi-frame label files must fail");
  const single = scan.subarray(0, 284 + 60);
  single.writeInt32BE(1, 16);
  for (const [extension, bytes] of [["mgh", single], ["mgz", gzipSync(single)]]) {
    await choose(extension, bytes);
    await apply();
    assert.equal(await label(), "Label 162");
    await page.click("#mask-remove");
  }
  const unregistered = Buffer.from(labels);
  unregistered.writeInt16LE(0, 254);
  await page.setInputFiles("#local", file("nii", unregistered));
  await page.waitForFunction(() => document.getElementById("frame-number").textContent === "1 / 1" &&
    !document.getElementById("volume").disabled);
  assert(await page.isDisabled("#mask-open"));
  assert.match(await page.textContent("#mask-status"), /RAS coordinates/);
  assert(!(await page.textContent("body")).includes("private-mask"));
  console.log("Mask demo passed linked sphere, registered files, integer checks, PNG, cancellation and removal");
}
