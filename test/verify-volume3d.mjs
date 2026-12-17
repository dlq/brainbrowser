// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";

// Run on a blank page served under the same origin as the compiled modules.
// If a machine has no WebGL2 context, require the explicit slice fallback.
export async function verifyVolume3d(page) {
  const stats = await page.evaluate(async () => {
    const { createNiftiGeometry } = await import("/geometry/index.mjs");
    const { createVolumeView, faceOctant } = await import("/viewer/volume3d.mjs");
    const host = document.createElement("div");
    host.id = "volume-test";
    host.style.width = host.style.height = "101px";
    document.body.appendChild(host);
    const check = (valid, message) => { if (!valid) throw new Error(message); };

    // Verify the unsupported route even on GPU-enabled machines.
    const getContext = HTMLCanvasElement.prototype.getContext;
    let unavailable;
    HTMLCanvasElement.prototype.getContext = () => null;
    try {
      createVolumeView(host, () => {});
    } catch (error) {
      unavailable = error.message;
    } finally {
      HTMLCanvasElement.prototype.getContext = getContext;
    }
    check(/WebGL2.*slice/.test(unavailable) && !host.firstChild, "WebGL2 fallback leaves the host intact");

    const signs = [-1, 1];
    const octants = signs.flatMap(a => signs.flatMap(b => signs.map(c => [a, b, c])));
    const inside = (p, sign) => p.every((value, i) => value * sign[i] > 0);
    for (const sign of octants) {
      const { yaw, pitch } = faceOctant(sign);
      const a = yaw * Math.PI / 180, b = pitch * Math.PI / 180;
      const eye = [Math.sin(a) * Math.cos(b), -Math.cos(a) * Math.cos(b), Math.sin(b)];
      check(inside(eye, sign), "Camera faces the intended anatomical corner");
      check(octants.filter(p => inside(p, sign)).length === 1, "One labelled corner removed");
    }

    let view;
    try {
      view = createVolumeView(host,
        point => { host.dataset.pick = JSON.stringify(point); },
        camera => { host.dataset.camera = JSON.stringify(camera); },
        error => { host.dataset.loss = error.message; }
      );
    } catch (error) {
      if (error.message !== unavailable) throw error;
      host.remove();
      return { fallback: true };
    }
    const canvas = host.querySelector("canvas");
    const gl = canvas.getContext("webgl2");
    const position = { space: "storedVoxel", xyz: [2, 2, 2] };
    const display = { camera: { yaw: 0, pitch: 0, zoom: Math.sqrt(3) }, window: [0, 1], cutaway: null };

    // World centre (10, -11, 23). World offsets (x, y, z) correspond to
    // stored (y+2, 2-x, z+2). Only the y=±1 slabs emit, one mm each.
    const data = new Float32Array(250);
    const intensity = (x, y, z, frame) => {
      const label = 1 + Number(x > 0) + 2 * Number(y > 0) + 4 * Number(z > 0);
      return (frame === 0 ? label : 9 - label) / 8;
    };
    for (const frame of [0, 1]) for (const y of signs) {
      for (let z = -2; z <= 2; z++) for (let x = -2; x <= 2; x++) {
        data[y + 2 + 5 * (2 - x + 5 * (z + 2 + frame * 5))] = intensity(x, y, z, frame);
      }
    }
    const image = createNiftiGeometry({
      type: "nifti", data, header: { time: { space_length: 2 }, nifti: {
        dimensions: [5, 5, 5], xyztUnits: 2, qform: { code: 0, qfac: 1 },
        sform: { code: 1, matrix: [[0, -1, 0, 12], [1, 0, 0, -13], [0, 0, 1, 21]] }
      } }
    });

    // Analytical emission integral over complete slabs. Independent of the
    // shader march, its sampling rate, the image transform and GPU storage.
    function oracle(x, z, frame, sign, reversed, shift = 0) {
      let transmission = 1, light = 0;
      for (const y of reversed ? [1, -1] : signs) {
        if (sign && inside([x - shift, y, z], sign)) continue;
        const value = intensity(x, y, z, frame);
        const attenuate = Math.exp(-value * value);
        light += transmission * (1 - attenuate) * value;
        transmission *= attenuate;
      }
      return Math.round(255 * light);
    }

    const pixel = new Uint8Array(4);
    let rays = 0;
    function compare(x, z, expected) {
      const i = Math.floor((0.5 + x / 5) * canvas.width);
      const j = Math.floor((0.5 + z / 5) * canvas.height);
      gl.readPixels(i, j, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
      check(Math.abs(pixel[0] - expected) <= 1 && pixel[3] === 255,
        "Volume ray " + rays + " expected " + expected + ", found " + pixel[0]);
      rays++;
    }

    for (const reversed of [false, true]) for (const frame of [0, 1]) {
      const camera = { ...display.camera, yaw: reversed ? 180 : 0 };
      for (const cutaway of [null, ...octants]) {
        view.draw(image, position, frame, { ...display, camera, cutaway });
        for (const x of signs) for (const z of signs) {
          compare(reversed ? -x : x, z, oracle(x, z, frame, cutaway, reversed));
        }
      }
    }

    // Move the cut past a visible sample. A zero difference on a boundary
    // plane must also be retained. The centre pixel is exact at odd widths.
    const cutaway = [1, 1, 1];
    view.draw(image, { space: "worldMM", xyz: [11.5, -11, 23] }, 0, { ...display, cutaway });
    compare(1, 1, oracle(1, 1, 0, cutaway, false, 1.5));
    view.draw(image, position, 0, { ...display, cutaway });
    if (canvas.width % 2) compare(0, 1, oracle(0, 1, 0, cutaway, false));

    let samples = 0;
    function reject(dimensions, message) {
      let reason;
      try {
        view.draw({ ...image, dimensions, sample() { samples++; return null; } }, position, 0, display);
      } catch (error) {
        reason = error.message;
      }
      check(message.test(reason), "Expected refusal, got " + reason);
    }
    reject([gl.getParameter(gl.MAX_3D_TEXTURE_SIZE) + 1, 1, 1], /texture/i);
    reject([512, 512, 512], /texture/i);
    check(samples === 0, "Texture limits checked before sampling");
    reject([5, 5, 5], /entire frame/);
    check(samples === 1, "Nonresident data cannot become zero voxels");

    // With (1,1,1) removed the only surviving sample along this ray is
    // world offset (1,-1,1), stored (1,1,3). Exercise a real pointer below.
    view.draw(image, position, 0, { ...display, cutaway });
    const loss = gl.getExtension("WEBGL_lose_context");
    if (loss) {
      const event = name => new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("No " + name)), 5000);
        canvas.addEventListener(name, () => {
          clearTimeout(timer);
          // Let the browser finish processing preventDefault before restore.
          setTimeout(resolve, 0);
        }, { once: true });
      });
      const lost = event("webglcontextlost");
      loss.loseContext();
      await lost;
      check(/context lost/.test(host.dataset.loss), "Loss reported to host");
      const restored = event("webglcontextrestored");
      loss.restoreContext();
      await restored;
      compare(1, 1, oracle(1, 1, 0, cutaway, false));
    }
    host.addEventListener("end-test", () => {
      view.dispose();
      view.dispose();
      view.draw(image, position, 0, display);
      delete host.dataset.camera;
      canvas.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp" }));
    }, { once: true });
    return { fallback: false, rays, restored: !!loss };
  });

  if (stats.fallback) {
    console.log("No WebGL2 context. Octant camera and slice fallback passed. GPU rays skipped.");
    return;
  }
  const host = page.locator("#volume-test");
  const canvas = host.locator("canvas");
  await canvas.click({ position: { x: 71, y: 30 } });
  assert.deepEqual(JSON.parse(await host.getAttribute("data-pick")), { space: "storedVoxel", xyz: [1, 1, 3] });
  await canvas.press("ArrowRight");
  assert.equal(JSON.parse(await host.getAttribute("data-camera")).yaw, 5);
  await host.dispatchEvent("end-test");
  assert.equal(await canvas.count(), 0);
  assert.equal(await host.getAttribute("data-camera"), null);
  await host.evaluate(element => element.remove());
  console.log("WebGL2 volume passed " + stats.rays + " analytical rays, picking, limits and teardown." +
    (stats.restored ? " Context restored." : " Context loss extension unavailable."));
}
