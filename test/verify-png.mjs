// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";

export async function verifyPNG(page) {
  const checks = await page.evaluate(async () => {
    const { createViewer } = await import("/viewer/index.mjs");
    const { createScalarImage } = await import("/geometry/index.mjs");
    const host = document.body.appendChild(document.createElement("div"));
    host.textContent = "Private host text";
    const viewer = createViewer(host);
    const volume = host.querySelector(".brainbrowser-volume");
    volume.style.width = "200px";
    volume.style.height = "100px";
    const source = createScalarImage({
      dimensions: [5, 5, 5], frames: 2, affineMM: [[1,0,0,0],[0,1,0,0],[0,0,1,0]],
      // A single 1 mm slab through the middle of the image, normal to the camera.
      read: index => Math.floor(index / 5) % 5 === 2 ? (index < 125 ? 255 : 85) : 0
    });
    function check(condition, description) { if (!condition) throw Error(description); }
    async function png(promise) {
      const blob = await promise;
      check(blob.type === "image/png", "Expected PNG");
      const image = await createImageBitmap(blob);
      const out = document.createElement("canvas");
      out.width = image.width;
      out.height = image.height;
      const ctx = out.getContext("2d");
      ctx.drawImage(image, 0, 0);
      image.close();
      return ctx;
    }
    function pixel(ctx, x, y, expected, label) {
      const rgb = ctx.getImageData(x, y, 1, 1).data;
      check(rgb[3] === 255 && expected.every((v, i) => Math.abs(rgb[i] - v) <= 1),
        label + " expected " + expected + ", got " + rgb);
    }
    async function reject(options, type) {
      try { await viewer.exportPNG(options); } catch (e) { if (e.name === type) return; throw e; }
      throw Error("Invalid export succeeded");
    }
    const visible = { panels: "visible" };
    const caption = ["<img src=untrusted>", "Frame 1"];
    async function verifyPalettes() {
      // Each camera ray crosses a single 1 mm voxel. The 16 × 16 slab
      // covers all byte levels and the expected opacity integrates exactly.
      const slab = createScalarImage({ dimensions: [16,1,16], read: i => i,
        affineMM: [[1,0,0,0],[0,1,0,0],[0,0,1,0]] });
      const camera = { yaw: 0, pitch: 0, zoom: Math.hypot(16, 1, 16) / 16 };
      const maps = {
        gray: [[0,0,0],[255,255,255]],
        hot: [[0,0,0],[255,0,0],[255,255,0],[255,255,255]],
        viridis: [[68,1,84],[71,45,123],[59,82,139],[44,114,142],[33,145,140],
          [40,174,128],[94,201,98],[173,220,48],[253,231,37]]
      };
      const ramp = createViewer(host);
      const panel = host.querySelector(".brainbrowser-volume");
      panel.style.width = panel.style.height = "160px";
      try {
        for (const inverted of [false, true]) {
          await ramp.load({ ...slab, presentation: { window: [0,255], inverted } });
          check(await ramp.setVolume("only", { camera }), "palette volume");
          for (const colorMap of ["hot", "gray", "viridis", "hot"]) {
            ramp.setDisplay({ colorMap });
            const ctx = await png(ramp.exportPNG({ ...visible, maxSize: 160 }));
            const { width, height } = ctx.canvas;
            const pixels = ctx.getImageData(0, 0, width, height).data;
            const stops = maps[colorMap];
            for (let i = 0; i < 256; i++) {
              const level = (inverted ? 255 - i : i) / 255;
              const opacity = 1 - Math.exp(-level * level);
              const t = level * (stops.length - 1), j = Math.min(stops.length - 2, Math.floor(t));
              const x = Math.floor((i % 16 + 0.5) * width / 16);
              const y = Math.floor((15.5 - Math.floor(i / 16)) * height / 16);
              const offset = 4 * (y * width + x);
              check(stops[j].every((a, c) => {
                const value = a + (stops[j + 1][c] - a) * (t - j);
                return Math.abs(pixels[offset + c] - Math.round(value * opacity)) <= 1;
              }), colorMap + " scalar " + i + ", inverted " + inverted);
            }
          }
        }
      } finally { ramp.dispose(); }
    }
    try {
      await viewer.load(source);
      viewer.setDisplay({ window: [0,255], colorMap: "viridis", cursor: false });
      for (const invalid of [null, [], "222"]) await reject(invalid, "TypeError");
      await reject({ panels: "all" }, "RangeError");
      await reject({ caption: ["a","b","c"] }, "TypeError");
      await reject({ caption: ["x".repeat(257)] }, "TypeError");
      await reject({ caption: ["a\nb"] }, "TypeError");
      await reject({ caption, maxSize: 56 }, "RangeError");
      await reject({ maxSize: 2049 }, "RangeError");
      viewer.setDisplay({ layout: "axial" });
      await reject({ caption, maxSize: 64 }, "RangeError");
      // Either side of a copy can lose its context before any event fires.
      const ctx = host.querySelector("canvas").getContext("2d");
      const proto = CanvasRenderingContext2D.prototype, copy = proto.drawImage;
      for (const output of [false, true]) {
        try {
          proto.drawImage = function() {
            const lost = output ? this : ctx;
            lost.isContextLost = () => true;
          };
          await reject(222, "Error");
        } finally {
          proto.drawImage = copy;
          delete ctx.isContextLost;
        }
      }
      const plain = await png(viewer.exportPNG(222));
      const marked = await png(viewer.exportPNG({ caption: ["A" + "\u0301".repeat(20)], maxSize: 256 }));
      const basePixels = plain.getImageData(0, 0, 222, 222).data;
      const markedPixels = marked.getImageData(0, 0, 222, 222).data;
      check(markedPixels.every((v, i) => v === basePixels[i]), "glyphs cannot overlap the scan");
      viewer.setDisplay({ layout: "three" });
      // Reset a single bitmap without delivering contextlost. The canvas
      // still has its original size and a usable 2D context.
      const middle = host.querySelector('canvas[data-plane="coronal"]');
      const selected = viewer.selection;
      middle.width = middle.width;
      check(!middle.getContext("2d").isContextLost?.(), "Silent bitmap reset");
      await reject(1536, "Error");
      await reject(visible, "Error");
      check(viewer.selection === selected, "Failed export changed selection");
      viewer.setDisplay({});
      pixel(await png(viewer.exportPNG()), 768, 256, [253, 231, 37], "Repainted coronal slice");
      const captioned = await png(viewer.exportPNG({ ...visible, caption, maxSize: 512 }));
      check(captioned.canvas.width === 512 && captioned.canvas.height === 227, "caption dimensions");
      check(!host.querySelector("img"), "No markup from captions");
      for (const y of [171,193]) {
        check(captioned.getImageData(0, y, 220, 30).data.some((v, i) => i % 4 === 0 && v > 200), "caption ink");
      }
      const camera = { yaw: 0, pitch: 0, zoom: Math.sqrt(3) };
      const active = await viewer.setVolume("alongside", { camera });
      const legacy = await png(viewer.exportPNG(1536));
      check(legacy.canvas.width === 1536 && legacy.canvas.height === 512, "slice-only compatibility");
      if (!active) {
        const fallback = await png(viewer.exportPNG(visible));
        check(fallback.canvas.width === 1536 && fallback.canvas.height === 512, "fallback exports only slices");
        return "slice fallback";
      }
      // Request the export before changing the frame. The encoded pixels
      // must all belong to that same instant, including the volume.
      const pending = viewer.exportPNG(visible);
      await viewer.setFrame(1);
      const quad = await png(pending);
      check(quad.canvas.width === 1024 && quad.canvas.height === 1024, "quad dimensions");
      for (const [x,y] of [[256,256],[768,256],[256,768]]) pixel(quad, x,y, [253,231,37], "viridis slice");
      const transmitted = [253,231,37].map(x => Math.round(x * (1 - Math.exp(-1))));
      pixel(quad, 768,768, transmitted, "viridis volume at frame zero");
      pixel(quad, 768,540, [6,12,21], "letterbox above wide volume");

      // Context loss after the volume redraw but before drawImage can
      // otherwise leave a blank panel in a successfully encoded PNG.
      for (const mode of ["alongside", "only"]) {
        if (mode === "only") check(await viewer.setVolume(mode, { camera }), "3D retry failed");
        const canvas = volume.querySelector("canvas");
        const loss = canvas.getContext("webgl2").getExtension("WEBGL_lose_context");
        if (!loss) break;
        const lost = new Promise(resolve => canvas.addEventListener("webglcontextlost", resolve, { once: true }));
        const proto = CanvasRenderingContext2D.prototype, copy = proto.drawImage;
        let task, interrupted = false;
        try {
          proto.drawImage = function(source, ...args) {
            if (source === canvas) {
              interrupted = true;
              loss.loseContext();
            }
            return copy.call(this, source, ...args);
          };
          task = viewer.exportPNG(visible);
        } finally {
          proto.drawImage = copy;
        }
        check(interrupted && await task.then(() => false, () => true), "blank " + mode + " export");
        await lost;
        check(viewer.volumeMode === "off" && viewer.selection.value === 85, "lost the measured frame");
        const fallback = await png(viewer.exportPNG(visible));
        check(fallback.canvas.width === 1536 && fallback.canvas.height === 512, "lost slice fallback");
      }
      check(await viewer.setVolume("alongside", { camera }), "3D retry after export failed");

      viewer.setDisplay({ colorMap: "hot" });
      const hot = await png(viewer.exportPNG({ ...visible, maxSize: 512 }));
      pixel(hot, 128,128, [255,0,0], "hot slice");
      pixel(hot, 384,384, [255 * (1 - Math.exp(-1/9)),0,0], "hot volume");
      check(viewer.selection.value === 85, "palette preserves quantitative value");
      const ref = { id: "slab", revision: "test" };
      const saved = viewer.capture(ref);
      viewer.setDisplay({ colorMap: "gray" });
      await viewer.restore(ref, saved);
      check(viewer.display.colorMap === "hot", "restored colour map");
      await viewer.setVolume("only", { cutaway: [1,1,1] });
      await reject({}, "Error");
      viewer.setPosition({ space: "storedVoxel", xyz: [0,0,0] });
      const cut = await png(viewer.exportPNG({ ...visible, maxSize: 120 }));
      check(cut.canvas.width === 120 && cut.canvas.height === 60, "volume aspect ratio");
      pixel(cut, 60,30, [0,0,0], "cut removes the middle slab");
      viewer.setPosition({ space: "storedVoxel", xyz: [4,4,4] });
      const full = viewer.exportPNG({ ...visible, maxSize: 120 });
      viewer.dispose();
      pixel(await png(full), 60,30, [255 * (1 - Math.exp(-1/9)),0,0], "restored map and moved cut");
      await verifyPalettes();
      return "linked slices, volume, 2,048 palette and polarity samples, cut planes and session restore";
    } finally {
      viewer.dispose();
      host.remove();
    }
  });
  if (process.env.BB_REQUIRE_WEBGL2 === "1") assert.ok(checks.includes("volume"));
  console.log("PNG passed caption bounds, frame coherence and " + checks);
}
