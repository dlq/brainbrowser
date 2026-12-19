// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

export const viewerCSS = [
  ".brainbrowser-viewer {display:grid; width:100%; height:100%; align-items:center}",
  ".brainbrowser-volume {min-width:0; min-height:0; height:100%}",
  "[data-layout=quad] .brainbrowser-viewer {grid-template-columns:repeat(2, minmax(0,1fr)); grid-template-rows:repeat(2,minmax(0,1fr))}",
  "[data-layout=quad] :is(.brainbrowser-planes, .brainbrowser-slices) { display:contents!important }"
].join("\n");

// Extract the pinned control markup without evaluating extension code.
// Expand only its two X/Y/Z lists. Fail if a template expression remains.
export function nativeAssets(read, add) {
  const body = path => read("src/ui/" + path + ".ts").split("<body>").at(-1).split("<script")[0];
  const sidebar = body("imageView").replace(/\$\{\['X', 'Y', 'Z'\]\.map\(\(axis\) => \x60([^\x60]+)\x60\).join\(''\)\}/g,
    (_, markup) => ["X","Y","Z"].map(axis => markup.replaceAll("\x24{axis}", axis)
      .replaceAll("\x24{axis.toLowerCase()}", axis.toLowerCase())).join(""));
  const image = body("niftiPreview").replace(/\$\{source\.path\.endsWith\('\.gz'\)\}/, "false");
  assert.ok(!sidebar.includes("\x24{") && !image.includes("\x24{"));
  const head = '<!doctype html><meta charset="utf-8"><link rel="icon" href="/icon.svg">' +
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; frame-src \'self\'; ' +
    'script-src \'self\' \'nonce-mock\'; img-src data: \'self\'; style-src \'self\'">' +
    '<script type="module" src="/bridge.mjs"></script>';
  add("bridge.mjs", readFileSync(new URL("bridge.mjs", import.meta.url)));
  for (const name of ["viewer", "control"]) add("sidebar-" + name, head + '<link rel="stylesheet" href="/sidebar.css"><body><iframe width="640" height="720"></iframe>' +
    sidebar, "text/html");
  add("sidebar.css", read("media/imageView.css") + "\niframe {position:fixed;top:0;right:0} main {width:350px}", "text/css");
  const imports = '<script type="importmap" nonce="mock">{"imports":{"@niivue/niivue":"/prototype/vendor/niivue.js"}}</script>';
  for (const page of ["viewer", "control"]) {
    add(page, head.replace('<script type="module"', imports + '<script type="module"') +
      '<link rel="stylesheet" href="/nifti.css"><body>' + image, "text/html");
  }
  add("nifti.css", read("media/nifti.css") + "\n" + viewerCSS, "text/css");
}

// Exercise actual control elements. The two clients must report a physical
// landmark and its eight samples, independent of their default window.
async function exercise(page, native, gpu) {
  const get = id => page.locator("#" + id);
  const panel = page.frameLocator("iframe");
  const wait = (predicate, arg) => page.waitForFunction(predicate, arg, { timeout: 7000 });
  const display = async (field, value) => wait(([field, value]) => window.state.display[field] === value, [field, value]);
  async function layout(value) {
    await get("layout").selectOption(value);
    await display("layout", value);
  }
  async function shot() {
    await page.evaluate(() => { window.capture = null; });
    await panel.locator("#save-screenshot").click();
    await wait(() => window.capture?.byteLength > 0);
    return page.evaluate(async () => {
      const image = await createImageBitmap(new Blob([window.capture], { type: "image/png" }));
      const canvas = document.createElement("canvas");
      canvas.width = image.width;
      canvas.height = image.height;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(image, 0, 0);
      image.close();
      const visible = (start, height) => ctx.getImageData(0, start, canvas.width, height).data
        .some((v, i) => i % 4 === 0 && v > 96);
      return { size: [canvas.width, canvas.height], image: visible(0, canvas.height - 56),
        caption: visible(canvas.height - 56, 56) };
    });
  }
  async function inspect() {
    await page.evaluate(() => {
      window.inspection = null;
      document.querySelector("iframe").contentWindow.postMessage("inspect", location.origin);
    });
    await wait(() => window.inspection);
    return page.evaluate(() => window.inspection);
  }
  const position = async (space, coords) => {
    await get("position-space").selectOption(space);
    for (const [index, axis] of ["x", "y", "z"].entries()) await get("position-" + axis).fill(String(coords[index]));
    await get("go-to-position").click();
  };
  const marker = async (xyz, value) => {
    await wait(([xyz,value]) => window.state.coordinates.voxel.join() === xyz &&
      window.state.voxelValue === value, [xyz.join(), String(value)]);
    await get("voxel-value").getByText("Voxel value " + value, { exact: true }).waitFor({ state: "attached" });
  };
  const initial = gpu ? "quad" : "multiplanar";
  await display("layout", initial);
  await get("position-details").locator("summary").click();
  await marker([16,20,12], 111);
  await position("voxel", [9,17,8]);
  await marker([9,17,8], 100);
  await wait(() => window.trace?.voxel.join() === "9,17,8" && window.trace.values.length === 8);
  const { coordinates, trace } = await page.evaluate(() => ({ coordinates: window.state.coordinates, trace: window.trace }));
  assert.deepEqual(coordinates.physical, [-76,-7.5,-12]);
  assert.deepEqual(trace.values, [100,104,108,112,116,120,124,128]);
  assert.deepEqual(trace.x, [0,2,4,6,8,10,12,14]);
  // The sidebar applies each asynchronous reply to its slider. Wait for
  // the rendered frame so an earlier reply cannot undo the next keypress.
  for (let frame = 2; frame <= 4; frame++) {
    await get("frame").press("ArrowRight");
    await wait(n => document.getElementById("frame-value").textContent === n + " / 8", frame);
    await marker([9,17,8], trace.values[frame - 1]);
  }
  await get("crosshair").uncheck();
  await display("crosshair", false);
  await get("minimum").fill("0");
  await get("maximum").fill("255");
  await get("window").click();
  await display("maximum", 255);
  if (gpu) {
    const view = await inspect();
    if (native) {
      assert.equal(view.volume.mode, "alongside");
      assert.equal(view.volume.settings.cutawaySpace, "rasVoxel");
      const boxes = await panel.locator(".brainbrowser-viewer canvas").evaluateAll(canvases =>
        canvases.map(canvas => {
          const { x, y, width, height } = canvas.getBoundingClientRect();
          return [x, y, x + width, y + height];
        }));
      assert.equal(boxes.length, 4);
      for (const [i, [x,y,r,b]] of boxes.entries()) {
        assert.ok(r > x && b > y && r <= 640 && b <= 720);
        for (const [l,t,u,v] of boxes.slice(0,i)) assert.ok(x >= u || y >= v || r <= l || b <= t);
      }
    } else assert.deepEqual(view.renderedPanels, [0,1,2,4]);
    const quad = await shot();
    assert.ok(quad.image && quad.caption && Math.max(...quad.size) <= 2048);
    await layout("volume");
    await get("volume-mode").selectOption("full");
    await display("volumeMode", "full");
    const full = await inspect();
    if (native) assert.equal(full.volume.settings.cutaway, null);
    else assert.equal(full.clipPlanes.length, 0);
    await get("volume-mode").selectOption("cutaway");
    await display("volumeMode", "cutaway");
    const names = [["left","right"],["posterior","anterior"],["inferior","superior"]];
    for (let mask = 0; mask < 8; mask++) {
      const corner = names.map((sides, i) => sides[mask >> i & 1]);
      const signs = corner.map((_, i) => (mask >> i & 1) * 2 - 1);
      for (const [i, axis] of ["x","y","z"].entries()) {
        await get("cutaway-" + axis).selectOption(corner[i]);
        await wait(([i, name]) => window.state.display.cutawayCorner[i] === name, [i,corner[i]]);
      }
      const result = await inspect();
      const yaw = signs[0] * (signs[1] > 0 ? 135 : 45);
      if (native) {
        const { cutaway, camera } = result.volume.settings;
        assert.deepEqual(cutaway, signs);
        assert.equal((camera.yaw + 360) % 360, (yaw + 360) % 360);
        assert.equal(camera.pitch, 35 * signs[2]);
      } else {
        assert.equal((result.camera[0] + yaw + 360) % 360, 0);
        assert.equal(result.camera[1], 35 * signs[2]);
        for (const [i, coordinate] of [9,17,8].entries()) {
          const distance = signs[i] * (0.5 - (coordinate + 0.5) / [32,40,24][i]);
          assert.ok(Math.abs(result.clipPlanes[i][0] - distance) < 1e-6);
        }
      }
    }
  }
  for (const plane of ["multiplanar", "sagittal", "coronal", "axial"]) {
    await layout(plane);
    if (native) assert.equal(await panel.locator(".brainbrowser-planes canvas").count(), plane === "multiplanar" ? 3 : 1);
  }
  await get("orientation").selectOption("radiological");
  await display("orientation", "radiological");
  if (native) assert.deepEqual(await panel.locator('canvas[data-plane="axial"]').evaluate(c =>
    [...c.getContext("2d").getImageData(313,284,1,1).data]), [112,112,112,255]);
  await get("colormap").selectOption("hot");
  await display("colormap", "hot");
  await layout("lightbox");
  await get("lightbox-plane").selectOption("coronal");
  await wait(() => window.state.lightbox?.lastIndex === 39);
  for (const [id, value] of [["first","2"],["last","26"],["step","1"]]) await get("lightbox-" + id).fill(value);
  await get("apply-lightbox").click();
  await wait(() => !!window.state.lightbox.error);
  await get("lightbox-last").fill("25");
  await get("apply-lightbox").click();
  await wait(() => window.state.lightbox.count === 24 && !window.state.lightbox.error);
  if (native) assert.deepEqual(await panel.locator(".brainbrowser-slices canvas").evaluateAll(cs =>
    cs.map(c => Number(c.dataset.slice))), Array.from({ length: 24 }, (_,i) => i + 2));
  else assert.equal((await inspect()).renderedPanels.length, 24);
  const mosaic = await shot();
  assert.ok(mosaic.image && mosaic.caption && Math.max(...mosaic.size) <= 2048);
  await layout("axial");
  await page.locator('[data-axis=x][data-step="1"]').click();
  await marker([10,17,8], 111);
  await position("physical", [-76,-7.5,-12]);
  await marker([9,17,8], 112);
  await get("playback-rate").selectOption("10");
  await get("play").click();
  await wait(() => window.state.display.frame === 8 && !window.state.playing);
  await marker([9,17,8], 128);
  await get("reset").click();
  await wait(layout => window.state.display.frame === 1 && window.state.display.layout === layout &&
    window.state.display.orientation === "neurological" && window.state.display.crosshair &&
    window.state.display.colormap === "gray", initial);
  await marker([16,20,12], 111);
  return { gpu, lightbox: mosaic.size, frames: trace.values.length, corners: gpu ? 8 : 0 };
}

export async function verifyNative(page, base, engine, control, errors) {
  await page.setViewportSize({ width: 1280, height: 840 });
  for (const name of control ? ["viewer", "control"] : ["viewer"]) {
    await page.goto(base + "sidebar-" + name);
    try {
      await page.waitForFunction(() => window.state?.loadedFrames === 8);
      assert.equal(await page.locator("iframe").getAttribute("src"), "/" + name);
      const gpu = await page.evaluate(() => window.state.display.layout === "quad");
      if (control || process.env.BB_REQUIRE_WEBGL2 === "1") assert.ok(gpu);
      const result = await exercise(page, name === "viewer", gpu);
      console.log(engine, name, "native controls", JSON.stringify(result));
    } catch (error) {
      console.log(name, errors, await page.evaluate(() => [window.state?.status, window.state?.display]));
      throw error;
    }
  }
}
