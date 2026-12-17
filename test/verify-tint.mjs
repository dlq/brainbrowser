// SPDX-License-Identifier: AGPL-3.0-or-later
// Independent emission integrals for two emitting voxels a millimetre thick.
// The preceding volume test has already checked for a WebGL2 context.
export async function verifyTint(page) {
  await page.evaluate(async () => {
    const { createViewer } = await import("/viewer/index.mjs");
    const { createScalarImage } = await import("/geometry/index.mjs");
    const check = (ok, message) => { if (!ok) throw Error(message); };
    const host = document.body.appendChild(document.createElement("div"));
    host.style.width = "101px";
    const viewer = createViewer(host, { display: { layout: "axial", window: [0, 2], cursor: false } });
    host.querySelector(".brainbrowser-volume").style.height = "101px";
    const source = { id: "base", revision: "1" };
    const shape = { dimensions: [5,5,5], frames: 2 };
    // Looking from posterior, the centre ray first hits [2,1,2] at full
    // intensity, then [2,3,2] at half intensity. Other voxels are clear.
    const base = createScalarImage({ ...shape, affineMM: [[1,0,0,0],[0,1,0,0],[0,0,1,0]],
      read: n => n % 125 === 57 ? 2 : n % 125 === 67 ? 1 : 0 });
    const grid = { ...shape, affineMM: [[0,-1,0,4],[1,0,0,0],[0,0,1,0]] };
    // Label 42 moves from the near voxel to the far voxel. One labelled
    // voxel lies in clear anatomy in front of both and must never emit.
    const image = createScalarImage({ ...grid, read: n => n % 125 === 60 ? 7 :
      n === 61 || n === 188 ? 42 : 0 });
    const binding = { image, source: { id: "mask", revision: "1" }, registration: "same-world" };
    const layer = { ...binding, style: { kind: "labels", color: [255,0,0] }, opacity: 1, frame: "linked" };
    const tint = { ...layer, volume: "tint" };
    const camera = { yaw: 0, pitch: 0, zoom: 1 };
    const mode = async settings => check(await viewer.setVolume("only", settings), "missing 3D view");
    const canvas = () => host.querySelector(".brainbrowser-volume canvas");
    const gl = () => canvas().getContext("webgl2");
    const near = 1 - Math.exp(-1), far = 1 - Math.exp(-0.25);
    const second = Math.exp(-1) * far;
    const plain = near + second * 0.5;
    function pixel(r, g = r, b = r, png) {
      const rgba = new Uint8Array(4);
      const { width, height } = canvas();
      if (png) rgba.set(png);
      else gl().readPixels(width >> 1, height >> 1, 1, 1, gl().RGBA, gl().UNSIGNED_BYTE, rgba);
      check(rgba[3] === 255 && [r,g,b].every((v,i) => Math.abs(Math.round(v*255) - rgba[i]) <= 1),
        "Unexpected " + (png ? "PNG" : "ray") + " " + rgba + " for " + [r,g,b]);
    }
    function texture() {
      const ctx = gl();
      ctx.activeTexture(ctx.TEXTURE1);
      const handle = ctx.getParameter(ctx.TEXTURE_BINDING_3D);
      ctx.activeTexture(ctx.TEXTURE0);
      return handle;
    }
    function pick(y, value, label) {
      for (let n = 0; n < 2; n++) canvas().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
      const p = viewer.selection;
      check(p.storedVoxel.join() === "2," + y + ",2" && p.value === value &&
        p.overlay?.value === label, "tint changed the quantitative pick");
      check(canvas().getAttribute("aria-description").includes("Overlay frame " + p.overlay.frame +
        ". Value " + label + "."), "overlay missing from accessible volume");
    }
    try {
      await viewer.load(base);
      await mode({ camera });
      pixel(plain);
      viewer.setOverlay(layer);
      pixel(plain);
      check(!texture(), "slice-only layer allocated a 3D texture");
      viewer.setOverlay(tint);
      pixel(plain, plain-near, plain-near);
      const first = texture();
      check(first && gl().isTexture(first), "no tint texture");
      pick(1, 2, 42);
      const saved = JSON.parse(JSON.stringify(viewer.capture(source)));
      check(saved.overlay.volume === "tint", "lost volume setting");
      const bitmap = await createImageBitmap(await viewer.exportPNG({ panels: "visible" }));
      const out = document.createElement("canvas");
      out.width = bitmap.width;
      out.height = bitmap.height;
      const ctx = out.getContext("2d");
      ctx.drawImage(bitmap, 0, 0);
      bitmap.close();
      pixel(plain, plain-near, plain-near, ctx.getImageData(out.width >> 1, out.height >> 1, 1, 1).data);
      await viewer.setFrame(1);
      pixel(near + second, near, near);
      pick(1, 2, 0);
      // Cut out the front voxel. Moving the cursor to the back voxel
      // must not restore the hidden front voxel.
      viewer.setPosition({ space: "storedVoxel", xyz: [1,2,1] });
      await mode({ cutaway: [1,-1,1] });
      pixel(far,0,0);
      pick(3, 1, 42);
      check(texture() === first, "replaced texture on frame or camera change");
      viewer.setOverlay(null);
      check(!gl().isTexture(first) && !texture(), "removed texture retained");
      await viewer.restore(source, saved, binding);
      pixel(plain, plain-near, plain-near);
      viewer.setOverlay({ ...tint, opacity: 0.5, frame: 0 });
      await viewer.setFrame(1);
      pixel(plain, plain - 0.5*near, plain - 0.5*near);
      pick(1, 2, 42);

      // A half-step shift produces a scalar value of 1 by trilinear
      // interpolation at the front, and black (supported zero) at the back.
      const scalar = { ...tint, frame: 0, image: createScalarImage({ ...grid, read: n => n === 61 ? 2 : 0 }),
        registration: { aToB: [[1,0,0,0],[0,1,0,0.5],[0,0,1,0]] },
        style: { kind: "scalar", window: [0,3], interpolation: "linear", colorMap: "hot" } };
      viewer.setOverlay(scalar);
      pixel(near,0,0);
      pick(1, 2, 1);
      viewer.setOverlay({ ...scalar, registration: { aToB: [[1,0,0,20],[0,1,0,0],[0,0,1,0]] } });
      pixel(plain);
      viewer.setOverlay({ ...tint, opacity: 0 });
      check(!texture(), "invisible layer retained a texture");
      pixel(plain);

      // Index zero lies outside this axial slice. Count grid traversals
      // independently of the on-screen raster reads.
      let passes = 0;
      const watched = { ...tint, image: createScalarImage({ ...grid, read: n => {
        if (n % 125 === 0) passes++;
        return n % 125 === 61 ? 42 : 0;
      } }) };
      viewer.setOverlay(watched);
      check(passes === 1, "initial mask upload");
      viewer.setOverlay({ ...watched, style: { kind: "boundaries", color: [0,255,0] }, opacity: 0.5 });
      pixel(plain - 0.5*near, plain, plain - 0.5*near);
      check(passes === 1, "display edit traversed the volume");
      viewer.setOverlay({ ...watched, source: { ...binding.source, revision: "2" } });
      check(passes === 2, "revision change reused a mask");
      viewer.setOverlay({ ...watched, registration: { aToB: [[1,0,0,0],[0,1,0,1],[0,0,1,0]] } });
      pixel(plain);

      // Bad labels off the current axial plane must never leave stale 3D
      // anatomy. Fall back to valid slices and retain the current frame.
      let failed;
      viewer.on("error", e => { failed = e; });
      viewer.setOverlay({ ...tint, frame: 0,
        image: createScalarImage({ ...grid, read: n => n === 0 ? 0.5 : 0 }) });
      check(failed?.stage === "volume" && viewer.volumeMode === "off" && !canvas() &&
        viewer.selection.frame === 1 && host.querySelector('[data-plane="axial"]'), "bad texture fallback");
    } finally {
      viewer.dispose();
      check(!host.childElementCount, "tinted view retained");
      host.remove();
    }
  });
  console.log("3D tint passed registered labels, trilinear samples, PNG, linked frames, cuts, picks and disposal");
}
