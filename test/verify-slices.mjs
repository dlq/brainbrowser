// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { mghFixture } from "./mgh-fixture.mjs";

async function verifyMgh(page) {
  const result = await page.evaluate(async data => {
    const { createViewer } = await import("/viewer/index.mjs");
    const { decodeMgh } = await import("/geometry/index.mjs");
    const host = document.body.appendChild(document.createElement("section"));
    const viewer = createViewer(host, { display: { layout: "axial", cursor: false, window: [-60, 60] } });
    try {
      await viewer.load(decodeMgh(Uint8Array.from(data)));
      viewer.setPosition({ space: "worldMM", xyz: [9, -8, 7] });
      await viewer.setFrame(1);
      const source = { id: "example", revision: "2" };
      const saved = JSON.parse(JSON.stringify(viewer.capture(source)));
      await viewer.setFrame(0);
      viewer.setPosition({ space: "storedVoxel", xyz: [0, 0, 0] });
      const { nearestStoredVoxel, value, worldMM } = await viewer.restore(source, saved);
      const canvas = host.querySelector("canvas");
      const pixel = canvas.getContext("2d").getImageData(canvas.width / 2, canvas.height / 2, 1, 1);
      return { nearestStoredVoxel, value, worldMM, pixel: [...pixel.data], signal: await viewer.sampleSeries() };
    } finally {
      viewer.dispose();
      host.remove();
    }
  }, [...mghFixture()]);
  assert.deepEqual(result, { nearestStoredVoxel: [1, 3, 2], value: 34, worldMM: [9, -8, 7],
    pixel: [200, 200, 200, 255], signal: [{ frame: 0, value: -26 }, { frame: 1, value: 34 }] });
}

// A second viewer in stored order. The top-left sample is 7 and the
// centre is 5. Keep an editable field in the host alongside the grid.
async function mountProbe(hidden) {
  const { createSliceView, normalizeSliceDisplay } = await import("/viewer/slices.mjs");
  const { createNiftiGeometry } = await import("/geometry/index.mjs");
  const image = createNiftiGeometry({
    type: "nifti", data: Uint8Array.of(1, 2, 3, 4, 5, 6, 7, 8, 9),
    header: { nifti: { dimensions: [3, 3, 1], xyztUnits: 2, qform: { code: 0, qfac: 1 }, sform: { code: 0 } } }
  });
  const host = document.createElement("section");
  host.id = "slice-probe";
  host.hidden = hidden;
  host.style.maxWidth = "240px";
  document.body.prepend(host);
  host.appendChild(document.createElement("input")).value = "abc";
  const picks = [];
  const view = createSliceView(host, position => picks.push(position.xyz));
  let samples = 0;
  const measured = { ...image, sample(...args) { samples++; return image.sample(...args); } };
  view.draw(measured, { space: "storedVoxel", xyz: [1, 1, 0] }, 0,
    normalizeSliceDisplay({ layout: "axial", cursor: false, window: [0, 255] }));
  window.sliceProbe = { host, view, picks, samples };
}

async function verifyIsolation(page, primary) {
  await page.evaluate(mountProbe, true);
  const canvas = page.locator("#slice-probe canvas");
  const field = page.locator("#slice-probe input");
  try {
    const before = await page.evaluate(() => window.sliceTest.picks.length);
    assert.equal(await canvas.boundingBox(), null);
    await canvas.dispatchEvent("click");
    await page.evaluate(() => { window.sliceProbe.host.hidden = false; });
    await canvas.waitFor();
    // Every 448 × 448 interior pixel is known. Read each of the nine
    // voxels once, plus the single accessible readout at the cursor.
    assert.equal(await page.evaluate(() => window.sliceProbe.samples), 10);
    assert.equal(await canvas.evaluate(c => {
      const { data } = c.getContext("2d").getImageData(32, 32, 448, 448);
      for (let y = 0; y < 448; y++) {
        for (let x = 0; x < 448; x++) {
          const expected = 7 + Math.floor(3 * (x + 0.5) / 448) - 3 * Math.floor(3 * (y + 0.5) / 448);
          const offset = (448 * y + x) * 4;
          if (data[offset] !== expected || data[offset + 1] !== expected ||
              data[offset + 2] !== expected || data[offset + 3] !== 255) return [x, y];
        }
      }
      return null;
    }), null);
    await canvas.click({ position: { x: 48, y: 48 } });
    await canvas.press("ArrowRight");
    await field.focus();
    await field.evaluate(input => input.setSelectionRange(1, 1));
    await field.press("ArrowRight");
    assert.equal(await field.evaluate(input => input.selectionStart), 2);
    assert.equal(await page.evaluate(() => window.sliceTest.picks.length), before);
    await primary.press("ArrowRight");
    assert.deepEqual(await page.evaluate(() => window.sliceProbe.picks), [[0, 2, 0], [2, 1, 0]]);
    assert.deepEqual(await page.evaluate(n => window.sliceTest.picks.slice(n).map(p => p.xyz), before), [[2, 2, 1]]);
  } finally {
    await page.evaluate(() => {
      window.sliceProbe.view.dispose();
      window.sliceProbe.host.remove();
      delete window.sliceProbe;
    });
  }
}

// Exercise the actual viewer's synchronous selection and redraw. Drive focus
// through the host with Tab, without programmatically focusing any canvas.
async function verifyKeyboard(page) {
  await page.evaluate(async () => {
    const { createViewer } = await import("/viewer/index.mjs");
    const host = document.createElement("section");
    host.id = "keyboard-test";
    host.style.width = "520px";
    document.body.prepend(host);
    const before = host.appendChild(document.createElement("input"));
    const viewer = createViewer(host.appendChild(document.createElement("div")));
    host.appendChild(document.createElement("input")).id = "exit";
    await viewer.load(window.sliceTest.image);
    viewer.setPosition({ space: "storedVoxel", xyz: [2, 3, 1] });
    await viewer.setFrame(1);
    window.keyboardTest = { host, viewer };
    before.focus();
  });
  const host = page.locator("#keyboard-test");
  const panels = host.getByRole("application");
  const status = host.getByRole("status");
  const key = name => page.keyboard.press(name);
  const active = () => host.locator("canvas:focus").getAttribute("aria-label", { timeout: 1500 });
  const voxel = () => page.evaluate(() => window.keyboardTest.viewer.selection.storedVoxel);
  try {
    assert.equal(await host.getByRole("group", { name: "Volume slices" }).count(), 1);
    assert.equal(await panels.count(), 3);
    assert.equal(await status.count(), 1);
    await key("Tab");
    assert.match(await active(), /^axial slice 1\. Left L, right R, top A, bottom P/);
    assert.match(await panels.first().getAttribute("aria-description"), /Stored voxel 2, 3, 1\. Frame 1\. Value 1132/);
    await key("Shift+ArrowRight");
    assert.deepEqual(await voxel(), [2, 3, 1]);
    assert.equal(await status.textContent(), "");
    await key("PageDown");
    assert.deepEqual(await voxel(), [2, 3, 2]);
    assert.equal(await status.textContent(), "Stored voxel 2, 3, 2. Frame 1. Value 1232.");
    await key("Tab");
    assert.match(await active(), /^coronal slice 2/);
    await key("PageDown");
    assert.deepEqual(await voxel(), [3, 3, 2]);
    await key("Tab");
    assert.match(await active(), /^sagittal slice 3/);
    await key("PageDown");
    assert.deepEqual(await voxel(), [3, 2, 2]); // Stored j decreases towards +R.
    await key("Home");
    assert.deepEqual(await voxel(), [3, 6, 2]);
    await key("End");
    assert.deepEqual(await voxel(), [3, 0, 2]);
    await page.evaluate(() => window.keyboardTest.viewer.setDisplay({ layout: "axial" }));
    assert.match(await active(), /^axial slice 2/); // Previously focused canvas was removed.
    await key("PageUp");
    assert.deepEqual(await voxel(), [3, 0, 1]);

    // Leave the original selection between two noncontiguous tiles.
    await page.evaluate(() => window.keyboardTest.viewer.setDisplay({
      layout: "lightbox", cursor: false, lightbox: { plane: "axial", first: 0, count: 24, step: 2 }
    }));
    assert.match(await active(), /^Lightbox 1 of 2\. axial slice 0/);
    assert.equal(await host.locator("canvas[tabindex='0']").count(), 1);
    assert.equal(await host.locator("canvas[aria-current]").count(), 0);
    await key("Enter");
    assert.deepEqual(await voxel(), [3, 0, 0]);
    await key("PageDown");
    assert.match(await active(), /^Lightbox 2 of 2\. axial slice 2/);
    assert.deepEqual(await voxel(), [3, 0, 2]);
    assert.equal(await panels.nth(1).getAttribute("aria-current"), "true");
    assert.match(await panels.nth(1).getAttribute("aria-description"), /Value 1203/);
    await key("Tab");
    assert.equal(await host.locator("#exit:focus").count(), 1);
    await key("Shift+Tab");
    assert.match(await active(), /^Lightbox 2 of 2/);
    await key("Home");
    await key("ArrowLeft");
    assert.deepEqual(await voxel(), [3, 1, 0]);
    await key("End");
    assert.deepEqual(await voxel(), [3, 1, 2]);
    await key("PageUp");
    await page.evaluate(() => window.keyboardTest.viewer.setPosition({ space: "storedVoxel", xyz: [0, 0, 1] }));
    await key("Space");
    assert.deepEqual(await voxel(), [0, 0, 0]);

    // Time changes refresh the description. They must never enqueue a
    // polite announcement per frame or change a focused panel's name.
    assert.equal(await page.evaluate(async () => {
      const { viewer, host } = window.keyboardTest;
      await viewer.setFrame(0);
      const changes = [];
      const watch = new MutationObserver(entries => changes.push(...entries));
      watch.observe(host.querySelector('[role="status"]'), { childList: true });
      watch.observe(host.querySelector("canvas:focus"), { attributeFilter: ["aria-label"] });
      await viewer.setFrame(1);
      await viewer.setFrame(0);
      watch.disconnect();
      return changes.length;
    }), 0);
    assert.equal(await status.textContent(), "");
    assert.match(await panels.first().getAttribute("aria-description"), /Frame 0\. Value 0\./);
  } finally {
    await page.evaluate(() => {
      window.keyboardTest.viewer.dispose();
      window.keyboardTest.host.remove();
      delete window.keyboardTest;
    });
  }
}

async function verifyExportErrors(page) {
  // The normal host has a same-origin CSP. Give only this separate page
  // a cross-origin image, intercepted locally without any network access.
  const probe = await page.context().browser().newPage();
  try {
    const url = new URL("/slice-export", page.url()).href;
    const image = "https://synthetic-image.test/pixel.png";
    const png = await page.evaluate(() => {
      const pixel = document.createElement("canvas");
      pixel.width = pixel.height = 1;
      return pixel.toDataURL().split(",")[1];
    });
    await probe.route(image, route => route.fulfill({ body: Buffer.from(png, "base64"), contentType: "image/png" }));
    await probe.route(url, route => route.fulfill({ contentType: "text/html", body: '<img src="' + image + '">' }));
    await probe.goto(url);
    await probe.evaluate(mountProbe, false);
    const result = await probe.evaluate(async () => {
      const { host, view } = window.sliceProbe;
      const proto = HTMLCanvasElement.prototype;
      const encode = proto.toBlob;
      let failure, readback, exported;
      try {
        proto.toBlob = callback => queueMicrotask(() => callback(null));
        await view.exportPNG();
      } catch (error) {
        failure = error.message;
      } finally {
        proto.toBlob = encode;
      }
      const recovered = (await view.exportPNG()).type;
      const ctx = host.querySelector("canvas").getContext("2d");
      ctx.drawImage(document.querySelector("img"), 0, 0);
      try { ctx.getImageData(0, 0, 1, 1); } catch (error) { readback = error.name; }
      try { await view.exportPNG(); } catch (error) { exported = error.name; }
      view.dispose();
      return { failure, recovered, readback, exported };
    });
    assert.deepEqual(result, { failure: "PNG encoding failed", recovered: "image/png",
      readback: "SecurityError", exported: "SecurityError" });
  } finally {
    await probe.close();
  }
}

// The same physical boundary passes through the centre of a real canvas
// pixel in either convention. Test the pixel, pointer, readout and label.
async function verifyHalfTies(page) {
  await page.evaluate(async () => {
    const { createViewer } = await import("/viewer/index.mjs");
    const { createScalarImage } = await import("/geometry/index.mjs");
    const host = document.createElement("section");
    host.id = "boundary-test";
    host.style.width = "512px";
    document.body.prepend(host);
    const viewer = createViewer(host, { display: { layout: "axial", cursor: false, window: [0, 255] } });
    const grid = { dimensions: [128, 128, 1], affineMM: [[1,0,0,0], [0,1,0,0], [0,0,1,0]] };
    const labels = createScalarImage({ ...grid, read: i => Number(i === 129) });
    window.boundaryTest = { viewer, host, labels };
    await viewer.load(createScalarImage({ ...grid, read: i => i }));
  });
  const canvas = page.locator("#boundary-test canvas");
  try {
    for (const convention of ["neurological", "radiological"]) {
      await page.evaluate(convention => {
        const { viewer } = window.boundaryTest;
        viewer.setOverlay(null);
        viewer.setPosition({ space: "storedVoxel", xyz: [0, 0, 0] });
        viewer.setDisplay({ convention });
      }, convention);
      // 448 / 128 = 3.5 pixels per voxel. At (0.5, 0.5, 0) mm the
      // nearest stored cell is (1, 1, 0), index 1 + 128 = 129.
      const x = convention === "neurological" ? 35 : 476;
      const pixel = () => canvas.evaluate((c, x) =>
        [...c.getContext("2d").getImageData(x, 476, 1, 1).data], x);
      assert.deepEqual(await pixel(), [129, 129, 129, 255]);
      await canvas.click({ position: { x, y: 476 } });
      const selection = await page.evaluate(() => window.boundaryTest.viewer.selection);
      assert.deepEqual(selection.storedVoxel, [1, 1, 0]);
      assert.equal(selection.value, 129);
      await page.evaluate(() => {
        const { viewer, labels } = window.boundaryTest;
        viewer.setOverlay({ image: labels, registration: "same-world", source: { id: "labels", revision: "1" },
          frame: 0, opacity: 1, style: { kind: "labels", color: [14, 219, 66] } });
      });
      assert.deepEqual(await pixel(), [14, 219, 66, 255]);
      assert.match(await canvas.getAttribute("aria-description"), /Value 129\. Overlay frame 0\. Value 1\./);
    }
  } finally {
    await page.evaluate(() => {
      window.boundaryTest.viewer.dispose();
      window.boundaryTest.host.remove();
      delete window.boundaryTest;
    });
  }
}

async function verifyMouse(page, tiles, picks) {
  await page.evaluate(() => {
    const { picks, draw } = window.sliceTest;
    picks.length = 0;
    draw({ cursor: true });
  });
  const axial = tiles.first();
  await axial.scrollIntoViewIfNeeded();
  const box = await axial.boundingBox();
  const next = await tiles.nth(1).boundingBox();
  const move = (x, y) => page.mouse.move(box.x + box.width * x, box.y + box.height * y);
  const frame = () => page.evaluate(() => new Promise(requestAnimationFrame));

  await move(0.1, 0.1);
  await page.mouse.down();
  assert.deepEqual(await picks(), [[4, 6, 1]]); // Already selected before release.
  await page.mouse.up();
  assert.deepEqual(await picks(), [[4, 6, 1]]); // No second pick from click.

  await move(0.5, 0.5);
  await page.mouse.down();
  await move(0.9, 0.9);
  await frame();
  const drag = [[4, 6, 1], [2, 3, 1], [0, 0, 1]];
  assert.deepEqual(await picks(), drag);
  // Crossing the coronal panel must never switch planes mid-drag.
  await page.mouse.move(next.x + next.width / 2, next.y + next.height / 2);
  await frame();
  assert.deepEqual(await picks(), drag);
  await move(0.9, 0.1);
  await page.mouse.up();
  await frame();
  assert.deepEqual(await picks(), [...drag, [4, 0, 1]]);

  // Interrupt each move as it bubbles past the grid, before the next paint.
  for (const action of ["cancel", "dispose"]) {
    await move(0.5, 0.5);
    await page.mouse.down();
    const before = await picks();
    await page.evaluate(action => {
      const { host, view } = window.sliceTest;
      host.addEventListener("pointermove", event => {
        if (action === "dispose") view.dispose();
        else event.target.dispatchEvent(new PointerEvent("pointercancel", {
          bubbles: true, pointerType: "mouse", isPrimary: true, pointerId: event.pointerId
        }));
      }, { once: true });
    }, action);
    await move(0.1, 0.9);
    await page.mouse.up();
    await frame();
    assert.deepEqual(await picks(), before, action + " discarded the queued move");
  }
}

// The stored axes are +A, -R, +S. Although the shape is 5×7×4, each
// physical side is 7 mm. All three displayed planes should fill a square.
export async function verifySlices(page) {
  await verifyMgh(page);
  await verifyHalfTies(page);
  await page.evaluate(async () => {
    const { createSliceView, defaultSliceDisplay, normalizeSliceDisplay } = await import("/viewer/slices.mjs");
    const { createNiftiGeometry } = await import("/geometry/index.mjs");
    const matrix = [[0, -1, 0, 6], [1.4, 0, 0, 0], [0, 0, 1.75, 0]];
    function fixture(matrix) {
      const data = Int16Array.from({ length: 280 }, (_, index) =>
        (index % 5) + 10 * (Math.floor(index / 5) % 7) + 100 * (Math.floor(index / 35) % 4) +
        1000 * Math.floor(index / 140));
      return createNiftiGeometry({
        type: "nifti", data,
        header: { time: { space_length: 2 }, nifti: {
          dimensions: [5, 7, 4], xyztUnits: 2, qform: { code: 0, qfac: 1 },
          sform: { code: matrix ? 1 : 0, matrix }
        } }
      });
    }
    const host = document.createElement("section");
    host.id = "slice-test";
    host.style.maxWidth = "600px";
    document.body.prepend(host);
    const picks = [];
    const image = fixture(matrix);
    const view = createSliceView(host, position => picks.push(position));
    const position = { space: "worldMM", xyz: [3, 2.8, 1.75] };
    const draw = (settings = {}) => view.draw(image, position, 1, {
      ...defaultSliceDisplay, cursor: false, window: [1000, 1400], ...settings
    });
    draw();
    window.sliceTest = { host, view, picks, draw, fixture, image, normalizeSliceDisplay };
  });
  const tiles = page.locator("#slice-test canvas");
  const tile = tiles.first();
  const picks = () => page.evaluate(() => window.sliceTest.picks.map(p => p.xyz));
  const draw = settings => page.evaluate(options => window.sliceTest.draw(options), settings);
  async function click(canvas, x, y) {
    const box = await canvas.boundingBox();
    await canvas.click({ position: { x: box.width * x, y: box.height * y } });
  }
  const pixel = (canvas, x, y) => canvas.evaluate((c, [x, y]) =>
    [...c.getContext("2d").getImageData(x, y, 1, 1).data], [x, y]);
  try {
    assert.deepEqual(await tiles.evaluateAll(all => all.map(c => [c.dataset.plane, c.dataset.slice])),
      [["axial", "1"], ["coronal", "2"], ["sagittal", "3"]]);
    assert.match(await tile.getAttribute("aria-label"), /Left L, right R, top A, bottom P/);
    assert.deepEqual(await pixel(tile, 40, 40), [105, 105, 105, 255]); // 1164
    for (let n = 0; n < 3; n++) await click(tiles.nth(n), 0.1, 0.1);
    assert.deepEqual(await picks(), [[4, 6, 1], [2, 6, 3], [4, 3, 3]]);
    await tile.focus();
    await draw({ layout: "axial", convention: "radiological" });
    assert.ok(await tile.evaluate(c => c === document.activeElement));
    assert.match(await tile.getAttribute("aria-label"), /Left R, right L/);
    assert.deepEqual(await pixel(tile, 40, 40), [66, 66, 66, 255]); // 1104
    await click(tile, 0.01, 0.01); // gutter
    await click(tile, 0.1, 0.1);
    await tile.press("ArrowRight");
    await tile.press("ArrowUp");
    assert.deepEqual((await picks()).slice(3), [[4, 0, 1], [2, 4, 1], [3, 3, 1]]);
    await draw({ layout: "coronal", convention: "radiological" });
    await click(tile, 0.1, 0.1);
    assert.deepEqual((await picks()).at(-1), [2, 0, 3]);
    await draw({ layout: "sagittal", convention: "radiological" });
    await click(tile, 0.1, 0.1);
    assert.deepEqual((await picks()).at(-1), [4, 3, 3]); // no left/right axis
    await draw({ layout: "axial", zoom: 2, colorMap: "hot" });
    await click(tile, 0.1, 0.1);
    assert.deepEqual((await picks()).at(-1), [3, 5, 1]);
    assert.equal((await pixel(tile, 40, 40))[0], 255);
    await draw({ layout: "axial", colorMap: "viridis" });
    const color = await pixel(tile, 40, 40);
    assert.notEqual(color[0], color[1]);
    // On this +A, -R, +S grid, the 24 coronal tiles span stored i=0,2,…,46.
    // The right middle voxel is [i, 0, 1], with linear index 141 + i.
    await page.evaluate(async () => {
      const { createScalarImage } = await import("/geometry/index.mjs");
      const { view, normalizeSliceDisplay } = window.sliceTest;
      const stack = createScalarImage({
        dimensions: [47, 3, 3], affineMM: [[0, -1, 0, 2], [1, 0, 0, 0], [0, 0, 1, 0]], read: i => i
      });
      view.draw(stack, { space: "storedVoxel", xyz: [23, 1, 1] }, 0, normalizeSliceDisplay({
        layout: "lightbox", lightbox: { plane: "coronal", first: 0, count: 24, step: 2 },
        cursor: false, window: [0, 255]
      }));
    });
    assert.deepEqual(await tiles.evaluateAll(all => all.map(c => [
      c.dataset.plane, Number(c.dataset.slice), c.getContext("2d").getImageData(192, 128, 1, 1).data[0]
    ])), Array.from({ length: 24 }, (_, n) => ["coronal", 2 * n, 141 + 2 * n]));
    await click(tiles.first(), 0.75, 0.5);
    await click(tiles.last(), 0.75, 0.5);
    assert.deepEqual((await picks()).slice(-2), [[0, 0, 1], [46, 0, 1]]);

    await draw({ layout: "lightbox", lightbox: { plane: "axial", first: 1, count: 24, step: 2 } });
    assert.deepEqual(await tiles.evaluateAll(all => all.map(c => c.dataset.slice)), ["1", "3"]);
    await click(tiles.nth(1), 0.1, 0.1);
    assert.deepEqual((await picks()).at(-1), [4, 6, 3]);
    // Loss on a host-owned canvas in the grid must not invalidate the tiles.
    assert.equal(await tile.evaluate(async canvas => {
      const extra = canvas.parentElement.appendChild(document.createElement("canvas"));
      extra.dispatchEvent(new Event("contextlost"));
      extra.remove();
      return (await window.sliceTest.view.exportPNG(128)).type;
    }), "image/png");
    // A standalone view has no viewer to redraw a restored canvas. It
    // must refuse a blank export until its caller paints the grid again.
    assert.deepEqual(await tile.evaluate(async canvas => {
      const { view, draw } = window.sliceTest;
      const exportable = () => view.exportPNG(128).then(() => true, () => false);
      canvas.dispatchEvent(new Event("contextlost"));
      let failure;
      try { draw(); } catch (error) { failure = error.message; }
      const during = await exportable();
      canvas.getContext("2d").clearRect(0, 0, canvas.width, canvas.height);
      canvas.dispatchEvent(new Event("contextrestored"));
      return { failure, during, restored: await exportable() };
    }), { failure: "Canvas 2D unavailable", during: false, restored: false });
    await draw({ cursor: true });
    const png = await page.evaluate(async () => {
      const blob = await window.sliceTest.view.exportPNG(768);
      const bitmap = await createImageBitmap(blob);
      const canvas = document.createElement("canvas");
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(bitmap, 0, 0);
      bitmap.close();
      return [blob.type, canvas.width, canvas.height, ...ctx.getImageData(128, 128, 1, 1).data];
    });
    assert.deepEqual(png.slice(0, 3), ["image/png", 768, 256]);
    assert.ok(png[4] > png[3], "export includes cursor overlay");
    await verifyIsolation(page, tile);
    await verifyKeyboard(page);
    await verifyExportErrors(page);
    const failures = await page.evaluate(async () => {
      const { view, draw, normalizeSliceDisplay } = window.sliceTest;
      const invalid = [
        { layout: "unknown" }, { zoom: 0 }, { window: [4, 4] },
        { lightbox: { plane: "axial", first: 0, count: 25, step: 1 } },
        { lightbox: { plane: "axial", first: 0, count: 2, step: 0 } }
      ];
      const errors = [];
      for (const options of invalid) {
        try { normalizeSliceDisplay(options); } catch (e) { errors.push(e.name); }
      }
      try { draw({ layout: "lightbox", lightbox: { plane: "axial", first: 4, count: 1, step: 1 } }); }
      catch (e) { errors.push(e.name); }
      try { await view.exportPNG(2049); } catch (e) { errors.push(e.name); }
      return errors;
    });
    assert.deepEqual(failures, Array(7).fill("RangeError"));
    // Anterior rows shift right by half a voxel per row. Both ends of
    // stored column 0 must remain pickable at their projected centres.
    await page.evaluate(() => {
      const { view, fixture, normalizeSliceDisplay } = window.sliceTest;
      const sheared = fixture([[1, 0.5, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0]]);
      view.draw(sheared, { space: "storedVoxel", xyz: [2, 3, 1] }, 0,
        normalizeSliceDisplay({ layout: "axial", window: [0, 255], cursor: false }));
    });
    assert.deepEqual(await pixel(tile, 230, 98), [160, 160, 160, 255]);
    // Two Y positions in the same native row straddle a sheared edge.
    assert.deepEqual(await pixel(tile, 202, 79), [6, 12, 21, 255]);
    assert.deepEqual(await pixel(tile, 202, 116), [160, 160, 160, 255]);
    assert.deepEqual(await pixel(tile, 71, 414), [100, 100, 100, 255]);
    const before = (await picks()).length;
    await click(tile, 0.14, 0.19); // inside the bounding box, outside the sheared plane
    await click(tile, 0.45, 0.19);
    await click(tile, 0.14, 0.81);
    assert.deepEqual((await picks()).slice(before), [[0, 6, 1], [0, 0, 1]]);
    for (const matrix of [null, [[1, -1, 0, 0], [1, 1, 0, 0], [0, 0, 1, 0]]]) {
      await page.evaluate(m => {
        const { view, fixture, normalizeSliceDisplay } = window.sliceTest;
        view.draw(fixture(m), { space: "storedVoxel", xyz: [2, 3, 1] }, 0,
          normalizeSliceDisplay({ layout: "axial", convention: "radiological" }));
      }, matrix);
      assert.match(await tile.getAttribute("aria-label"), /Stored k 1. Left i−, right i\+, top j\+, bottom j−/);
      await tile.press("ArrowRight");
      assert.deepEqual((await picks()).at(-1), [3, 3, 1]);
    }
    await page.evaluate(() => {
      const { view, image, normalizeSliceDisplay } = window.sliceTest;
      view.draw({ ...image, sample: () => null }, { space: "storedVoxel", xyz: [2, 3, 1] }, 0,
        normalizeSliceDisplay({ layout: "axial" }));
    });
    assert.match(await tile.getAttribute("aria-description"), /Value unavailable/);
    await verifyMouse(page, tiles, picks);
    assert.equal(await page.evaluate(() => {
      const { view, host } = window.sliceTest;
      view.dispose();
      return host.childElementCount;
    }), 0);
    console.log("Slices passed three planes, mouse dragging, keyboard focus and readouts, hidden mounts, radiological picks, zoom, maps, lightbox, PNG errors and unknown orientation");
  } finally {
    await page.evaluate(() => {
      window.sliceTest.view.dispose();
      window.sliceTest.host.remove();
      delete window.sliceTest;
    });
  }
}
