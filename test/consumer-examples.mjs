// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { gzipSync } from "node:zlib";
import niftiFixture from "./nifti1-fixture.js";
import { checkContrast, enlargedText, tabTo } from "./consumer-access.mjs";

// Drive the same HTML, modules and package files that a reader receives.
export async function checkExamples(page, base) {
  const centre = "Voxel 24, 24, 24 · Value 144";
  const readout = page.locator("#readout");
  const canvases = page.locator("#viewer canvas");
  const axial = page.locator('#viewer canvas[data-plane="axial"]');
  const status = page.locator("#status");
  const viewport = page.viewportSize();
  const forced = page.context().browser().browserType().name() === "chromium";
  async function checkAccess(lastControl) {
    const source = page.getByRole("link", { name: "Source and licence", exact: true });
    assert.equal(await source.evaluate(link => link.href), base + "support.html#source-and-license");
    assert.equal(await status.getAttribute("role"), "status");
    assert.equal(await readout.getAttribute("aria-live"), "off");
    assert.deepEqual(await page.evaluate(() => [
      document.documentElement.scrollWidth <= innerWidth,
      matchMedia("(prefers-reduced-motion: reduce)").matches,
      document.getAnimations().length
    ]), [true, true, 0]);
    await enlargedText(page);
    const control = page.locator(lastControl);
    await control.focus();
    for (const index of [0, 1, 2]) await tabTo(canvases.nth(index));
    await checkContrast(page);
    if (forced) {
      await page.emulateMedia({ forcedColors: "active" });
      assert.ok(await page.evaluate(() => matchMedia("(forced-colors: active)").matches));
    }
    for (const target of [canvases.nth(1), canvases.first(), control]) await tabTo(target, true);
    if (forced) await page.emulateMedia({ forcedColors: "none" });
  }
  // A transient loss preserves the last selection. If repainting fails too,
  // the scan is revoked and the host must remove its stale measurements.
  async function failRepaint() {
    await axial.evaluate(canvas => {
      canvas.dispatchEvent(new Event("contextlost"));
      canvas.getContext = () => { throw Error("private-id"); };
      canvas.dispatchEvent(new Event("contextrestored"));
    });
    await status.filter({ hasText: "display was lost" }).waitFor();
    await checkContrast(page);
    assert.doesNotMatch(await status.textContent(), /private-id/);
    assert.equal(await canvases.count(), 0);
    assert.equal(await readout.textContent(), "");
  }
  const waitForValue = value => readout.filter({ hasText: value }).waitFor();
  const openFile = (name, buffer) => page.locator("#file").setInputFiles({
    name, buffer, mimeType: "application/octet-stream"
  });

  await page.goto(base + "examples/#synthetic");
  await waitForValue(centre);
  assert.equal(await canvases.count(), 3);
  // The example must track the pointer before release, including on Safari.
  const box = await axial.boundingBox();
  // The slice fills the middle 7/8 of a square canvas. Aim at voxel centres.
  const step = box.width * 7 / 8 / 48;
  const point = i => page.mouse.move(box.x + box.width / 2 + (i - 23.5) * step, box.y + box.height / 2 - step / 2);
  await point(14);
  await page.mouse.down();
  await waitForValue("Voxel 14, 24, 24");
  await point(24);
  await waitForValue(centre);
  await page.mouse.up();
  await axial.press("ArrowLeft");
  assert.equal(await readout.textContent(), "Voxel 23, 24, 24 · Value 144");
  await page.setViewportSize({ width: 320, height: 700 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await checkAccess("#frame");
  await page.locator("#close").press("Enter");
  assert.equal(await canvases.count(), 0);
  assert.equal(await readout.textContent(), "");
  assert.ok(await page.locator("#sample").evaluate(button => document.activeElement === button));

  await openFile("private-id.nii", Buffer.from("incomplete"));
  await status.filter({ hasText: "Could not open" }).waitFor();
  await checkContrast(page);
  assert.match(await status.textContent(), /complete scalar/);
  assert.doesNotMatch(await status.textContent(), /smaller|private-id/);
  assert.equal(await canvases.count(), 0);
  // An asymmetric input distinguishes a successful retry from the sample.
  const bytes = niftiFixture([6, 4, 3], [1, 1, 1], 1,
    [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0]], (i, j, k) => i + 10 * j + 100 * k);
  await openFile("valid.nii.gz", gzipSync(Buffer.from(bytes)));
  await waitForValue("Voxel 3, 2, 1 · Value 123");
  await failRepaint();
  await page.locator("#sample").click();
  await waitForValue(centre);
  assert.equal(await canvases.count(), 3);

  await page.goto(base + "examples/playback.html#synthetic");
  await waitForValue(centre);
  await checkAccess("#frame");
  await page.locator("#frame").press("End");
  await waitForValue("Voxel 24, 24, 24 · Value 192");
  assert.equal(await page.locator("#counter").textContent(), "4 / 4");
  // Restart at the final frame so the next tick needs a redraw immediately.
  const play = page.getByRole("button", { name: "Play", exact: true });
  await axial.evaluate(canvas => canvas.dispatchEvent(new Event("contextlost")));
  await play.press("Enter");
  await status.filter({ hasText: "Playback stopped" }).waitFor();
  await checkContrast(page);
  assert.match(await status.textContent(), /Frame 4.*Try Play/);
  assert.ok(await play.isEnabled());
  assert.equal(await page.locator("#frame").getAttribute("aria-valuetext"), "Frame 4 of 4");
  assert.equal(await readout.textContent(), "Voxel 24, 24, 24 · Value 192");
  await page.locator("#frame").press("Home");
  await status.filter({ hasText: "Could not change frames" }).waitFor();
  assert.equal(await page.locator("#frame").inputValue(), "4");
  await axial.evaluate(canvas => canvas.dispatchEvent(new Event("contextrestored")));
  await play.press("Enter");
  await waitForValue(centre);
  await page.getByRole("button", { name: "Pause", exact: true }).press("Enter");
  assert.equal(await status.textContent(), "");
  await failRepaint();
  assert.equal(await page.locator(".controls :disabled").count(), 2);
  assert.equal(await page.locator("#counter").textContent(), "");

  // An out-of-bounds voxel must not apply even the valid part of the selection.
  await page.goto(base + "examples/findings.html#synthetic/48,24,24/3");
  await waitForValue(centre);
  await checkAccess("#save");
  await axial.press("ArrowRight");
  await page.locator("#save").click();
  await page.getByText("Saved JSON", { exact: true }).press("Enter");
  await tabTo(page.locator("#record"));
  await checkContrast(page);
  const finding = JSON.parse(await page.locator("#record").textContent());
  assert.deepEqual(finding.state.storedVoxel, [25, 24, 24]);
  assert.equal(finding.value, 144);
  await axial.press("ArrowLeft");
  assert.equal(await readout.textContent(), centre);
  await page.locator("#restore").click();
  await page.locator("#status").filter({ hasText: "Verified and restored" }).waitFor();
  assert.equal(await readout.textContent(), "Voxel 25, 24, 24 · Value 144");
  await axial.press("ArrowLeft");
  finding.state.source.revision = "changed";
  await page.locator("#record").evaluate((record, changed) => { record.textContent = JSON.stringify(changed); }, finding);
  await page.locator("#restore").press("Enter");
  await status.filter({ hasText: "Could not verify" }).waitFor();
  await checkContrast(page);
  assert.equal(await readout.textContent(), centre);
  await page.locator("#save").press("Enter");
  await page.locator("#restore").press("Enter");
  await status.filter({ hasText: "Verified and restored" }).waitFor();
  await failRepaint();
  assert.equal(await page.locator(".controls :disabled").count(), 2);

  await page.goto(base + "examples/playback.html#synthetic/25,24,24/3");
  const moved = "Voxel 25, 24, 24 · Value 192";
  await waitForValue(moved);
  await page.getByRole("link", { name: "Findings", exact: true }).click();
  await page.waitForURL(base + "examples/findings.html#synthetic/25,24,24/3");
  await waitForValue(moved);
  await page.getByRole("link", { name: "Viewer", exact: true }).click();
  await page.waitForURL(base + "examples/index.html#synthetic/25,24,24/3");
  await waitForValue(moved);
  await page.emulateMedia({ reducedMotion: null, forcedColors: null });
  await page.setViewportSize(viewport);
}

// Resolve every guide and reference from the current project path.
export async function checkGuideLinks(page) {
  const broken = await page.evaluate(async () => {
    const examples = new URL("examples/", location.href).pathname;
    const docs = new Map();
    const links = document.querySelectorAll("#navigation a");
    for (const link of links) {
      const response = await fetch(link.href);
      if (!response.ok) throw Error(link.href);
      const doc = new DOMParser().parseFromString(await response.text(), "text/html");
      docs.set(link.pathname, doc);
    }
    const broken = [];
    const bookmarks = {
      "index.html": ["brainbrowser-for-developers", "install-the-viewer", "show-a-scan"],
      "getting-started.html": ["run-the-examples", "get-the-viewer-archive", "install-in-your-app", "choose-a-recipe"]
    };
    for (const [path, doc] of docs) {
      for (const id of bookmarks[path.split("/").pop()] ?? []) {
        if (!doc.getElementById(id)) broken.push(path + "#" + id);
      }
      for (const link of doc.querySelectorAll("a[href]:not([hreflang])")) {
        const target = new URL(link.getAttribute("href"), location.origin + path);
        if (target.origin !== location.origin || target.pathname.startsWith(examples) || target.pathname === new URL("../examples/LICENSE", location.href).pathname || link.hasAttribute("download")) continue;
        const destination = docs.get(target.pathname);
        if (!destination || target.hash && !destination.getElementById(decodeURIComponent(target.hash.slice(1)))) {
          broken.push(path + " → " + target.href);
        }
      }
    }
    return broken;
  });
  assert.deepEqual(broken, []);
}
