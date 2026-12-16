// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { headlessReport } from "./report.mjs";

export async function verifyRemote(page) {
  const stage = expected => page.waitForFunction(
    value => document.querySelector("#remote-stage").innerText === value, expected
  );
  const index = page.locator("#remote-i");
  const frame = page.locator("#remote-frame");

  await page.click("#load-remote");
  await stage("Frame 0");
  assert.equal(await page.innerText("#remote-bytes"), "632 bytes read");
  assert.match(await page.innerText("#remote-memory"), /^280 bytes cached/);
  await frame.press("End");
  await stage("Frame 3");
  assert.equal(await page.innerText("#remote-value"), "3321");
  assert.equal(await page.innerText("#remote-bytes"), "912 bytes read");
  await frame.press("Home");
  await stage("Frame 0");
  assert.equal(await page.innerText("#remote-bytes"), "1192 bytes read");
  assert.match(await page.innerText("#remote-memory"), /^280 bytes cached/);
  await page.selectOption("#remote-strategy", "full");
  await page.click("#load-remote");
  await stage("Preview");
  await page.click("#cancel-remote");
  await stage("Cancelled");
  assert.ok(await page.isHidden("#remote-slice"));

  // Restart on the same page. The server delays the first range after frame zero.
  await page.click("#load-remote");
  await stage("Preview");
  assert.equal(await page.innerText("#remote-bytes"), "632 / 1472 bytes");
  const slice = await page.locator("#remote-slice").evaluate(canvas => ({
    width: canvas.width, height: canvas.height,
    pixels: [...canvas.getContext("2d").getImageData(0, 0, 5, 7).data]
  }));
  const expected = new Uint8ClampedArray(5 * 7 * 4);
  for (let y = 0; y < 7; y++) {
    for (let i = 0; i < 5; i++) {
      const gray = (300 + 10 * (6 - y) + i) / 2;
      expected.set([gray, gray, gray, 255], (y * 5 + i) * 4);
    }
  }
  assert.deepEqual(slice, { width: 5, height: 7, pixels: [...expected] });
  assert.deepEqual(await index.evaluate(el => [el.min, el.value, el.max]), ["0", "1", "4"]);
  assert.ok(await frame.isDisabled());
  await index.press("ArrowRight");
  assert.equal(await page.innerText("#remote-value"), "322");
  assert.equal(await page.innerText("#remote-stage"), "Preview");

  await stage("Complete");
  assert.equal(await page.innerText("#remote-bytes"), "1472 / 1472 bytes");
  assert.ok(await frame.isEnabled());
  assert.equal(await index.inputValue(), "2");
  assert.equal(await page.innerText("#remote-value"), "322");
  await frame.press("End");
  assert.equal(await frame.inputValue(), "3");
  assert.equal(await page.innerText("#remote-value"), "3322");
  await index.press("ArrowLeft");

  const report = JSON.parse(await page.textContent("#remote-report"));
  assert.deepEqual(report, await headlessReport());
  const classic = await page.evaluate(async () => {
    const { createNiftiGeometry, measureVoxel } = await import("./geometry/index.mjs");
    const bytes = window.niftiFixture([5, 7, 4], [2, 3, 4], 4,
      [[2, 0, 0, 10], [0, 3, 0, 20], [0, 0, 4, 30]],
      (i, j, k, t) => 1000 * t + 100 * k + 10 * j + i);
    const volume = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("Classic NIfTI loader timed out")), 3000);
      window.BrainBrowser.VolumeViewer.volume_loaders.nifti1({ nii_source: bytes }, loaded => {
        clearTimeout(timer);
        resolve(loaded);
      });
    });
    return measureVoxel(createNiftiGeometry(volume), { space: "storedVoxel", xyz: [1, 2, 3] }, [0, 3]);
  });
  assert.deepEqual(report, classic);
  console.log("Remote preview passed cancellation, restart, pixels, selection and classic/headless parity");
}
