// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";

// Host integration only. OrbitControls owns the input handlers and the host
// projects its own camera rays into the adapter's indexed surface.
export async function verifySurfaceControls(page, mode) {
  const host = await page.evaluateHandle(async mode => {
    const THREE = await import("/surface-test/three.module.js");
    const { OrbitControls } = await import("/surface-test/controls/OrbitControls.js");
    const { createSurface } = await import("/viewer/surface.mjs");
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 256;
    canvas.style.position = "fixed";
    canvas.style.left = canvas.style.top = "0";
    const context = mode === "cpu" ? null : canvas.getContext("webgl2", { antialias: false });
    if (mode === "required" && !context) throw new Error("Expected WebGL2 for OrbitControls projection pixels");
    const renderer = context && new THREE.WebGLRenderer({ canvas, context });
    document.body.appendChild(canvas);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(30, 1, 1, 1000);
    camera.position.z = 500;
    const surface = createSurface(THREE, {
      vertices: new Float32Array([-40,-24,0, 48,-24,0, 0,40,0]),
      indices: new Uint16Array([0,1,2])
    });
    surface.setScalars([11,22,33], () => [1,0,0]);
    surface.object.position.set(12, 0, 40);
    scene.add(surface.object, new THREE.AmbientLight(0xffffff, Math.PI));

    let controls = new OrbitControls(camera, canvas);
    let pick, wheels = 0;
    canvas.addEventListener("wheel", () => wheels++, { passive: true });
    canvas.addEventListener("click", event => {
      const ray = new THREE.Raycaster();
      ray.setFromCamera({ x: event.offsetX / 128 - 1, y: 1 - event.offsetY / 128 }, camera);
      const hit = surface.pick(ray.intersectObject(surface.object));
      pick = hit && [hit.index, hit.scalar, ...hit.point];
    });
    return {
      get wheels() { return wheels; },
      get pick() { return pick; },
      project() {
        scene.updateMatrixWorld();
        camera.updateMatrixWorld();
        // Inside the face, near vertex 1 and clear of subpixel edge rules.
        const point = surface.object.localToWorld(new THREE.Vector3(32, -16, 0)).project(camera);
        const x = Math.round(128 * (1 + point.x)), y = Math.round(128 * (1 - point.y));
        if (renderer) {
          renderer.render(scene, camera);
          const rgba = new Uint8Array(4);
          context.readPixels(x, 255 - y, 1, 1, context.RGBA, context.UNSIGNED_BYTE, rgba);
          if (rgba[0] < 250 || rgba[1] || rgba[2]) throw new Error("Projected surface pixel " + rgba);
        }
        pick = null;
        return { x, y, distance: controls.getDistance(), target: controls.target.length(),
          angle: controls.getAzimuthalAngle() };
      },
      reset() { controls.reset(); },
      disconnect() { controls.dispose(); },
      remount() { controls = new OrbitControls(camera, canvas); },
      dispose() {
        controls.dispose();
        surface.dispose();
        renderer?.dispose();
        renderer?.forceContextLoss();
        canvas.remove();
      }
    };
  }, mode);
  async function checkPick() {
    const state = await host.evaluate(h => h.project());
    await page.mouse.click(state.x, state.y);
    assert.deepEqual(await host.evaluate(h => h.pick), [1, 22, 48, -24, 0], "Original vertex and scalar");
    return state;
  }
  async function drag(button = "left") {
    await page.mouse.move(128, 128);
    await page.mouse.down({ button });
    await page.mouse.move(148, 114, { steps: 4 });
    await page.mouse.up({ button });
  }
  async function zoom() {
    const count = await host.evaluate(h => h.wheels);
    await page.mouse.wheel(0, -120);
    // Wheel dispatch can follow the Playwright command, even after disposal.
    await page.waitForFunction(({ host, count }) => host.wheels > count, { host, count }, { timeout: 3000 });
  }
  try {
    const initial = await checkPick();
    await drag();
    const rotated = await checkPick();
    assert(rotated.angle < -0.1 && rotated.target === 0 && Math.abs(rotated.distance - 500) < 1e-6);
    assert(Math.abs(rotated.x - initial.x) > 5, "Orbit changes the landmark projection");
    await zoom();
    const zoomed = await checkPick();
    assert(zoomed.distance < rotated.distance && zoomed.x > rotated.x, "Wheel moves closer");
    await drag("right");
    const panned = await checkPick();
    assert(panned.target > 0 && panned.x > zoomed.x + 10 && panned.y < zoomed.y - 5, "Pan shifts target");
    await host.evaluate(h => h.reset());
    assert.deepEqual(await checkPick(), initial, "Reset restores camera and target");

    // Drop controls during a drag to exercise document as well as canvas listeners.
    await page.mouse.down();
    await host.evaluate(h => h.disconnect());
    await page.mouse.move(128, 128);
    await page.mouse.up();
    await drag();
    await zoom();
    assert.deepEqual(await checkPick(), initial, "Disposed controls ignore drag and wheel");
    await host.evaluate(h => h.remount());
    await drag();
    const remounted = await checkPick();
    assert.equal(remounted.x, rotated.x, "Remounted controls reproduce the rotation");
    assert.equal(remounted.y, rotated.y);
    console.log("Surface OrbitControls drag, zoom, pan, reset, picks and remount passed (" + mode + ")");
  } finally {
    await host.evaluate(h => h.dispose());
    await host.dispose();
  }
}
