// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { verifyTextureUpload } from "./verify-texture-upload.mjs";
import { verifyTint } from "./verify-tint.mjs";
import { verifyVolumeCamera } from "./verify-volume-camera.mjs";
import { verifyVolumeFailures, verifyVolumeStartup } from "./verify-volume-failures.mjs";

async function verifyEmbeddedFocus(page) {
  await page.evaluate(async () => {
    const { createViewer } = await import("/viewer/index.mjs");
    const { createScalarImage } = await import("/geometry/index.mjs");
    const shell = document.body.appendChild(document.createElement("div"));
    const root = shell.attachShadow({ mode: "closed" });
    const styles = new CSSStyleSheet();
    styles.replaceSync("canvas { max-width: 96px; margin: auto; }");
    root.adoptedStyleSheets = [styles];
    const host = root.appendChild(document.createElement("div"));
    host.style.width = "120px";
    const viewer = createViewer(host);
    const active = canvas => {
      if (!canvas || root.activeElement !== canvas || document.activeElement !== shell) {
        throw new Error("Lost the focused panel in the host shadow root");
      }
    };
    try {
      await viewer.load(createScalarImage({ dimensions: [3,3,3],
        affineMM: [[1,0,0,0],[0,1,0,0],[0,0,1,0]], read: () => 1 }));
      const slice = host.querySelector('[data-plane="coronal"]');
      slice.focus();
      await viewer.setVolume("only");
      const canvas = host.querySelector(".brainbrowser-volume canvas");
      // A host-wide canvas cap used to shrink the auto-height panel on
      // every observer callback until the volume was only one pixel high.
      for (const width of [120, 81, 241]) {
        host.style.width = width + "px";
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        active(canvas);
        if (canvas.clientWidth !== width || Math.abs(canvas.clientHeight - width / 2) > 0.5) {
          throw Error("3D canvas does not fill the panel at width " + width);
        }
      }
      const before = viewer.display;
      try {
        viewer.setDisplay({ layout: "lightbox", lightbox: { ...before.lightbox, first: 3 } });
        throw new Error("Accepted an out-of-bounds Lightbox slice while slices were hidden");
      } catch (error) {
        if (!(error instanceof RangeError) || viewer.display !== before) throw error;
      }
      await viewer.setVolume("off");
      active(slice);
      viewer.setDisplay({ layout: "lightbox", lightbox: { plane: "axial", first: 0, step: 1, count: 3 } });
      slice.dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true }));
      active(host.querySelector('[data-slice="2"]'));
      viewer.setDisplay({ layout: "axial" });
      active(host.querySelector("canvas"));
    } finally {
      viewer.dispose();
      shell.remove();
    }
  });
}

async function verifyFocus(page) {
  await page.evaluate(async () => {
    const { createViewer } = await import("/viewer/index.mjs");
    const { createNiftiGeometry } = await import("/geometry/index.mjs");
    const host = document.body.appendChild(document.createElement("div"));
    host.id = "volume-focus";
    host.style.width = "151px";
    const viewer = createViewer(host);
    const exit = host.appendChild(document.createElement("input"));
    await viewer.load(createNiftiGeometry({
      type: "nifti", data: new Uint8Array(27).fill(1),
      header: { nifti: { dimensions: [3, 3, 3], xyztUnits: 2, qform: { code: 0, qfac: 1 },
        sform: { code: 1, matrix: [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0]] }
      } }
    }));
    host.querySelector(".brainbrowser-volume").style.height = "151px";
    exit.focus();
    window.focusTest = { host, viewer };
  });
  const host = page.locator("#volume-focus");
  const volume = host.getByRole("application", { name: "3D volume" });
  const mode = next => page.evaluate(next => window.focusTest.viewer.setVolume(next, {
    camera: { yaw: 0, pitch: 0, zoom: 1 }
  }), next);
  try {
    assert.equal(await mode("alongside"), true);
    assert.equal(await host.locator("input:focus").count(), 1, "never take host focus");
    const plane = host.locator('[data-plane="coronal"]');
    // The linked grid must accept a selection before it is published.
    // The same pick can proceed in 3D alone, even before the slice returns.
    await plane.dispatchEvent("contextlost");
    await volume.press("Enter");
    await volume.press("Enter");
    assert.deepEqual(await page.evaluate(() => focusTest.viewer.selection.storedVoxel), [1, 1, 1]);
    assert.equal(await host.locator(".brainbrowser-volume [role=status]").textContent(),
      "Selection unchanged. Retry after the slices return.");
    assert.equal(await volume.evaluate(c => c.matches(":focus")), true);
    await plane.focus();
    await mode("only");
    assert.equal(await host.getByRole("application").count(), 1);
    assert.equal(await volume.evaluate(c => c.matches(":focus")), true);
    await page.keyboard.press("Enter");
    await page.keyboard.press("Enter");
    assert.deepEqual(await page.evaluate(() => focusTest.viewer.selection.storedVoxel), [1, 0, 1]);
    assert.match(await volume.getAttribute("aria-description"), /Stored voxel 1, 0, 1/);
    await plane.dispatchEvent("contextrestored");
    await page.keyboard.press("Space");
    await page.keyboard.press("Tab");
    assert.equal(await host.locator("input:focus").count(), 1);
    await page.keyboard.press("Shift+Tab");
    assert.equal(await volume.evaluate(c => c.matches(":focus")), true);
    assert.match(await volume.getAttribute("aria-description"), /Arrow keys rotate/);
    await mode("off");
    assert.equal(await plane.evaluate(c => c.matches(":focus")), true);
    assert.match(await plane.getAttribute("aria-description"), /Stored voxel 1, 0, 1/);
    await mode("only");
    if (await volume.evaluate(c => {
      const loss = c.getContext("webgl2").getExtension("WEBGL_lose_context");
      loss?.loseContext();
      return !!loss;
    })) {
      await volume.waitFor({ state: "detached", timeout: 5000 });
      assert.equal(await plane.evaluate(c => c.matches(":focus")), true, "focus survives GPU fallback");
    }
  } finally {
    await page.evaluate(() => {
      window.focusTest.viewer.dispose();
      window.focusTest.host.remove();
      delete window.focusTest;
    });
  }
}

// Run on a blank page served under the same origin as the compiled modules.
// If a machine has no WebGL2 context, require the explicit slice fallback.
export async function verifyVolume3d(page) {
  const scaleOne = await page.evaluate(() => devicePixelRatio === 1);
  if (scaleOne) await verifyVolumeStartup(page);
  const stats = await page.evaluate(async () => {
    const { createNiftiGeometry, createScalarImage } = await import("/geometry/index.mjs");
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

    let view, rejectPick;
    try {
      view = createVolumeView(host,
        point => {
          if (rejectPick) throw rejectPick;
          host.dataset.pick = JSON.stringify(point);
        },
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
    const slabs = matrix => createNiftiGeometry({
      type: "nifti", data, header: { time: { space_length: 2 }, nifti: {
        dimensions: [5, 5, 5], xyztUnits: 2, qform: { code: 0, qfac: 1 },
        sform: { code: 1, matrix }
      } }
    });
    const image = slabs([[0, -1, 0, 12], [1, 0, 0, -13], [0, 0, 1, 21]]);

    // A standalone host can throw the same message as a recovering
    // slice. Its own error must still reach the browser unchanged.
    view.draw(image, position, 0, display);
    rejectPick = new Error("Canvas 2D unavailable");
    let reported = false;
    function observe(event) {
      if (event.error !== rejectPick) return;
      event.preventDefault();
      reported = true;
    }
    window.addEventListener("error", observe);
    try {
      for (let i = 0; i < 2; i++) canvas.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
      check(reported && !host.dataset.loss, "The host's pick error must remain visible");
    } finally {
      window.removeEventListener("error", observe);
      rejectPick = undefined;
    }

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
    function compare(x, z, expected, span = 5) {
      const i = Math.floor((0.5 + x / span) * canvas.width);
      const j = Math.floor((0.5 + z / span) * canvas.height);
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

    // The same two slabs, now with R = x + 0.75*z relative to the centre.
    // At (x,z) = (-1,2) native slices say left, world planes say right.
    // The RAS-voxel signs must follow the reflected and permuted storage.
    const shear = slabs([[0, -1, 0.75, 10.5], [1, 0, 0, -13], [0, 0, 1, 21]]);
    const native = { ...display, cutawaySpace: "rasVoxel",
      camera: { yaw: 0, pitch: 0, zoom: Math.hypot(8.75, 5, 5) / 10.1 } };
    for (const reversed of [false, true]) {
      const camera = { ...native.camera, yaw: reversed ? 180 : 0 };
      for (const cutaway of octants) for (const cutawaySpace of ["rasVoxel", "worldMM"]) {
        view.draw(shear, position, 0, { ...display, camera, cutaway, cutawaySpace });
        for (const x of signs) for (const z of [-2, 2]) {
          const worldX = x + 0.75 * z;
          const shift = cutawaySpace === "rasVoxel" ? 0 : -0.75 * z;
          compare(reversed ? -worldX : worldX, z, oracle(x, z, 0, cutaway, reversed, shift), 10.1);
        }
      }
    }
    view.draw(shear, { space: "rasVoxel", xyz: [3.5, 2, 2] }, 1, { ...native, cutaway });
    compare(2.5, 2, oracle(1, 2, 1, cutaway, false, 1.5), 10.1);
    const ambiguous = slabs([[1, -1, 0, 0], [1, 1, 0, 0], [0, 0, 1, 0]]);
    view.draw(ambiguous, position, 0, { ...display, cutaway });
    for (const [source, cutawaySpace, reason] of [[ambiguous, "rasVoxel", /orientation/],
      [image, "storedVoxel", /cutaway space/]]) {
      let message;
      try { view.draw(source, position, 0, { ...display, cutaway, cutawaySpace }); }
      catch (error) { message = error.message; }
      check(reason.test(message), "Invalid cut planes must be refused");
    }
    host.addEventListener("native-test", () => {
      delete host.dataset.pick;
      view.draw(shear, position, 0, { ...native, cutaway: [-1, 1, 1] });
    }, { once: true });

    // An oblique basis with two shears. In camera coordinates one stored
    // step along i, j, k is respectively (2,0,0.5), (0,0,1.25), (0,1.5,-0.25)
    // mm. A ray through a marker therefore traverses exactly 1.25 mm of it.
    const across = [4/5, 3/5, 0], up = [-3/13, 4/13, 12/13], depth = [-36/65, 48/65, -5/13];
    const middle = [14, -20, 30];
    const matrix = middle.map((m, r) => {
      const a = 2 * across[r] + depth[r] / 2, b = 1.25 * depth[r], c = 1.5 * up[r] - depth[r] / 4;
      return [a, b, c, m - (6*a + 6*b + 6*c)];
    });
    const field = new Float32Array(13 ** 3);
    const put = (i, j, k, value) => { field[6 + i + 13 * (6 + j + 13 * (6 + k))] = value; };
    const markers = [];
    for (const x of signs) for (const y of signs) for (const z of signs) {
      // Same-sign R and A use the central j plane. Opposite signs require
      // the ±5 planes. All eight points are at least 2 mm from the cuts.
      const i = x === y ? 3*x : x, j = x === y ? 0 : 5*y, k = 3*z;
      const level = (5 + markers.length) / 12;
      put(i, j, k, level);
      markers.push({ i, k, level, corner: [x, y, z] });
    }
    put(0, 0, 0, 0.75);
    const oblique = createNiftiGeometry({
      type: "nifti", data: field, header: { time: { space_length: 1 }, nifti: {
        dimensions: [13, 13, 13], xyztUnits: 2, qform: { code: 0, qfac: 1 }, sform: { code: 1, matrix }
      } }
    });
    const span = 25.25;
    const zoom = Math.hypot(...matrix.map(([a,b,c]) => 13 * (Math.abs(a) + Math.abs(b) + Math.abs(c)))) / span;
    const yaw = 180 * Math.atan2(3, 4) / Math.PI, pitch = 180 * Math.atan2(5, 12) / Math.PI;
    const rotated = { yaw: yaw + 180, pitch: -pitch, zoom };
    const at = xyz => ({ space: "worldMM", xyz });
    const emit = (level, mm) => Math.round(255 * level * (1 - Math.exp(-level * level * mm)));

    // A ray parallel to a cut plane must keep the entire 1 mm marker
    // when it lies on that plane. Check both signs and both nearby sides.
    function parallel(i, affineMM, camera, cutawaySpace, column, boundary, raySpan) {
      const marker = createScalarImage({ dimensions: [5, 5, 5], affineMM,
        read: n => Number(n === i + 5 * (3 + 5 * 2)) });
      for (const side of signs) for (const delta of [0, -1e-6, 1e-6]) {
        view.draw(marker, { space: "storedVoxel", xyz: [boundary + delta, 2, 1] }, 0,
          { ...display, camera, cutawaySpace, cutaway: [side, 1, 1] });
        compare(column, 0, delta * side < 0 ? 0 : emit(1, 1), raySpan);
      }
    }
    const halfPixel = canvas.width % 2 ? 0 : 0.5;
    // The rotated ray travels along j. Float32 matrix multiplication
    // leaves a spurious i component of opposite signs for these spacings.
    for (const step of [1, 1.25]) {
      const raySpan = canvas.width / 16;
      const camera = { yaw, pitch: 0, zoom: Math.hypot(4*step + 3, 3*step + 4, 5) / raySpan };
      parallel(2, [[0.8*step, -0.6, 0, 0], [0.6*step, 0.8, 0, 0], [0, 0, 1, 0]],
        camera, "rasVoxel", 0, 2 + halfPixel / (16*step), raySpan);
    }
    // At 41 pixels/mm the rounded pixel size times 41 falls short of 1.
    for (const space of ["worldMM", "rasVoxel"]) {
      const raySpan = canvas.width / (41 + halfPixel);
      parallel(3, [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0]],
        { yaw: 0, pitch: 0, zoom: Math.sqrt(75) / raySpan }, space, 1, 3, raySpan);
    }
    for (const reversed of [false, true]) {
      const camera = reversed ? rotated : { yaw, pitch, zoom };
      for (const cutaway of [null, ...octants]) {
        view.draw(oblique, at(middle), 0, { ...display, camera, cutaway });
        for (const { i, k, level, corner } of markers) {
          const removed = cutaway && corner.join() === cutaway.join();
          compare((reversed ? -2 : 2) * i, 1.5 * k, removed ? 0 : emit(level, 1.25), span);
        }
      }
    }
    // Move the A plane from -20 to -23 mm. The point at (4.16,-2.22,6.65)
    // relative to the centre now survives, its opposite-Z neighbour does not.
    const shifted = at([14, -23, 30]);
    for (const { i, k, level, corner } of markers.filter(m => m.i === 1)) {
      view.draw(oblique, shifted, 0, { ...display, camera: rotated, cutaway: corner });
      compare(-2 * i, 1.5 * k, k > 0 ? emit(level, 1.25) : 0, span);
    }
    // Solve the triangular system above for each cardinal ray direction.
    // At these small lateral offsets the ray enters and leaves the centre
    // voxel via the same pair of faces. Its chord is 1/max |stored velocity|.
    // Use exactly 1/8 mm per pixel, even when two pixels straddle the centre.
    const extent = canvas.width / 8;
    for (const [axis, ray, yaw, pitch] of [[0,1,0,0], [1,2,0,90], [2,0,90,0]]) {
      const di = across[ray] / 2, dk = up[ray] / 1.5;
      const dj = (depth[ray] - 0.5 * di + 0.25 * dk) / 1.25;
      const chord = 1 / Math.max(Math.abs(di), Math.abs(dj), Math.abs(dk));
      const camera = { yaw, pitch, zoom: zoom * span / extent };
      for (const column of [0, 1]) {
        const offset = (column + (canvas.width % 2 ? 0 : 0.5)) / 8;
        for (const side of signs) for (const delta of [0, -0.000001, 0.000001]) {
          const crosshair = at(middle.map((m, r) => m + (r === axis ? offset + delta : -3)));
          const cutaway = middle.map((_, r) => r === axis ? side : 1);
          view.draw(oblique, crosshair, 0, { ...display, camera, cutaway });
          compare(axis === 0 ? offset : 0, axis === 0 ? 0 : offset,
            delta * side < 0 ? 0 : emit(0.75, chord), extent);
        }
      }
    }
    host.addEventListener("oblique-test", () => {
      delete host.dataset.pick;
      view.draw(oblique, at(middle), 0, { ...display, camera: rotated, cutaway: [1, -1, 1] });
    }, { once: true });

    let samples = 0;
    function rejectDraw(message, ...args) {
      let reason;
      try {
        view.draw(...args);
      } catch (error) {
        reason = error.message;
      }
      check(message.test(reason), "Expected refusal, got " + reason);
      check(!canvas.hasAttribute("aria-description"), "Refusal cleared stale measurements");
      let exported = false;
      try { view.captureCanvas(); exported = true; } catch { /* No published frame. */ }
      check(!exported, "A refused frame cannot be exported");
    }
    for (const camera of [{ yaw: NaN }, { pitch: 91 }, { zoom: 0 }]) {
      rejectDraw(/camera/, image, position, 0, { ...display, camera: { ...display.camera, ...camera } });
    }
    rejectDraw(/octant/, image, position, 0, { ...display, cutaway: [1, 0, -1] });
    rejectDraw(/colour map/, image, position, 0, display, "unknown");
    rejectDraw(/outside image/, image, position, image.frames, display);
    // These transforms are finite doubles. In float32 one overflows the
    // face projection scale and the other has no resolvable direction.
    for (const d of [2e-37, 2e12]) {
      const extreme = createScalarImage({ dimensions: [5,5,5],
        affineMM: [[d,0,0,0],[0,d,0,0],[0,0,d,0]], read() { samples++; return 1; } });
      rejectDraw(/float32 display/, extreme, position, 0, display);
    }
    // Almost parallel to X and looking down the shortest dimension.
    // The X crossing overflows even though the camera basis and scale fit.
    const thin = createScalarImage({ dimensions: [5,5,5],
      affineMM: [[1e-15,0,0,0],[0,1e-15,0,0],[0,0,1e-26,0]], read() { samples++; return 1; } });
    rejectDraw(/float32 display/, thin, position, 0, { ...display,
      camera: { yaw: 6e-12, pitch: 90 - 6e-12, zoom: 1 } });
    check(samples === 0, "Projection checked before reading the volume");
    rejectDraw(/finite float32/, { ...image, sample: () => NaN }, position, 0, display);
    function reject(dimensions, message) {
      rejectDraw(message, { ...image, dimensions, sample() { samples++; return null; } }, position, 0, display);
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
    assert.notEqual(process.env.BB_REQUIRE_WEBGL2, "1", "Expected a WebGL2 context for the analytical ray checks");
    console.log("No WebGL2 context. Octant camera and slice fallback passed. GPU rays skipped.");
    return;
  }
  const host = page.locator("#volume-test");
  const canvas = host.getByRole("application", { name: "3D volume" });
  const status = host.getByRole("status");
  await canvas.focus();
  assert.match(await canvas.getAttribute("aria-description"), /Cutaway right anterior superior/);
  // An embedding's browser and editor shortcuts must still work.
  assert.equal(await canvas.evaluate(c => [
    new KeyboardEvent("keydown", { key: "ArrowRight", altKey: true, cancelable: true }),
    new KeyboardEvent("keydown", { key: "+", ctrlKey: true, cancelable: true }),
    new WheelEvent("wheel", { deltaY: 40, ctrlKey: true, cancelable: true })
  ].every(event => c.dispatchEvent(event))), true);
  assert.equal(await host.getAttribute("data-camera"), null);
  await page.keyboard.press("Space");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Home");
  await page.keyboard.press("Escape");
  assert.equal(await host.getAttribute("data-pick"), null);
  assert.match(await status.textContent(), /Arrow keys rotate/);
  await page.keyboard.press("Enter");
  assert.match(await status.textContent(), /Arrow keys move one pixel/);
  for (const key of ["Shift+ArrowRight", "Shift+ArrowRight", "Shift+ArrowUp", "Shift+ArrowUp"]) {
    await page.keyboard.press(key);
  }
  const ring = await host.locator('[aria-hidden="true"]').boundingBox();
  const box = await canvas.boundingBox();
  assert.ok(Math.abs(ring.x + ring.width / 2 - box.x - 71) < 1);
  assert.ok(Math.abs(ring.y + ring.height / 2 - box.y - 30) < 1);
  await page.keyboard.press("Space");
  assert.deepEqual(JSON.parse(await host.getAttribute("data-pick")), { space: "storedVoxel", xyz: [1, 1, 3] });
  assert.equal(await status.textContent(), "Stored voxel 1, 1, 3. Frame 0. Value 0.75.");
  await host.evaluate(h => { delete h.dataset.pick; });
  await canvas.click({ position: { x: 71, y: 30 } });
  assert.deepEqual(JSON.parse(await host.getAttribute("data-pick")), { space: "storedVoxel", xyz: [1, 1, 3] });
  await canvas.press("ArrowRight");
  assert.equal(JSON.parse(await host.getAttribute("data-camera")).yaw, 5);
  assert.match(await status.textContent(), /Yaw 5 degrees/);
  await host.dispatchEvent("native-test");
  assert.match(await canvas.getAttribute("aria-description"), /Native slice cutaway left anterior superior/);
  await canvas.click({ position: { x: 55, y: 30 } });
  assert.deepEqual(JSON.parse(await host.getAttribute("data-pick")), { space: "storedVoxel", xyz: [1, 3, 4] });
  await host.dispatchEvent("oblique-test");
  // The clipped oblique landmark lies 8 CSS pixels left and 18 up.
  await canvas.press("Enter");
  for (const key of ["Shift+ArrowLeft", "Shift+ArrowUp", "Shift+ArrowUp"]) await page.keyboard.press(key);
  const pixels = await canvas.evaluate(c => Math.round(2 * c.width / c.clientWidth));
  for (let n = 0; n < pixels; n++) {
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowDown");
  }
  await page.keyboard.press("Enter");
  assert.equal(await host.getAttribute("data-pick"), null);
  assert.equal(await status.textContent(), "No visible sample.");
  await canvas.click({ position: { x: 42, y: 32 } });
  assert.equal(await host.getAttribute("data-pick"), null, "Clipped landmark is unpickable");
  await canvas.click({ position: { x: 58, y: 32 } });
  assert.deepEqual(JSON.parse(await host.getAttribute("data-pick")), { space: "storedVoxel", xyz: [5, 11, 9] });
  await host.dispatchEvent("end-test");
  assert.equal(await canvas.count(), 0);
  assert.equal(await host.evaluate(h => h.childElementCount), 0);
  assert.equal(await host.getAttribute("data-camera"), null);
  await host.evaluate(element => element.remove());
  await verifyFocus(page);
  await verifyEmbeddedFocus(page);
  await verifyVolumeCamera(page);
  await verifyTint(page);
  if (scaleOne) {
    await verifyVolumeFailures(page);
    await verifyTextureUpload(page);
  }
  console.log("WebGL2 volume passed " + stats.rays + " analytical rays, pointer and keyboard picks, focus, limits and teardown." +
    (stats.restored ? " Context restored." : " Context loss extension unavailable."));
}
