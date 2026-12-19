// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";

// Keep the anatomy and the screen rays fixed across display scales. Test
// both an interactive camera and a new WebGL context after session replay.
export async function verifyVolumeCamera(page) {
  try {
    await page.evaluate(async () => {
      const { createViewer } = await import("/viewer/index.mjs");
      const { createScalarImage } = await import("/geometry/index.mjs");
      const host = document.body.appendChild(document.createElement("div"));
      host.id = "camera-test";
      host.style.width = 320 / devicePixelRatio + "px";
      const viewer = createViewer(host);
      const source = { id: "ramp", revision: "1" };
      const trial = window.cameraTest = { host, viewer, source, wheel: 0, errors: [] };
      host.addEventListener("wheel", e => { trial.wheel += e.deltaY; });
      viewer.on("error", e => trial.errors.push(e.stage));
      await viewer.load(createScalarImage({ dimensions: [5,5,5], frames: 2,
        affineMM: [[1,0,0,0],[0,1,0,0],[0,0,1,0]], read: i => i }));
      await viewer.setFrame(1);
      if (!await viewer.setVolume("only", { camera: { yaw: 0, pitch: 0, zoom: 1 }, cutaway: [1,-1,1] })) {
        throw Error("Cannot test the volume camera");
      }
    });
    const canvas = page.locator("#camera-test .brainbrowser-volume canvas");
    await canvas.focus();
    const { x, y } = await canvas.boundingBox();
    await page.mouse.move(Math.floor(x) + 48, Math.floor(y) + 32);
    await page.mouse.down();
    await page.mouse.move(Math.floor(x) + 84, Math.floor(y) + 54, { steps: 4 });
    await page.mouse.up();
    for (const key of ["ArrowLeft", "ArrowUp", "ArrowDown", "=", "-"]) await page.keyboard.press(key);
    await page.mouse.wheel(0, -120);
    await page.waitForFunction(() => cameraTest.wheel < 0);

    const results = await page.evaluate(async () => {
      const { host, viewer, source, wheel, errors } = cameraTest;
      const session = viewer.capture(source);
      const panel = () => host.querySelector(".brainbrowser-volume canvas");
      function pixels() {
        const canvas = panel(), gl = canvas.getContext("webgl2");
        if (canvas.width !== 320 || canvas.height !== 160) throw Error("Unexpected camera raster");
        const values = new Uint8Array(320 * 160 * 4);
        gl.readPixels(0, 0, 320, 160, gl.RGBA, gl.UNSIGNED_BYTE, values);
        return values;
      }
      const first = pixels(), before = viewer.selection.value;
      // Keyboard aim starts at (160,80) from the top. WebGL reads from
      // the bottom. Pick through the same public controls before and after
      // rebuilding the renderer, including samples on opposite sides of a face.
      async function probe(yaw, pitch, zoom, x, y) {
        viewer.setPosition({ space: "storedVoxel", xyz: [2,2,2] });
        await viewer.setVolume("only", { camera: { yaw, pitch, zoom } });
        const gray = pixels()[(y * 320 + x) * 4];
        const canvas = panel();
        const key = key => canvas.dispatchEvent(new KeyboardEvent("keydown", { key }));
        key("Enter");
        for (let i = 0; i < Math.abs(x - 160); i++) key(x < 160 ? "ArrowLeft" : "ArrowRight");
        for (let i = 0; i < Math.abs(y - 79); i++) key(y < 79 ? "ArrowDown" : "ArrowUp");
        key("Enter");
        return [viewer.selection.value, gray];
      }
      const span = Math.hypot(5, 5, 5) / 160;
      const probes = async () => [
        await probe(135.2, 58.5, 1.25, 195, 49),
        await probe(25.2, 33.5, 0.75, 127, 47),
        // Parallel to the face at x=3. The half-open cell [3,4) owns the ray.
        await probe(0, 0, span * 91, 205, 79),
        // Oblique chord with x=4-i/4 and y=0.25+i/2 at its ten midpoints.
        await probe(Math.atan(0.5) * 180 / Math.PI, 0, span * 10 * Math.sqrt(5), 167, 79)
      ];
      async function border(shift) {
        // Symmetric rays at x=shift and x=5-shift, separated by 91 pixels.
        const zoom = span * 45.5 / (2.5 - shift);
        await viewer.setVolume("only", { camera: { yaw: 0, pitch: 0, zoom } });
        const values = pixels();
        return [114, 205].map(x => values[(79 * 320 + x) * 4] > 0);
      }
      const a = await probes();
      const edges = [await border(-1e-7), await border(0), await border(1e-7)];
      await viewer.reset();
      await viewer.restore(source, JSON.parse(JSON.stringify(session)));
      const second = pixels(), after = viewer.selection.value;
      const restored = viewer.capture(source);
      const b = await probes();
      let maximum = 0;
      for (let i = 0; i < first.length; i++) maximum = Math.max(maximum, Math.abs(first[i] - second[i]));

      const { createScalarImage } = await import("/geometry/index.mjs");
      await viewer.load(createScalarImage({ dimensions: [5,5,5], read: i => i,
        affineMM: [[0.6,-1.6,0.2,13],[0.8,1.2,0,-7],[0,0,-3,23]] }));
      const chords = [];
      for (const zoom of [2.062499, 2.0625]) {
        const camera = { yaw: -169.8, pitch: 44, zoom };
        await viewer.setVolume("only", { camera, cutaway: null });
        const read = () => {
          const frame = pixels();
          return [frame[(69 * 320 + 214) * 4], frame[(90 * 320 + 105) * 4]];
        };
        const checkpoint = viewer.capture(source);
        const original = read();
        await viewer.reset();
        await viewer.restore(source, checkpoint);
        chords.push([original, read()]);
      }
      // Capture refreshes the raster synchronously. Exercise aiming through
      // a paint at the same size, then a resize before ResizeObserver runs.
      const target = panel();
      const aiming = () => target.getAttribute("aria-keyshortcuts").includes("Escape");
      const value = viewer.selection.value;
      target.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
      await viewer.exportPNG({ panels: "visible" });
      if (!aiming()) throw Error("An unchanged raster cancelled keyboard aiming");
      host.style.width = 256 / devicePixelRatio + "px";
      await viewer.exportPNG({ panels: "visible" });
      if (target.width !== 256 || aiming() || viewer.selection.value !== value) {
        throw Error("A resized raster retained an obsolete keyboard target or changed the sample");
      }
      return { before, after, session, restored, a, b, edges, chords, errors, wheel, maximum };
    });
    const { before, after, session, restored, a, b, errors, wheel, maximum } = results;
    assert.deepEqual(errors, []);
    assert.deepEqual([before, after], [187, 187]);
    assert.deepEqual(restored, session);
    const { yaw, pitch, zoom } = session.volume.settings.camera;
    assert.deepEqual([yaw, pitch], [-23, 11]);
    assert.ok(Math.abs(zoom - Math.exp(-0.001 * wheel)) < 1e-6);
    // In box coordinates [0,5], both rays enter at a Y face and leave
    // at a Z face. Their first midpoints give z=2.999999822 (7 samples)
    // and x=1.000000085 (3 samples). The ramp is 125 + x + 5y + 25z.
    for (const probes of [a, b]) {
      assert.deepEqual(probes.map(([value]) => value), [197, 126, 188, 179]);
      for (const [i, [, gray]] of probes.entries()) {
        assert.ok(Math.abs(gray - [71, 0, 93, 96][i]) <= (i === 1 ? 0 : 1), "Ray " + i + " gray " + gray);
      }
    }
    assert.deepEqual(results.edges, [[false, false], [true, false], [true, true]]);
    // Symmetric rays span 4.99999715 and 5.00000228 half-voxel steps at
    // these zooms. Integrating the ramp at 5 vs 6 midpoints gives distinct
    // intensities even though the strongest samples have the same indices.
    for (const [i, pair] of results.chords.entries()) for (const [x,y] of pair) {
      const [u,v] = i === 0 ? [87,98] : [92,93];
      assert.ok(Math.abs(x-u) <= 1 && Math.abs(y-v) <= 1, "Oblique chord " + i + " returned " + [x,y]);
    }
    assert.ok(maximum <= 1, "Camera replay changed a channel by " + maximum);
  } finally {
    await page.evaluate(() => {
      if (!window.cameraTest) return;
      cameraTest.viewer.dispose();
      cameraTest.host.remove();
      delete window.cameraTest;
    });
  }
}
