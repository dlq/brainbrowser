// SPDX-License-Identifier: AGPL-3.0-or-later
// Exercise partial transfers in WebGL itself. A tiny texture cannot catch
// rows copied twice, a missing final slab or old values in the next slab.
export async function verifyTextureUpload(page) {
  const result = await page.evaluate(async () => {
    const { createScalarImage } = await import("/geometry/index.mjs");
    const { createVolumeView } = await import("/viewer/volume3d.mjs");
    const { prepareOverlay } = await import("/viewer/overlay.mjs");
    const host = document.body.appendChild(document.createElement("div"));
    host.style.width = host.style.height = "65px";
    const view = createVolumeView(host, () => {});
    const gl = host.querySelector("canvas").getContext("webgl2");
    const buffers = new Set();
    for (const name of ["texImage3D", "texSubImage3D"]) {
      const original = gl[name];
      gl[name] = function(...args) {
        const data = args.at(-1);
        if (data) {
          if (data.buffer.byteLength > 4 * 1024 * 1024) throw new Error("Excess upload bytes " + data.buffer.byteLength);
          buffers.add(data.buffer);
        }
        return original.apply(this, args);
      };
    }
    const affineMM = [[1,0,0,0],[0,1,0,0],[0,0,1,0]];
    const position = { space: "storedVoxel", xyz: [0,0,0] };
    // Look through one emitting voxel on every ray. At 1 mm per pixel,
    // canvas row z reads stored plane z. The final R8 slab is one plane.
    const dimensions = [255,255,65];
    const camera = { yaw: 0, pitch: 0, zoom: Math.hypot(...dimensions) / 65 };
    const display = { window: [0,1], camera, cutaway: null };
    const plane = 255 * 255;
    const base = createScalarImage({ dimensions, affineMM, frames: 2,
      read: i => i % plane < 255 ? (i < 65 * plane ? 1 : 0.5) : 0 });
    const labels = createScalarImage({ dimensions, affineMM, read: i => Math.floor(i / plane) % 2 ? null : 42 });
    const source = { id: "labels", revision: "1" };
    function draw(frame, style) {
      const tint = prepareOverlay(base, { source, image: labels, registration: "same-world",
        frame: 0, style, volume: "tint", opacity: 1 }).tint(frame);
      view.draw(base, position, frame, display, "gray", tint);
      const data = new Uint8Array(65 * 4);
      gl.readPixels(32, 0, 1, 65, gl.RGBA, gl.UNSIGNED_BYTE, data);
      const level = frame === 0 ? 1 : 0.5;
      const alpha = 1 - Math.exp(-level * level);
      for (let z = 0; z < 65; z++) {
        const expected = z % 2 ? [level,level,level] : [1,0,0];
        for (let c = 0; c < 3; c++) {
          if (Math.abs(data[z*4+c] - Math.round(255 * alpha * expected[c])) > 1) {
            throw new Error("Incorrect " + style.kind + " tint at plane " + z + " channel " + c);
          }
        }
      }
    }
    try {
      const style = { kind: "labels", color: [255,0,0] };
      draw(0, style);
      // Fail on the last plane, after all other labels were overwritten.
      // Retrying the same binding must replace every plane.
      const bad = createScalarImage({ dimensions, affineMM, read: i => i >= 64 * plane ? -1 : 0 });
      const failed = prepareOverlay(base, { image: bad, registration: "same-world", source, frame: 0,
        volume: "tint", opacity: 1, style }).tint(0);
      try {
        view.draw(base, position, 0, display, "gray", failed);
        throw new Error("Missed invalid final label");
      } catch (error) {
        if (!/nonnegative integer segmentation/.test(error.message)) throw error;
      }
      draw(0, style);
      draw(1, { kind: "scalar", interpolation: "nearest", window: [0,126], colorMap: "hot" });
      if (buffers.size !== 1) throw new Error("Separate buffers for frames or tints");
      // A single plane can itself exceed the staging limit. The only
      // contributing row is the very last, after the first transfer.
      const wide = gl.getParameter(gl.MAX_3D_TEXTURE_SIZE) >= 1025;
      if (wide) {
        const sheet = createScalarImage({ dimensions: [1025,1025,1], affineMM, read: i => i >= 1024 * 1025 ? 1 : 0 });
        view.draw(sheet, position, 0, { ...display, camera: { ...camera, zoom: 1 } });
        const pixel = new Uint8Array(4);
        gl.readPixels(32, 32, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
        if (Math.abs(pixel[0] - 161) > 1) throw new Error("Missing last row of oversized plane");
      }
      // Public sample wrappers can redact or change a decoded source.
      // Require both samplers even when their grid metadata is untouched.
      const tiny = createScalarImage({ dimensions: [3,3,3], affineMM, read: () => 0 });
      const image = { ...tiny, sample: ({ xyz }) => xyz[1] === 1 ? 1 : 0 };
      const wrapped = prepareOverlay(image, { image: { ...tiny, sample: () => 1 },
        registration: "same-world", source, frame: 0, volume: "tint", opacity: 1, style }).tint(0);
      view.draw(image, position, 0, display, "gray", wrapped);
      const red = new Uint8Array(4);
      gl.readPixels(32, 32, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, red);
      if (Math.abs(red[0] - 161) > 1 || red[1] !== 0 || red[2] !== 0) throw new Error("Bypassed sample wrapper");
      if (gl.getError() !== gl.NO_ERROR) throw new Error("Failed texture transfer");
      return { wide };
    } finally {
      view.dispose();
      host.remove();
    }
  });
  console.log("Bounded 3D uploads passed 195 label and scalar rays, retry and host samples" + (result.wide ? " and split rows" : ""));
}
