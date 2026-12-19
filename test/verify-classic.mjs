// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import manifest from "../package.json" with { type: "json" };
import { serveClassic } from "../scripts/serve-classic.mjs";

async function volume(page) {
  await page.waitForFunction(() => document.querySelectorAll("canvas.slice-display").length === 9);
  // The demo starts sliding the wrapper into place after creating the
  // canvases. Wait for the label's final position before clicking it.
  await page.waitForFunction(() => $("#brainbrowser-wrapper").is(":visible:not(:animated)"));
  assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll("input, select")]
    .filter(field => !field.labels.length && !field.getAttribute("aria-label")).map(field => field.id)), []);
  assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll("[id]")]
    .filter(node => document.getElementById(node.id) !== node).map(node => node.id)), []);
  const sync = page.getByRole("checkbox", { name: "Synchronize", exact: true });
  const label = page.locator('label[for="sync-volumes"]');
  // Check both directions with each input method.
  for (const [method, enabled] of [["label", true], ["keyboard", false], ["keyboard", true], ["label", false]]) {
    if (method === "label") await label.click();
    else await sync.press("Space");
    const state = await sync.evaluate(box => ({ checked: box.checked, synced: viewer.synced }));
    assert.deepEqual(state, { checked: enabled, synced: enabled }, method + " sync " + enabled);
  }
  await page.locator("#screenshot").click();
  const dialog = page.getByRole("dialog", { name: "Slices" });
  const dimensions = await dialog.locator(".ui-dialog-content img").evaluate(img =>
    [img.naturalWidth, img.naturalHeight]);
  assert.deepEqual(dimensions, [768, 768]);
  await dialog.locator(".ui-dialog-titlebar-close").click();
  assert.equal(await page.locator(".ui-dialog-content").count(), 0);

  const load = async () => {
    await page.selectOption("#volume-type", "functional_minc");
    await page.locator("#time-val-0").waitFor();
  };
  await load();
  const time = page.locator("#time-slider-0 .ui-slider-handle");
  await time.press("ArrowRight");
  assert.equal(await page.locator("#time-val-0").inputValue(), "1");
  await time.press("ArrowLeft");
  assert.equal(await page.locator("#time-val-0").inputValue(), "0");
  const slice = page.locator("canvas.slice-display").first();
  const horizontal = () => page.evaluate(() => {
    const panel = viewer.active_panel;
    return panel.volume.position[panel.slice.width_space.name];
  });
  await slice.focus();
  const x = await horizontal();
  await slice.press("ArrowRight");
  assert.equal(await horizontal(), x + 1);
  await slice.press("Space");
  assert.equal(await page.evaluate(() => viewer.volumes[0].current_time), 1);
  await slice.press("Shift+Space");
  assert.equal(await page.evaluate(() => viewer.volumes[0].current_time), 0);

  const zoom = await page.evaluate(() => {
    window.panel = viewer.active_panel;
    panel.zoom *= 2;
    return panel.default_zoom;
  });
  await page.locator("#time-val-0").press("r");
  assert.equal(await page.evaluate(() => panel.zoom), 2 * zoom);
  await slice.press("r");
  assert.equal(await page.evaluate(() => panel.zoom), zoom);

  for (const action of ["clearVolumes", "dispose"]) {
    await page.locator('label[for="play-0"]').click();
    await page.waitForFunction(() => viewer.volumes[0].current_time > 0);
    const frame = await page.evaluate(action => {
      window.removed = viewer.volumes[0];
      viewer[action]();
      return removed.current_time;
    }, action);
    await page.clock.fastForward(500); // More than two playback intervals.
    assert.equal(await page.evaluate(() => removed.current_time), frame);
    assert.equal(await page.locator("#play-0").count(), 0);
    if (action === "clearVolumes") {
      await page.selectOption("#volume-type", "file");
      await load();
    }
  }
}

async function editAnnotations(page) {
  await page.evaluate(() => viewer.clearScreen());
  await page.locator("#obj_file_format").selectOption("json");
  const canvas = page.locator("#brainbrowser canvas").first();
  const picked = () => page.evaluate(() => [
    $("#pick-value").val(), $("#pick-color")[0].style.backgroundColor, $("#pick-label").text()
  ]);
  // Both meshes put vertex 0 at the center of the canvas. A ray should hit
  // the second mesh first, even though the default model is the rear one.
  for (const [name, z] of [["rear.json", -40], ["front.json", 0]]) {
    const mesh = { type: "polygon", vertices: [0, 0, z, -32, -32, z, 32, -32, z, 32, 32, z, -32, 32, z],
      shapes: [{ indices: [0, 1, 2, 0, 2, 3, 0, 3, 4, 0, 4, 1], color: [0.5, 0.5, 0.5, 1] }] };
    await page.locator("#objfile").setInputFiles({
      name, mimeType: "application/json", buffer: Buffer.from(JSON.stringify(mesh))
    });
    await page.locator("#obj_file_submit").click();
    await page.waitForFunction(name => viewer.model_data.get(name) !== null, name);
    if (name === "rear.json") {
      await page.locator("#datafile").setInputFiles({
        name: "rear.txt", mimeType: "text/plain", buffer: Buffer.from("27\n0\n1\n2\n30\n")
      });
      await page.locator("#data-submit").click();
      await page.waitForFunction(() => viewer.model_data.getDefaultIntensityData("rear.json"));
      await canvas.click({ modifiers: ["Shift"] });
      const [value, color, label] = await picked();
      assert.equal(value, "27");
      assert.match(color, /^rgb/);
      assert.match(label, /^Left Gyrus Rectus/);
      const input = page.locator("#pick-value");
      await input.fill("1.23456e-7");
      await page.evaluate(() => new Promise(complete => viewer.updateColors({ model_name: "rear.json", complete })));
      assert.equal(await input.inputValue(), "1.23456e-7", "a pending recolour preserves an edit in progress");
      await input.press("Tab");
      await page.waitForFunction(() => $("#pick-label").text() === "None");
      await canvas.click({ modifiers: ["Shift"] });
      assert.equal(Number(await input.inputValue()), Math.fround(1.23456e-7),
        "the selected scalar retains its exponent");
      await input.fill("27");
      await input.press("Tab");
      await page.waitForFunction(() => $("#pick-label").text().startsWith("Left Gyrus Rectus"));
    }
  }
  await page.evaluate(() => viewer.resetView());
  await page.waitForFunction(() => !viewer.updated);
  assert.deepEqual(await page.evaluate(() => {
    const original = viewer.canvasDataURL();
    viewer.zoom = 2;
    const close = viewer.canvasDataURL();
    viewer.zoom = 1;
    return [original !== close, viewer.canvasDataURL() === original];
  }), [true, true], "a temporary zoom changes the mesh export and restores the original pixels");
  const text = page.locator("#annotation-text");
  await canvas.click({ modifiers: ["Shift"] });
  assert.equal(await page.locator("#pick-index").textContent(), "0");
  assert.deepEqual(await picked(), ["", "transparent", ""],
    "a mesh without scalars must not display the previous mesh's value, colour or region");
  assert.equal(await page.locator("#pick-value").isDisabled(), true);
  await page.locator("#paint-value").fill("2");
  await canvas.click({ modifiers: ["Control"] });
  assert.equal(await page.evaluate(() => viewer.model_data.getDefaultIntensityData("rear.json").values[0]), 27,
    "painting the front mesh leaves the rear mesh unchanged");
  for (const value of ["Initial note", "Edited note"]) {
    await text.fill(value);
    await page.locator("#annotation-save").click();
    assert.deepEqual(await page.evaluate(() => ["rear.json", "front.json"].map(model_name =>
      viewer.annotations.get(0, { model_name, activate: false })?.data.text ?? null)), [null, value]);
    assert.equal(await page.locator("#annotation-media").textContent(), value);
  }
  assert.deepEqual(await page.evaluate(() => {
    viewer.canvasDataURL();
    const pick = viewer.pick(viewer.dom_element.offsetWidth / 2, viewer.dom_element.offsetHeight / 2);
    const note = pick.object.userData.annotation_info;
    pick.point.x += 10;
    return [note.model_name, note.position.x];
  }), ["front.json", 0], "picking the marker returns a copy of the source point");
  await text.fill("Unsaved");
  await canvas.click({ modifiers: ["Shift"] });
  assert.equal(await text.inputValue(), "Edited note");

  // Both GIFTI files use 27. Neither is the demo's anatomical atlas.
  await page.evaluate(async () => {
    for (const [model_name, red] of [["front.json", 1], ["rear.json", 0]]) {
      const xml = `<GIFTI Version="1.0" NumberOfDataArrays="1"><LabelTable>
        <Label Key="0" Red="0" Green="0" Blue="0" Alpha="0">Background</Label>
        <Label Key="27" Red="${red}" Green="${1 - red}" Blue="0" Alpha="1">Local</Label></LabelTable>
        <DataArray Intent="NIFTI_INTENT_LABEL" DataType="NIFTI_TYPE_INT32" Dimensionality="1"
        Dim0="5" Encoding="ASCII"><Data>27 27 27 27 27</Data></DataArray></GIFTI>`;
      const files = [new File([xml], model_name + ".label.gii")];
      await new Promise((resolve, reject) => {
        const stop = viewer.addEventListener("error", e => reject(new Error(e.message)));
        viewer.loadIntensityDataFromFile({ files }, {
          format: "gifti", model_name, complete() { stop(); resolve(); }
        });
      });
    }
  });
  await canvas.click({ modifiers: ["Shift"] });
  assert.deepEqual(await picked(), ["27", "rgb(255, 0, 0)", "None"],
    "the picked mesh keeps its own colour without borrowing the demo's atlas name");
}

async function surface(page, demo) {
  const name = "a & b ' <b>quoted</b>";
  await page.evaluate(name => {
    const tabs = $("<div></div>");
    SurfaceDemoUI.intensityTabs(tabs, [{ name }], '<div id="data-file0"></div>');
    if (tabs.find("a").text() !== name) throw new Error("Incorrect intensity tab label");
    if (document.getElementById("pick-label")) {
      SurfaceDemoUI.showLabel(name);
      SurfaceDemoUI.showAnnotation({ text: name, url: "about:blank" });
      if (!$("#pick-label").text().startsWith(name) || !$("#annotation-media").text().includes(name) ||
          $("#annotation-media a").length) throw new Error("Incorrect label or annotation");
    }
  }, name);

  if (!await page.evaluate(() => BrainBrowser.WEBGL_ENABLED)) return;
  if (demo === "surface") {
    await page.locator("#data-range-multiple .ui-tabs-tab").first().waitFor({ state: "attached" });
    assert.equal(await page.evaluate(() => $("#data-range-multiple").tabs("option", "active")), 0);
    await editAnnotations(page);
    await page.locator('label[for="autorotateX"]').click();
    assert.equal(await page.locator("#autorotateX").isChecked(), true);
    return;
  }
  const mesh = { type: "polygon", vertices: [0, 0, 0, 1, 0, 0, 0, 1, 0],
    shapes: [{ name, indices: [0, 1, 2], color: [0.4, 0.5, 0.6, 1] }] };
  const file = "Demo <b>file.json";
  await page.locator("#objfile").setInputFiles({
    name: file, mimeType: "application/json", buffer: Buffer.from(JSON.stringify(mesh))
  });
  assert.equal(await page.locator(".shape-name").first().textContent(), name);
  assert.equal(await page.locator("#tabid-1").textContent(), file);
  await page.evaluate(() => $("#opacity-slider-0").slider("value", 47));
  const toggle = page.locator("#individualtoggleopacity-0");
  await toggle.press("Enter");
  assert.equal(await toggle.textContent(), "Off");
  await toggle.press("Enter");
  assert.equal(await page.evaluate(() => viewer.model.children[0].material.opacity), 0.47);
}

export async function verifyClassic(browser) {
  const { server, url } = await serveClassic();
  const errors = [];
  try {
    for (const demo of ["volume", "surface", "bigbrain"]) {
      const page = await browser.newPage();
      try {
        page.on("pageerror", error => errors.push(demo + ": " + error.message));
        if (demo === "volume") await page.clock.install();
        await page.goto(url + demo + "-viewer-demo.html");
        assert.deepEqual(await page.evaluate(() => [$.fn.jquery, $.ui.version]),
          [manifest.devDependencies.jquery, manifest.devDependencies["jquery-ui"]]);
        if (demo === "volume") await volume(page);
        else await surface(page, demo);
      } finally {
        await page.close();
      }
    }
    assert.deepEqual(errors, []);
    console.log("Classic demo controls, annotations, playback disposal and literal labels passed");
  } finally {
    server.closeAllConnections();
    server.close();
  }
}
