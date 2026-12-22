// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { checkGuideLinks } from "./consumer-examples.mjs";
import { enlargedText, tabTo } from "./consumer-access.mjs";

// Check the full publication in both directions, including links in the
// classic and typed references. A language switch must never change code.
export function checkEditions(output) {
  const files = dir => readdirSync(join(output, dir), { recursive: true })
    .map(file => file.replaceAll("\\", "/")).filter(file => file.endsWith(".html") &&
      !file.startsWith("fr/") && !file.startsWith("examples/vendor/")).sort();
  const english = files(".");
  assert.deepEqual(files("fr"), english);
  for (const file of english) {
    const read = dir => readFileSync(join(output, dir, file), "utf8");
    const a = read("."), b = read("fr");
    for (const [source, lang, other, prefix] of [[a, "en-CA", "fr-CA", "fr/"], [b, "fr-CA", "en-CA", ""]]) {
      const base = new URL((prefix ? "" : "fr/") + file, "https://example.org/docs/");
      const toggles = [...source.matchAll(/<a class="language" href="([^"]+)" hreflang="([^"]+)"/g)];
      assert.equal(toggles.length, 1, file);
      assert.equal(toggles[0][2], other);
      assert.ok(source.includes('<html lang="' + lang + '"'), file);
      assert.equal(new URL(toggles[0][1], base).pathname, "/docs/" + prefix + file);
    }
    const ids = html => [...html.matchAll(/\sid="([^"]+)"/g)].map(match => match[1]).sort();
    const code = html => html.match(/<pre(?: class="signature")?><code[^>]*>[\s\S]*?<\/code><\/pre>/g);
    const inline = html => (html.match(/<code>.*?<\/code>/gs) ?? []).sort();
    assert.deepEqual(inline(b), inline(a), file + " inline code");
    assert.deepEqual(ids(b), ids(a), file + " bookmarks");
    assert.deepEqual(code(b), code(a), file + " code and signatures");
  }
}

export async function checkLanguage(page, base, published) {
  const fr = base + "fr/";
  const toggle = page.locator("a[hreflang]");
  const viewport = page.viewportSize();
  await page.setViewportSize({ width: 320, height: 760 });
  await page.goto(base + "index.html#reproduce-a-finding");
  await enlargedText(page);
  await toggle.click();
  await page.waitForURL(fr + "index.html#reproduce-a-finding");
  assert.equal(await page.locator("h1").textContent(), "Explorez une image. Reproduisez une mesure.");
  assert.equal(await toggle.textContent(), "English");
  await enlargedText(page);
  await page.setViewportSize(viewport);
  await checkGuideLinks(page);
  if (published) {
    await page.locator("#reset:enabled").waitFor();
    assert.equal(await page.locator("#readout").textContent(), "Voxel 88; 96; 88 · Valeur 48");
    assert.equal(await page.locator("#viewer .brainbrowser-viewer").getAttribute("lang"), "fr-CA");
    const axial = page.locator('#viewer canvas[data-plane="axial"]');
    assert.match(await axial.getAttribute("aria-label"), /^Coupe axiale 88\./);
    await axial.focus();
    await page.keyboard.press("ArrowRight");
    await page.locator("#readout").filter({ hasText: "Voxel 89; 96; 88 · Valeur 39" }).waitFor();
    await page.keyboard.press("ArrowLeft");
    await page.locator("#readout").filter({ hasText: "Voxel 88; 96; 88 · Valeur 48" }).waitFor();
    await page.getByRole("button", { name: "IRMf au repos" }).click();
    await page.locator("#frame:enabled").press("End");
    await page.locator("#readout").filter({ hasText: "Valeur 173,868" }).waitFor();
    await page.locator(".signal-stats").filter({ hasText: "Moyenne 170,309 · Δ +3,559" }).waitFor();
    assert.match(await page.locator(".signal-plot").getAttribute("aria-label"), /174,348; .*173,868/);
    await page.locator('.anatomy canvas[aria-label^="Coupe axiale"]').waitFor();
  } else {
    const download = page.locator("article [download]");
    assert.equal(await download.textContent(), "Télécharger la visionneuse");
    assert.equal(await download.evaluate(a => a.href), base + (await page.locator(".shell").first().textContent()).split("./")[1]);
  }
  const query = page.locator("#query");
  for (const [term, expected] of [["contraste", "controls.html#adjust-image-contrast"],
    ["coordonnees", "nifti-affine.html#locating-points"], ["capture d’écran", "controls.html#save-a-png"],
    ["capture d'écran", "controls.html#save-a-png"], ["fMRI", "controls.html#resting-state-fmri"],
    ["viewer.load", "api.html#viewer-load"]]) {
    await query.fill(term);
    assert.equal(await page.locator("#matches a").first().getAttribute("href"), expected, term);
  }
  await query.press("Enter");
  await page.waitForURL(fr + "api.html#viewer-load");
  await page.locator("#search").fill("SurfaceViewer.start");
  await page.locator("#search").press("Enter");
  await page.waitForURL(fr + "classic-api.html#surface-viewer-start");
  await toggle.click();
  await page.waitForURL(base + "classic-api.html#surface-viewer-start");

  // Follow the documented keyboard task and restore a saved measurement
  // in both languages. The neighbouring synthetic voxel shares its value:
  // checking only intensity would miss a selection regression.
  for (const [root, valueLabel, indexLabel] of [[base, "Value", "Frame index"], [fr, "Valeur", "Indice de l’image"]]) {
    await page.goto(root + "examples/index.html#synthetic");
    const readout = page.locator("#readout");
    const frame = page.locator("#frame");
    const expectPoint = (voxel, value) => readout.filter({ hasText: "Voxel " + (root === fr ? voxel.replaceAll(", ", "; ") : voxel) + " · " + valueLabel + " " + value }).waitFor();
    await expectPoint("24, 24, 24", 144);
    await frame.focus();
    const canvases = page.locator("#viewer canvas");
    for (const canvas of await canvases.all()) {
      await tabTo(canvas);
      if (await canvas.getAttribute("data-plane") === "axial") break;
    }
    assert.equal(await page.locator(":focus").getAttribute("data-plane"), "axial");
    await page.keyboard.press("ArrowRight");
    await expectPoint("25, 24, 24", 144);
    await frame.press("End");
    await expectPoint("25, 24, 24", 192);
    await page.locator("#save").click();
    const saved = JSON.parse(await page.locator("#record").textContent());
    assert.deepEqual(saved.state.storedVoxel, [25, 24, 24]);
    assert.equal(saved.state.frame, 3);
    assert.equal(saved.value, 192);
    await frame.press("Home");
    await expectPoint("25, 24, 24", 144);
    await page.locator('canvas[data-plane="axial"]').press("ArrowLeft");
    await expectPoint("24, 24, 24", 144);
    await page.locator("#restore").click();
    await expectPoint("25, 24, 24", 192);
    assert.equal(await frame.inputValue(), "4");
    assert.match(await page.locator("#precision").textContent(), new RegExp(indexLabel + " 3"));
  }

  await page.goto(fr + "examples/playback.html#synthetic/25,24,24/3");
  await page.locator("#frame:enabled").waitFor();
  assert.equal(await page.locator("#frame").inputValue(), "4");
  const axial = page.locator('canvas[data-plane="axial"]');
  assert.equal(await page.locator("#viewer .brainbrowser-viewer").getAttribute("lang"), "fr-CA");
  assert.match(await axial.getAttribute("aria-label"), /^Coupe axiale 24\./);
  assert.match(await axial.getAttribute("aria-description"), /Voxel de stockage 25; 24; 24\. Indice de l’image 3\. Valeur 192\. Les flèches/);
  await page.locator("#frame").press("ArrowLeft");
  await page.waitForFunction(() => document.querySelector("a[hreflang]").hash === "#synthetic/25,24,24/2");
  await toggle.click();
  await page.waitForURL(base + "examples/playback.html#synthetic/25,24,24/2");
  await page.locator("#frame:enabled").waitFor();
  assert.equal(await page.locator("#frame").inputValue(), "3");
  assert.match(await axial.getAttribute("aria-description"), /Stored voxel 25, 24, 24\. Frame 2\./);
  await page.goto(fr + "examples/review.html");
  await page.locator("#mode:enabled").selectOption("checkerboard");
  await page.getByRole("heading", { name: "A / B — Damier" }).waitFor();
  assert.match(await page.locator("#a .reading").textContent(), /130; 96; 4/);
  assert.match(await page.locator("#probe").textContent(), /34; 0; 0/);
  if (published) {
    await page.goto(fr + "nifti-affine.html");
    const choice = page.getByRole("button", { name: "Radiologique" });
    await choice.click();
    assert.equal(await choice.getAttribute("aria-pressed"), "true");
    assert.equal(await page.locator(".coordinates").textContent(), "RAS 0,50; 5,37; -8,90 mm");
    await page.goto(fr + "embedding.html");
    await page.locator('[data-guide="embedding"][data-ready="true"]').waitFor();
    assert.equal(await page.locator('#viewer .brainbrowser-viewer[lang="fr-CA"]').count(), 2);
    await page.getByRole("button", { name: "Fermer la seconde visionneuse" }).click();
    await page.getByRole("button", { name: "Rouvrir la seconde visionneuse" }).click();
    await page.locator('canvas[data-plane="sagittal"][aria-label^="Coupe sagittale"]').waitFor();
    await page.goto(fr + "examples.html");
    await page.getByRole("button", { name: "Surfaces corticales liées", exact: true }).click();
    await page.locator("canvas.cortex").waitFor();
    assert.equal(await page.locator("canvas.cortex").getAttribute("lang"), "fr-CA");
    assert.equal(await page.locator("#viewer .brainbrowser-viewer").getAttribute("lang"), "fr-CA");
    assert.match(await page.locator('canvas[data-plane="sagittal"]').getAttribute("aria-label"), /^Coupe sagittale/);
    await page.locator("#gallery-query").fill("controle qualite");
    assert.equal(await page.locator(".gallery li:visible h3").textContent(), "Comparer des images recalées");
    await page.locator("#gallery-query").fill("mosaique");
    assert.equal(await page.locator(".gallery li:visible").count(), 1);
    await page.locator(".gallery li:visible a").last().click();
    await page.locator("#example-code[open] pre code").waitFor();
    assert.match(await page.locator("#example-code code").textContent(), /Niveaux de gris/);
  }
}
