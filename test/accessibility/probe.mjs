// SPDX-License-Identifier: AGPL-3.0-or-later
// Appended to the existing strict-CSP embedding host, after both mounts.
async function exercise() {
  const { a, b, errors } = window.embedding;
  const { createScalarImage } = await import("./vendor/geometry/index.mjs");
  const canvas = document.querySelector("#a canvas");
  const press = (el, key) => el.dispatchEvent(new KeyboardEvent("keydown", { key, cancelable: true, bubbles: true }));
  const check = (ok, message) => { if (!ok) throw Error(message); };
  const step = async value => {
    document.title = "probe " + value;
    await new Promise(resolve => { window.next = resolve; });
  };
  await step("ready");
  canvas.focus();
  press(canvas, "ArrowRight");
  check(a.viewer.selection.value === 123 && b.viewer.selection.value === 122, "Wrong keyboard sample");
  await step("slices");
  const slider = document.querySelector("#a input");
  slider.focus();
  await a.viewer.setFrame(1);
  check(a.viewer.selection.value === 1123 && b.viewer.selection.value === 122, "Wrong frame");
  await step("frame");
  await a.viewer.setFrame(0);

  // At x=2, a translation of +1 mm samples a single label on the near face.
  a.viewer.setOverlay({
    image: createScalarImage({ dimensions: [5, 5, 3], frames: 1, affineMM: [[1,0,0,0],[0,1,0,0],[0,0,1,0]],
      read: n => n === 28 ? 9 : 0 }),
    registration: { aToB: [[1,0,0,1],[0,1,0,0],[0,0,1,0]] }, source: { id: "map", revision: "1" },
    frame: 0, opacity: 1, style: { kind: "labels", color: [255,0,0] }, volume: "tint"
  });
  const panel = document.querySelector("#a .brainbrowser-volume");
  panel.style.width = panel.style.height = "101px";
  check(await a.viewer.setVolume("only", { window: [0, 1], camera: { yaw: 0, pitch: 0, zoom: 1 } }), "WebGL2 failed");
  check(document.activeElement === slider, "3D stole host slider focus");
  const scene = panel.querySelector("canvas");
  await a.viewer.setVolume("alongside");
  canvas.focus();
  await a.viewer.setVolume("only");
  check(document.activeElement === scene, "Focus missing on entering 3D");
  const gl = scene.getContext("webgl2");
  function ray(red, other) {
    const pixel = new Uint8Array(4);
    gl.readPixels(scene.width >> 1, scene.height >> 1, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    check(!gl.isContextLost() && !gl.getError() && pixel[3] === 255 &&
      [red, other, other].every((v, i) => Math.abs(Math.round(255 * v) - pixel[i]) <= 1), "Unexpected ray " + pixel);
    return pixel;
  }
  // Five saturated voxels. Only the first emits pure red.
  const pixel = ray(1 - Math.exp(-5), Math.exp(-1) - Math.exp(-5));
  press(scene, "Enter");
  await step("aim");
  press(scene, "Enter");
  const { storedVoxel, value, overlay } = a.viewer.selection;
  check(storedVoxel.join() === "2,0,1" && value === 102 && overlay?.value === 9, "Wrong volume pick");
  await step("volume " + pixel);

  // The cut crosses the 5 mm slab at y=2, removing its front half
  // including the label. The boundary voxel remains pickable.
  a.viewer.setPosition({ space: "storedVoxel", xyz: [1, 2, 0] });
  await a.viewer.setVolume("only", { cutaway: [1, -1, 1] });
  const gray = 1 - Math.exp(-2.5);
  const cut = ray(gray, gray);
  press(scene, "Enter");
  press(scene, "Enter");
  check(a.viewer.selection.value === 122 && a.viewer.selection.overlay?.value === 0, "Wrong cutaway pick");
  await step("cutaway " + cut);

  await a.viewer.setVolume("off");
  check(document.activeElement === canvas, "Focus missing after 3D");
  a.viewer.setOverlay(null);
  a.viewer.setDisplay({ layout: "lightbox", lightbox: { plane: "axial", first: 0, step: 1, count: 3 } });
  press(canvas, "End");
  check(a.viewer.selection.value === 222, "Wrong Lightbox tile");
  await step("lightbox");

  for (const item of [a, b]) {
    item.lifetime.abort();
    item.viewer.dispose();
  }
  check(errors.length === 0, "Viewer errors");
  await step("disposed");
}

exercise().then(() => { document.title = "done"; }, e => { document.title = "error " + e.message; });
