// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";

// Exercise the public viewer on a blank page. Neither scan is served over HTTP.
export async function checkMgzOverlay(page, brain, ribbon, ref, volume, entry = "/viewer/index.mjs") {
  assert.deepEqual(ref.overlay.map(p => p.label), [0, 2, 3, 41, 42]);
  assert.ok(ref.overlay.every(p => p.value > 0));
  await page.evaluate(() => {
    const input = document.body.appendChild(document.createElement("input"));
    input.type = "file";
    input.multiple = true;
  });
  await page.setInputFiles("input", [
    { name: "brain.mgz", mimeType: "application/octet-stream", buffer: brain },
    { name: "ribbon.mgz", mimeType: "application/octet-stream", buffer: ribbon }
  ]);
  return page.evaluate(async ({ entry, points, revisions, rays }) => {
    const { createViewer, readScalarImage } = await import(entry);
    const [anatomy, labels] = document.querySelector("input").files;
    const image = await readScalarImage(labels, { format: "mgh", maxBytes: 32 * 1024 ** 2 });
    const source = { id: "brain", revision: revisions[0] };
    const binding = { image, source: { id: "ribbon", revision: revisions[1] }, registration: "same-world" };
    const layer = { ...binding, frame: 0, opacity: 1, style: { kind: "labels", color: [255, 0, 0] } };
    const host = document.body.appendChild(document.createElement("div"));
    const viewer = createViewer(host, { display: { cursor: false, window: [0, 255] } });
    const centre = n => Math.floor(32 + (n + 0.5) * 448 / 256);

    function verify({ ijk, rasVoxel: [r, a, s], value }, label) {
      const selected = viewer.selection;
      if (selected.nearestStoredVoxel.join() !== ijk.join() || selected.value !== value ||
          selected.overlay?.value !== label || selected.overlay?.frame !== (label === undefined ? undefined : 0)) {
        throw Error("Scanner RAS pick disagrees with NiBabel");
      }
      const rgba = label ? [255, 0, 0, 255] : [value, value, value, 255];
      const panels = [["axial", r, 255 - a, s], ["coronal", r, 255 - s, a], ["sagittal", 255 - a, 255 - s, r]];
      for (const [plane, x, y, slice] of panels) {
        const canvas = host.querySelector('canvas[data-plane="' + plane + '"]');
        const pixel = canvas.getContext("2d").getImageData(centre(x), centre(y), 1, 1).data;
        if (canvas.dataset.slice !== String(slice) || pixel.join() !== rgba.join()) {
          throw Error(plane + " ribbon pixel disagrees with NiBabel");
        }
        const readout = canvas.getAttribute("aria-description");
        const overlay = label === undefined ? "" : " Overlay frame 0. Value " + label + ".";
        if (!readout.includes("Frame 0. Value " + value + "." + overlay) ||
            (label === undefined && readout.includes("Overlay"))) throw Error(plane + " readout disagrees");
      }
    }

    try {
      await viewer.load(anatomy, { format: "mgh", compression: "gzip" });
      viewer.setOverlay(layer);
      for (const point of points) {
        viewer.setPosition({ space: "worldMM", xyz: point.ras });
        verify(point, point.label);
      }
      const saved = JSON.parse(JSON.stringify(viewer.capture(source)));
      const cortex = points.at(-1), background = points[0];
      // A known world translation maps the selected right cortex to label 0.
      // An implementation that assumes identical indices will stay red.
      const aToB = cortex.ras.map((v, i) => [Number(i === 0), Number(i === 1), Number(i === 2),
        background.ras[i] - v]);
      viewer.setOverlay({ ...layer, registration: { aToB } });
      verify(cortex, 0);
      viewer.setOverlay(null);
      verify(cortex, undefined);
      viewer.setPosition({ space: "worldMM", xyz: background.ras });
      await viewer.restore(source, saved, binding);
      verify(cortex, cortex.label);
      if (!rays) return null;
      const panel = host.querySelector(".brainbrowser-volume");
      panel.style.width = panel.style.height = "256px";
      viewer.setPosition({ space: "rasVoxel", xyz: [128, 128, 128] });
      const camera = { yaw: 0, pitch: 0, zoom: Math.sqrt(3) };
      if (!await viewer.setVolume("only", { camera })) throw Error("Lost MGZ volume support");
      const canvas = panel.querySelector("canvas");
      const gl = canvas.getContext("webgl2");
      const pixels = new Uint8Array(256 * 256 * 4);
      let maximum = 0;
      function checkRays(index) {
        if (canvas.width !== 256 || canvas.height !== 256 || gl.isContextLost()) throw Error("MGZ raster");
        gl.readPixels(0, 0, 256, 256, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
        for (const ray of rays) {
          const [x, y] = ray;
          const offset = 4 * (x + y * 256);
          const error = Math.max(...ray[index].map((v, c) => Math.abs(v - pixels[offset + c])));
          // The renderer may skip up to 0.001 of the residual transmission.
          if (pixels[offset + 3] !== 255 || error > 1) throw Error("MGZ ray " + [x, y, index, error]);
          maximum = Math.max(maximum, error);
        }
      }
      // Finish the base draw before timing the additional layer. Leave the
      // upload and both the rendered pixels and their checks in the interval.
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      const start = performance.now();
      viewer.setOverlay({ ...layer, volume: "tint" });
      checkRays(2);
      const attachedMS = performance.now() - start;
      if (!await viewer.setVolume("only", { cutaway: [1,-1,1] })) throw Error("Lost MGZ cutaway");
      checkRays(3);
      return { tintedRays: 2 * rays.length, maximum, attachedMS };
    } finally {
      viewer.dispose();
      host.remove();
      document.querySelector("input").remove();
    }
  }, { entry, points: ref.overlay, revisions: [ref.sources["brain.mgz"], ref.sources["ribbon.mgz"]],
    rays: volume ? ref.volumeRays : null });
}
