// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";

// These pages use opaque sRGB text and backgrounds. Do not silently accept a
// new colour model or blended background that the calculation cannot measure.
export async function checkContrast(page, selector = "header *, main *, footer *") {
  const failures = await page.evaluate(selector => {
    function luminance(color) {
      if (!/^rgb\(\d+, \d+, \d+\)$/.test(color)) throw Error("Unexpected colour " + color);
      const [r, g, b] = color.match(/\d+/g).map(value => value / 255)
        .map(c => c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    }
    function background(el) {
      const color = getComputedStyle(el).backgroundColor;
      return color === "rgba(0, 0, 0, 0)" ? background(el.parentElement) : color;
    }
    const errors = [];
    for (const el of document.querySelectorAll(selector)) {
      if (!el.getClientRects().length || el.matches(":disabled")) continue;
      const style = getComputedStyle(el);
      if (style.clipPath === "inset(50%)") continue; // Viewer announcement for screen readers.
      function check(kind, color, surface, minimum) {
        const a = luminance(color), b = luminance(background(surface));
        const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
        if (ratio < minimum) errors.push([el.id || el.localName, kind, ratio, minimum]);
      }
      if (el.matches("input[type=search]") || [...el.childNodes].some(n => n.nodeType === 3 && n.data.trim())) {
        check("text", style.color, el, 4.5);
      }
      if (el.matches("button,.primary,input[type=search]")) check("border", style.borderColor, el.parentElement, 3);
      if (el.matches(":focus-visible")) check("focus", style.outlineColor, el.parentElement, 3);
    }
    return errors;
  }, selector);
  assert.deepEqual(failures, [], "Insufficient contrast on " + page.url());
}

export async function enlargedText(page) {
  const overflow = await page.evaluate(() => {
    const root = document.documentElement;
    root.style.fontSize = "200%";
    if (root.scrollWidth <= innerWidth) return null;
    const elements = [...document.body.querySelectorAll("*")].filter(el =>
      el.getBoundingClientRect().right > innerWidth || el.clientWidth && el.scrollWidth > el.clientWidth
    ).slice(0, 5).map(el => [el.id || el.localName, el.scrollWidth, el.clientWidth, getComputedStyle(el).fontFamily]);
    return { width: root.scrollWidth, viewport: innerWidth, elements };
  });
  assert.equal(overflow, null, "200% text must reflow on " + page.url() + " " + JSON.stringify(overflow));
}

export async function tabTo(target, reverse = false, results) {
  const page = target.page();
  // The macOS WebKit default uses Option+Tab to include links and buttons.
  const option = process.platform === "darwin" && page.context().browser().browserType().name() === "webkit";
  const key = (option ? "Alt+" : "") + (reverse ? "Shift+Tab" : "Tab");
  await page.keyboard.press(key);
  // Firefox may focus the scrolling list itself before its first link.
  if (results && await results.evaluate(el => el === document.activeElement)) await page.keyboard.press(key);
  // A sticky readout or header can hide a focused element. Sample more than
  // one point so a partially visible control can still pass. Do not scroll it.
  await page.waitForFunction(el => {
    const style = getComputedStyle(el);
    if (!el.matches(":focus-visible") || style.outlineStyle === "none" || !parseFloat(style.outlineWidth)) return false;
    const box = el.getBoundingClientRect();
    return [0.25, 0.5, 0.75].some(f => el.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height * f)));
  }, await target.elementHandle(), { timeout: 2000 }).catch(error => {
    throw Error("Keyboard focus obscured or missing on " + target + " at " + page.url(), { cause: error });
  });
}

export async function checkSearchAccess(page, base) {
  const viewport = page.viewportSize();
  await page.goto(base + "first-viewer.html");
  for (const selector of ["header .brand", "article h1"]) {
    const mark = page.locator(selector + " .wordmark");
    assert.equal(await mark.textContent(), "BrainBrowser");
    assert.equal(await mark.locator("b").textContent(), "Brain");
    assert.deepEqual(await mark.evaluate(node =>
      [getComputedStyle(node.firstElementChild).fontWeight, getComputedStyle(node).fontWeight]
    ), ["800", "400"]);
  }
  await page.setViewportSize({ width: 320, height: 740 });
  for (const [path, term] of [["", "React"], ["api.html", "viewer.load"], ["classic-api.html", "SurfaceViewer.start"]]) {
    await page.goto(base + path);
    const input = page.getByRole("searchbox");
    const results = page.locator("#matches, #results");
    // Reach guides and both API references from every search box. On the
    // current reference page the symbol links are local fragments.
    for (const [phrase, target] of [
      ["local files", "getting-started.html#open-a-nifti-file"],
      ["how do I take a screenshot?", "controls.html#save-a-png"],
      ["contrast", "controls.html#adjust-image-contrast"],
      ["registered contrasts", "inspection.html#compare-registered-contrasts"],
      ["inspectContrasts", "api.html#inspectContrasts"],
      ["viewer.setDisplay({ window: [0, 150] })", "api.html#viewer-setDisplay"],
      ["viewer.load(file)", "api.html#viewer-load"],
      ["SourceRef", "api.html#SourceRef"],
      ["sourceRef", "api.html#sourceRef"],
      ["@brainbrowser/viewer/geometry", "api.html#viewer-geometry"],
      ["SurfaceViewer.start", "classic-api.html#surface-viewer-start"],
      ["worldToVoxel()", "classic-api.html#volume-viewer-volume-worldtovoxel"]
    ]) {
      await input.fill(phrase);
      const link = results.locator("a").first();
      assert.equal(await link.evaluate(a => a.href), base + target, phrase);
      const label = await link.locator("small").textContent();
      assert.ok(label);
      if (phrase === "contrast") assert.match(label, /Window width/);
    }
    await input.press("ArrowDown");
    assert.ok(await results.locator("a").first().evaluate(a => document.activeElement === a));
    await page.keyboard.press("Escape");
    assert.ok(await input.evaluate(el => document.activeElement === el));
    assert.ok(await results.isHidden());
    if (!path) {
      for (const [phrase, target] of [
        ["open my scan", "getting-started.html#open-your-first-scan"],
        ["open NIfTI", "getting-started.html#open-a-nifti-file"],
        ["nii.gz", "getting-started.html#open-a-nifti-file"],
        ["how do I change the contrast of my scan?", "controls.html#adjust-image-contrast"],
        ["why is my image too dark?", "controls.html#adjust-image-contrast"],
        ["windowing", "controls.html#adjust-image-contrast"],
        ["color map", "controls.html#adjust-image-contrast"],
        ["image B", "controls.html#compare-scans"],
        ["image B is missing", "troubleshooting.html#image-b-is-missing-or-misaligned"],
        ["change frame", "controls.html#follow-a-time-series"],
        ["zoom", "controls.html#3d-cutaway"],
        ["RAS", "nifti-affine.html#locating-points"],
        ["starter", "integrations.html#start-a-new-project"],
        ["React", "integrations.html#react"],
        ["privacy", "getting-started.html#file-privacy"],
        ["browser requirements", "formats.html#browser-requirements"],
        ["formats", "formats.html#formats-and-limits"],
        ["file size", "formats.html#file-size-limits"],
        ["file too big", "formats.html#file-size-limits"],
        ["what formats are supported?", "formats.html#formats-and-limits"],
        ["gallery", "examples.html#example-gallery"],
        ["quality control", "examples.html#example-qc"],
        ["screenshot", "controls.html#save-a-png"],
        ["screenshot failed", "troubleshooting.html#png-export-fails"],
        ["ERR_MODULE_NOT_FOUND", "troubleshooting.html#the-viewer-is-blank"],
        ["Why is my screen blank?", "troubleshooting.html#the-viewer-is-blank"],
        ["Cannot find module '@brainbrowser/viewer'", "troubleshooting.html#the-viewer-is-blank"],
        ["3D needs WebGL2. You can still explore the linked slices.", "troubleshooting.html#slices-work-but-3d-is-missing"],
        ["RangeError: NIfTI load exceeds memory budget", "troubleshooting.html#a-file-fails-to-load"],
        ["Could not open the scan.", "troubleshooting.html#a-file-fails-to-load"],
        ["viewer.load", "api.html#viewer-load"],
        ["viewer.dispose", "api.html#viewer-dispose"],
        ["exportPNG()", "api.html#viewer-exportPNG"],
        ["keyboard controls", "controls.html#keyboard-controls"],
        ["install", "installation.html#install-the-viewer-with-npm"],
        ["npm", "installation.html#install-the-viewer-with-npm"],
        ["first viewer", "first-viewer.html#build-your-first-brainbrowser-viewer"],
        ["reproduce a finding", "reproducibility.html#reproduce-a-finding"],
        ["citation", "credits.html#citation-and-contributors"]
      ]) {
        await input.fill(phrase);
        assert.equal(await results.locator("a").first().getAttribute("href"), target, phrase);
      }
    } else if (path === "classic-api.html") {
      assert.equal(await page.locator("#brainbrowser h2 .wordmark").textContent(), "BrainBrowser");
      assert.equal(await page.locator('article[data-name^="BrainBrowser."] h3 .wordmark').count(), 0);
    }
    await input.fill(term);
    await enlargedText(page);
    await tabTo(results.locator("a").first(), false, results);
    await checkContrast(page, "header *");
    await tabTo(input, true, results);
    await input.fill("nosuchbrainbrowserterm");
    assert.match(await page.locator(path ? "#status" : "#matches").textContent(), /No (guide )?matches/);
    await checkContrast(page, "header *");
  }
  await page.setViewportSize(viewport);
}
