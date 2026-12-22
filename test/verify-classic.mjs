// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import manifest from "../package.json" with { type: "json" };
import { serveClassic } from "../scripts/serve-classic.mjs";

async function classicGuide(browser, url) {
  const guide = readFileSync(new URL("../docs/guides/classic.md", import.meta.url), "utf8");
  const blocks = Array.from(guide.matchAll(/```(?:html|js)\n([\s\S]*?)\n```/g), match => match[1]);
  assert.equal(blocks.length, 3);
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  try {
    for (const [kind, id, body] of [["volume", "slices", blocks[0]], ["surface", "mesh", blocks[1]]]) {
      const file = "brainbrowser." + kind + "-viewer.min.js";
      await page.route(url + "assets/brainbrowser/" + file, route => route.fulfill({
        path: join(import.meta.dirname, "../build/brainbrowser-" + manifest.version, file)
      }));
      await page.route(url + kind, route => route.fulfill({ contentType: "text/html", body }));
      await page.goto(url + kind);
      assert.deepEqual(errors, []);
      assert.equal(await page.evaluate(() => viewer.dom_element.id), id);
      if (kind === "surface") {
        await page.evaluate(() => {
          viewer.model_data.add("left", { vertices: new Float32Array(43 * 3) });
          viewer.annotations.setMarkerOnColor(0x123456);
        });
        await page.addScriptTag({ content: blocks[2] });
        assert.deepEqual(await page.evaluate(() => [
          note.model_name, note.vertex, note.data.text, note.marker.material.color.getHex()
        ]), ["left", 42, "Check boundary", 0x123456]);
      }
      await page.evaluate(() => { viewer.dispose(); viewer.dispose(); });
      if (!await page.evaluate(() => BrainBrowser.WEBGL_ENABLED)) break;
    }
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
}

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

async function bigBrainOverlays(page) {
  const file = (id, name, text) => page.locator(id).setInputFiles({
    name, mimeType: "text/plain", buffer: Buffer.from(text)
  });
  const left = async () => {
    await file("#objfile", "left.asc",
      "#!ascii\n4 2\n-40 -40 0 0\n0 -40 0 0\n0 0 0 0\n-40 0 0 0\n0 1 2 0\n0 2 3 0\n");
    await page.waitForFunction(() => viewer.model_data.get("left.asc") !== null);
  };
  const right = async () => {
    await file("#objfile", "right.obj", "P 0.3 0.3 0.4 10 1 4 0 0 0 40 0 0 40 40 0 0 40 0 " +
      "0 0 1 0 0 1 0 0 1 0 0 1 2 0 1 0 0 1 3 6 0 1 2 0 2 3");
    await page.locator("#obj_file_format").selectOption("mniobj");
    await page.locator("#obj_file_submit").click();
    await page.waitForFunction(() => viewer.model_data.get("right.obj") !== null);
  };
  const layers = () => page.evaluate(() => ["left.asc", "right.obj"].map(name =>
    viewer.model_data.get(name).intensity_data.map(layer => layer.name)));
  const view = () => page.evaluate(() => [viewer.getCameraPosition().toArray(), viewer.zoom,
    viewer.model.userData.model_center_offset.toArray(), viewer.model.children.map(shape => shape.position.toArray())]);
  const data = name => file("#datafile", name, "1\n2\n3\n4\n");
  await page.locator("#clearshapes").click();
  await left();
  await page.evaluate(() => { window.base = [viewer.model.children[0].geometry.attributes.color.array.slice()]; });
  for (const name of ["one.txt", "two.txt"]) {
    await data(name);
    await page.locator("#data_submit_load").press("Enter");
    await page.waitForFunction(name => viewer.model_data.get().intensity_data.some(d => d.name === name), name);
  }
  assert.equal(await page.locator(".data-range-class").count(), 1);
  assert.equal(await page.locator(".range-controls").count(), 2);
  await page.locator('#data-range a[href="#data-file1"]').click();
  const min = page.locator("#data-file1 [name=range_min]");
  await min.fill("2");
  await min.press("Tab");
  assert.deepEqual(await page.evaluate(() => viewer.model_data.get().intensity_data.map(d => d.range_min)),
    [1, 2], "editing a blended layer leaves the first range unchanged");
  await right();
  await page.evaluate(() => {
    window.meshes = viewer.model.children.slice();
    base.push(meshes[1].geometry.attributes.color.array.slice());
    viewer.changeCenterRotation({ x: 7, y: 3, z: 1 });
    viewer.zoom = 1.5;
  });
  await data("right.txt"); // Explicit model submission enables automatic overlay loading.
  await page.waitForFunction(() => meshes.every((shape, i) =>
    shape.geometry.attributes.color.array.some((value, j) => value !== base[i][j])));
  assert.deepEqual(await layers(), [["one.txt", "two.txt"], ["right.txt"]]);
  const before = await view();
  await page.locator("#tabid-1").click();
  await page.locator("#obj_file_submit").click();
  assert.equal(await page.locator("#shape-tab-titles li.current").textContent(), "right.obj");
  let warning;
  page.once("dialog", async dialog => { warning = dialog.message(); await dialog.accept(); });
  await file("#objfile", "left.asc", "#!ascii\n3 1\n1 2 3 0\n1 3 4 0\n4 5 6 0\n0 1 2 0\n");
  assert.match(warning, /left\.asc.*Unload All/);
  assert.equal(await page.locator("#shape-tab-titles li").count(), 2);
  assert.deepEqual(await layers(), [["one.txt", "two.txt"], ["right.txt"]]);
  await page.locator("#data_submit_clear").press("Space");
  assert.deepEqual(await layers(), [[], []]);
  assert.deepEqual(await view(), before, "overlay removal preserves the camera and rotation center");
  assert.ok(await page.evaluate(() => meshes.every((shape, i) => viewer.model.children[i] === shape &&
    shape.geometry.attributes.color.array.every((value, j) => value === base[i][j]))));
  assert.equal(await page.locator("#datafile").inputValue(), "");
  assert.equal(await page.locator(".data-range-class, #spectrum-canvas, #blend-box").count(), 0);
  await data("right.txt");
  await page.waitForFunction(() => !!viewer.model_data.getDefaultIntensityData("right.obj"));
  await page.locator("#tabid-1").click();
  await data("again.txt");
  await page.waitForFunction(() => !!viewer.model_data.getDefaultIntensityData("left.asc"));
  assert.deepEqual(await layers(), [["again.txt"], ["right.txt"]]);
  assert.equal(await page.locator("#data-range a").textContent(), "again.txt");
  await page.locator("#tabid-2").click();
  assert.equal(await page.locator("#data-range a").textContent(), "right.txt");
  await page.locator("#clearshapes").click();
  assert.equal(await page.locator("#objfile").inputValue(), "");
  assert.equal(await page.locator(".select-cell, .per_vertex_class").count(), 0);
  assert.deepEqual(await page.evaluate(() => [viewer.model_data.count(), viewer.model.children.length]), [0, 0]);
  await right();
  await page.evaluate(() => $("#opacity-slider-0").slider("value", 47));
  await page.locator("#searchshapes").fill("1");
  await page.locator("#gosearch").click();
  const pick = () => page.evaluate(() => {
    const marker = viewer.model.getObjectByName("marker");
    return [$("#pick-index").text(), marker.position.clone().add(viewer.model.userData.model_center_offset).toArray()];
  });
  assert.deepEqual(await pick(), ["1", [40, 0, 0]]);
  await left();
  assert.deepEqual(await pick(), ["1", [40, 0, 0]], "a new rotation center keeps the picked vertex marked");
  await page.locator("#clearsearch").click();
  assert.equal(await page.evaluate(() => viewer.model.children[0].material.opacity), 0.47);
  assert.equal(await page.locator(".shape-name").count(), 2, "full reload resets shape indices");
  await bigBrainVisibility(page);
}

async function bigBrainVisibility(page) {
  const tab = number => page.locator("#tabid-" + number).click();
  const toggle = async number => {
    await tab(number);
    await page.locator('label[for="hidetab-' + number + '"]').click();
  };
  const opacity = () => page.evaluate(() => viewer.model.children
    .filter(shape => shape.userData.original_data).map(shape => shape.material.opacity));
  const scale = page.locator("#grid_partitions");
  const axes = page.locator('label[for="toggle-axes"]');
  assert.deepEqual(await page.evaluate(() => viewer.model.children.map(shape => shape.position.toArray())),
    [[0, 0, 0], [0, 0, 0]], "both patches stay aligned around their common center");
  await axes.click();
  assert.equal(await scale.inputValue(), "5"); // Both patches span 80 x 80 x 0.
  await page.evaluate(() => { window.originalAxes = window.axesbox; });
  const custom = page.locator('label[for="toggleopacitycustom"]');
  for (const [index, value] of [[0, 47], [1, 69]]) {
    await tab(index + 1);
    await page.evaluate(([i, v]) => $("#opacity-slider-" + i).slider("value", v + 1), [index, value]);
    await page.locator("#opacity-slider-" + index + " .ui-slider-handle").press("ArrowLeft");
  }
  assert.deepEqual(await opacity(), [0.47, 0.69]);
  await toggle(1);
  assert.deepEqual(await opacity(), [0, 0.69]);
  assert.equal(await scale.inputValue(), "3"); // The remaining patch spans 40 x 40 x 0.
  await toggle(2);
  assert.deepEqual(await opacity(), [0, 0]);
  await toggle(1);
  assert.deepEqual(await opacity(), [0.47, 0], "one tab restores only its own opacity");
  await toggle(2);
  assert.deepEqual(await opacity(), [0.47, 0.69]);
  assert.equal(await scale.inputValue(), "5");

  const label = await page.locator("#shapes-2 .shape-name").textContent();
  await page.locator("#searchshapes").fill(label);
  await page.locator("#gosearch").click();
  assert.deepEqual(await opacity(), [0, 1]);
  await custom.click();
  await page.locator("#clearsearch").click();
  assert.deepEqual(await opacity(), [1, 1]);
  await custom.click();
  assert.deepEqual(await opacity(), [0.47, 0.69], "global opacity cannot revive a cleared search");
  await page.locator("#searchshapes").fill("1");
  await page.locator("#gosearch").click();
  assert.equal(await page.locator("#pick-name").textContent(), label);
  assert.equal(await page.locator("#pick-y").textContent(), "-40.00", "vertex IDs belong to the selected tab");
  await page.locator("#clearsearch").click();
  await toggle(1);
  await custom.click();
  await toggle(1);
  await custom.click();
  assert.deepEqual(await opacity(), [0.47, 0.69], "a tab shown during global opacity stays visible");
  await page.locator("#individualtoggleopacity-0").press("Enter");
  await toggle(1);
  await toggle(1);
  assert.deepEqual(await opacity(), [0, 0.69], "a shape already hidden stays hidden when its tab returns");
  assert.equal(await page.evaluate(() => window.axesbox === originalAxes), true);
  await page.locator("#clearshapes").click();
  assert.equal(await page.evaluate(() => originalAxes.disposed), true);
  assert.equal(await page.locator("#grid, #axes, .shape-name").count(), 0);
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

  // Exercise the shared range handler with real jQuery UI, independent of WebGL.
  const ranges = await page.evaluate(() => {
    const layer = { min: -10, max: 10, range_min: -5, range_max: 5 };
    const calls = [];
    const mock = { setIntensityRange(data, min, max) {
      calls.push([data === layer, min, max, data.range_min, data.range_max]);
    }};
    const slider = $("<div></div>");
    const minInput = $("<input>").val(-5);
    const maxInput = $("<input>").val(5);
    const change = SurfaceDemoUI.rangeSlider(mock, slider, layer, minInput, maxInput,
      (min, max) => { layer.range_min = min; layer.range_max = max; });
    slider.slider("option", "slide")(null, { values: [-3, 4] });
    const fields = [minInput.val(), maxInput.val()];
    minInput.val("-2.5"); maxInput.val("3.5");
    change();
    return { fields, slider: slider.slider("values"), calls };
  });
  assert.deepEqual(ranges, {
    fields: ["-3", "4"], slider: [-2.5, 3.5],
    calls: [[true, -3, 4, -3, 4], [true, -2.5, 3.5, -3, 4]]
  });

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
    shapes: [{ name: "empty group", indices: [] }, { name, indices: [0, 1, 2], color: [0.4, 0.5, 0.6, 1] }] };
  const file = "Demo <b>file.json";
  await page.locator("#objfile").setInputFiles({
    name: file, mimeType: "application/json", buffer: Buffer.from(JSON.stringify(mesh))
  });
  assert.equal(await page.locator(".shape-name").textContent(), name);
  assert.equal(await page.locator("#tabid-1").textContent(), file);
  await page.evaluate(() => $("#opacity-slider-0").slider("value", 47));
  const toggle = page.locator("#individualtoggleopacity-0");
  await toggle.press("Enter");
  assert.equal(await toggle.textContent(), "Off");
  await toggle.press("Enter");
  assert.equal(await page.evaluate(() => viewer.model.children[0].material.opacity), 0.47);
  await bigBrainOverlays(page);
}

export async function verifyClassic(browser) {
  const { server, url } = await serveClassic();
  const errors = [];
  try {
    await classicGuide(browser, url);
    for (const demo of ["volume", "surface", "bigbrain"]) {
      const page = await browser.newPage();
      try {
        page.on("pageerror", error => errors.push(demo + ": " + error.message));
        // Classic event dispatch catches exceptions and reports them to the console.
        page.on("console", message => {
          if (message.type() === "error" && message.text().includes("Error in event handler for")) {
            errors.push(demo + ": " + message.text());
          }
        });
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
