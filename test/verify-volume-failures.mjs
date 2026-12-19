// SPDX-License-Identifier: AGPL-3.0-or-later
import { reportFixture } from "./report.mjs";

// The first import must finish between eviction of a displayed page and
// completion of its replacement. No browser or network timing assumptions.
export async function verifyVolumeStartup(page) {
  let intercepted = false;
  await page.route("**/viewer/volume3d.mjs", async route => {
    await page.evaluate(() => window.frameEvicted);
    intercepted = true;
    await route.continue();
  }, { times: 1 });
  await page.evaluate(async raw => {
    const { createViewer } = await import("/viewer/index.mjs");
    const host = document.body.appendChild(document.createElement("div"));
    const viewer = createViewer(host, { display: { layout: "axial", window: [0, 1400] } });
    const bytes = Uint8Array.from(raw), events = [];
    const evicted = Promise.withResolvers(), finish = Promise.withResolvers(), resume = Promise.withResolvers();
    window.frameEvicted = resume.promise;
    const cancelled = createViewer(host), edited = createViewer(host);
    try {
      // Both sessions commit slices, then wait on the same first import.
      // A later frame command must revoke only its own pending scene.
      const ref = { id: "startup", revision: "1" };
      await Promise.all([cancelled.load(bytes), edited.load(bytes)]);
      const state = { ...edited.capture(ref), volume: { mode: "only", settings: {
        camera: { yaw: 0, pitch: 0, zoom: 1 }, window: [0, 1400], cutaway: null
      } } };
      const failures = [];
      cancelled.on("error", event => events.push(event.stage));
      edited.on("error", event => failures.push(event.stage));
      const stale = cancelled.restore(ref, state).then(() => null, error => error.name);
      const restored = edited.restore(ref, state);
      await viewer.load({ size: bytes.length, async read(offset, length) {
        // Five 70-byte slots. Frame one's third page starts after eviction.
        if (offset === 772) { evicted.resolve(); await finish.promise; }
        return bytes.slice(offset, offset + length);
      } }, { mode: "paged", maxBytes: 422, chunkBytes: 70 });
      viewer.on("error", event => events.push(event.stage));
      viewer.on("selection", point => events.push(point.value));
      const slice = host.querySelector("canvas"), pixels = slice.toDataURL();
      slice.focus();
      const invalid = await viewer.setVolume("invalid").catch(error => error.name);
      if (invalid !== "RangeError" || slice.toDataURL() !== pixels) throw Error("Invalid mode disturbed the slice");
      const starting = viewer.setVolume("only");
      const seek = viewer.setFrame(1);
      await Promise.race([evicted.promise, seek]);
      await cancelled.setFrame(1);
      edited.setDisplay({ window: [0, 500] });
      resume.resolve();
      await restored;
      if (await stale !== "AbortError" || cancelled.volumeMode !== "off" || cancelled.selection.value !== 1232) {
        throw Error("A cancelled restore changed the new frame's volume mode");
      }
      const scene = edited.capture(ref).volume;
      if (scene ? scene.settings.window.join() !== "0,500" : failures.join() !== "volume") {
        throw Error("3D startup lost a window edit without reporting a fallback");
      }
      failures.length = 0;
      // The restore selection is synchronous. An explicit mode change by
      // its subscriber must take precedence over the saved camera.
      edited.on("selection", point => { if (point.origin === "restore") void edited.setVolume("off"); });
      await edited.restore(ref, state);
      if (edited.volumeMode !== "off" || failures.length) throw Error("A restore overrode an explicit switch to slices");
      if (viewer.selection.frame !== 0 || await starting || events.length ||
          viewer.volumeMode !== "off" || document.activeElement !== slice || slice.toDataURL() !== pixels ||
          viewer.selection.value !== 232 || host.querySelector(".brainbrowser-volume canvas")) {
        throw Error("Nonresident 3D startup replaced the visible frame");
      }
      finish.resolve();
      await seek;
      if (events.join() !== "1232" || viewer.selection.value !== 1232 || slice.toDataURL() === pixels) {
        throw Error("3D startup interrupted the pending frame");
      }
    } finally {
      resume.resolve();
      finish.resolve();
      delete window.frameEvicted;
      viewer.dispose();
      cancelled.dispose();
      edited.dispose();
      host.remove();
    }
  }, Array.from(reportFixture()));
  if (!intercepted) throw Error("Expected an uncached 3D module request during the seek");
}

// Fail one WebGL operation at a time on a real context. Keep the same viewer
// so a leaked panel, stale frame or unusable retry affects the next attempt.
export async function verifyVolumeFailures(page) {
  await page.evaluate(async () => {
    const { createViewer } = await import("/viewer/index.mjs");
    const { createScalarImage } = await import("/geometry/index.mjs");
    const host = document.body.appendChild(document.createElement("div"));
    host.style.width = "96px";
    const viewer = createViewer(host);
    const errors = [];
    viewer.on("error", event => errors.push(event));
    const canvas = HTMLCanvasElement.prototype;
    const getContext = canvas.getContext;
    const live = new Set();
    let fault, onRead, attempts = 0;
    canvas.getContext = function(type, options) {
      if (type !== "webgl2") return getContext.call(this, type, options);
      attempts++;
      if (fault === "cancel during creation") {
        // The host can switch back to slices while handling a synchronous
        // context creation failure. Do not report a second, stale error.
        void viewer.setVolume("off");
        return null;
      }
      if (fault === "context") return null;
      const gl = getContext.call(this, type, options);
      let textures = 0;
      for (const kind of ["Program", "Shader", "Texture"]) {
        const create = gl["create" + kind].bind(gl), remove = gl["delete" + kind].bind(gl);
        gl["create" + kind] = (...args) => {
          if (fault === kind && (kind !== "Shader" || args[0] === gl.FRAGMENT_SHADER)) return null;
          if (kind === "Texture" && ++textures === 2 && fault === "tint allocation") return null;
          const item = create(...args);
          if (item) live.add(item);
          return item;
        };
        gl["delete" + kind] = item => { live.delete(item); remove(item); };
      }
      const source = gl.shaderSource.bind(gl);
      gl.shaderSource = (shader, text) => {
        if (gl.getShaderParameter(shader, gl.SHADER_TYPE) === gl.FRAGMENT_SHADER) {
          if (fault === "compile") text = "invalid";
          // A valid shader with no matching vertex output must fail at link.
          if (fault === "link") text = "#version 300 es\nin highp vec4 absent; out highp vec4 c; void main(){c=absent;}";
        }
        source(shader, text);
      };
      const upload = gl.texImage3D.bind(gl);
      gl.texImage3D = (...args) => {
        if (fault === "upload" || (fault === "tint upload" && args[2] === gl.R8)) args[3] = -1; // INVALID_VALUE
        upload(...args);
      };
      // These commands fail through the GL error flag, without throwing.
      const draw = gl.drawArrays.bind(gl), read = gl.readPixels.bind(gl);
      gl.drawArrays = (mode, first, count) => draw(mode, first, fault === "draw" ? -1 : count);
      gl.readPixels = (x, y, width, ...rest) => read(x, y, fault === "pick" ? -1 : width, ...rest);
      return gl;
    };
    try {
      const scan = createScalarImage({ dimensions: [3,3,3], frames: 2,
        affineMM: [[1,0,0,0],[0,1,0,0],[0,0,1,0]], read(i) { onRead?.(i); return i; } });
      await viewer.load(scan);
      viewer.setDisplay({ layout: "axial", window: [0,54] });
      const slice = host.querySelector('[data-plane="axial"]');
      const first = slice.toDataURL();
      await viewer.setFrame(1);
      const second = slice.toDataURL();
      if (first === second) throw Error("Fixture must distinguish the two frames");
      await viewer.setFrame(0);
      slice.focus();
      const pending = viewer.setVolume("only");
      await viewer.setVolume("off");
      if (await pending || attempts || errors.length || document.activeElement !== slice || slice.toDataURL() !== first) {
        throw Error("Cancelled startup requested WebGL or replaced the active slice");
      }
      fault = "cancel during creation";
      if (await viewer.setVolume("only") || attempts !== 1 || errors.length || viewer.volumeMode !== "off" ||
          host.querySelector(".brainbrowser-volume canvas") || document.activeElement !== slice ||
          slice.toDataURL() !== first) {
        throw Error("A superseded context failure changed the current slice or reported an error");
      }
      function fallback(message, frame, tinted) {
        const [error] = errors;
        if (errors.length !== 1 || error.stage !== "volume" || !message.test(error.cause.message)) {
          throw Error(fault + " failure reported as " + error?.cause);
        }
        errors.length = 0;
        if (live.size || host.querySelector(".brainbrowser-volume canvas") || viewer.volumeMode !== "off" ||
            document.activeElement !== slice || !slice.clientWidth || viewer.selection.frame !== frame ||
            viewer.selection.value !== 13 + 27 * frame || slice.toDataURL() !== (tinted ?? (frame ? second : first)) ||
            (tinted && viewer.selection.overlay?.value !== 15 + 27 * frame)) {
          throw Error(fault + " failure leaked graphics or lost the active slice");
        }
      }
      for (const [kind, message] of [
        ["context", /WebGL2 is unavailable/], ["Program", /allocate.*program/],
        ["Shader", /allocate.*shader/], ["compile", /compile volume/], ["link", /link volume/],
        ["Texture", /allocate.*texture/], ["upload", /upload.*texture/]
      ]) {
        fault = kind;
        if (await viewer.setVolume("only")) throw Error("Missed " + kind + " failure");
        fallback(message, 0);
      }
      fault = null;
      if (!await viewer.setVolume("only")) throw Error("Failed to retry 3D");
      fault = "upload";
      await viewer.setFrame(1);
      fallback(/upload.*texture/, 1);

      // Keep frame one's canvas alive, then refuse the draw of frame zero.
      // A successful upload alone cannot authorize the new readout or PNG.
      fault = null;
      if (!await viewer.setVolume("only")) throw Error("Failed to restore the second frame");
      const stale = host.querySelector(".brainbrowser-volume canvas");
      fault = "draw";
      await viewer.setFrame(0);
      fallback(/draw/i, 0);
      if (stale.hasAttribute("aria-description")) throw Error("A failed draw retained the new measurement");
      for (const operation of ["camera", "pick", "export", "resize"]) {
        fault = null;
        if (!await viewer.setVolume("only")) throw Error("Retry failed before " + operation);
        const panel = host.querySelector(".brainbrowser-volume canvas");
        const key = key => panel.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
        fault = operation === "pick" ? "pick" : "draw";
        if (operation === "pick") {
          key("Enter");
          key("Enter");
        } else if (operation === "camera") key("ArrowRight");
        else if (operation === "resize") {
          panel.parentElement.style.width = "72px";
          for (let i = 0; i < 5 && !errors.length; i++) await new Promise(requestAnimationFrame);
        } else {
          const exported = await viewer.exportPNG({ panels: "visible" }).then(() => true, () => false);
          if (exported) throw Error("Exported pixels after a failed volume redraw");
        }
        fallback(operation === "pick" ? /pick/i : /draw/i, 0);
      }
      fault = null;
      await viewer.setFrame(1);

      // The base centre [1,1,1] maps to [2,1,1] in the translated mask.
      const image = createScalarImage({ dimensions: [3,3,3], frames: 2,
        affineMM: [[1,0,0,-1],[0,1,0,0],[0,0,1,0]], read: i => i % 27 === 14 ? i + 1 : 0 });
      viewer.setOverlay({ image, source: { id: "mask", revision: "1" }, registration: "same-world",
        style: { kind: "labels", color: [255,0,0] }, frame: "linked", opacity: 1, volume: "tint" });
      const tintedSecond = slice.toDataURL();
      await viewer.setFrame(0);
      const tintedFirst = slice.toDataURL();
      if (tintedFirst === first || tintedSecond === second) throw Error("Fixture must show its registered layer");
      fault = "tint allocation";
      if (await viewer.setVolume("only")) throw Error("Missed registered texture allocation failure");
      fallback(/allocate the registered/, 0, tintedFirst);
      fault = null;
      if (!await viewer.setVolume("only")) throw Error("Registered texture allocation retry failed");
      fault = "tint upload";
      await viewer.setFrame(1);
      fallback(/upload.*texture/, 1, tintedSecond);
      fault = null;
      if (!await viewer.setVolume("only") || viewer.selection.overlay.value !== 42) throw Error("Lost tint on retry");
      const png = await createImageBitmap(await viewer.exportPNG({ panels: "visible" }));
      const ctx = document.createElement("canvas").getContext("2d");
      ctx.drawImage(png, png.width >> 1, png.height >> 1, 1, 1, 0, 0, 1, 1);
      png.close();
      const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
      if (r <= g || g !== b) throw Error("Retry exported the base without the red mask");
      await viewer.setVolume("off");
      if (live.size || errors.length || document.activeElement !== slice) throw Error("Incomplete retry cleanup");

      // Leaving 3D must repaint the hidden frame before returning keyboard
      // focus. A host focus listener can synchronously inspect the canvas.
      viewer.setOverlay(null);
      await viewer.setFrame(0);
      if (!await viewer.setVolume("only")) throw Error("Cannot hide the first frame");
      await viewer.setFrame(1);
      const panel = host.querySelector(".brainbrowser-volume canvas");
      let focusedPixels;
      slice.addEventListener("focus", () => { focusedPixels = slice.toDataURL(); }, { once: true });
      onRead = () => { throw Error("slice decoder failed"); };
      const failed = await viewer.setVolume("off").then(() => false, e => e.message === "slice decoder failed");
      if (!failed || viewer.volumeMode !== "only" || document.activeElement !== panel ||
          focusedPixels || viewer.selection.value !== 40 || errors.length) {
        throw Error("An interrupted exit exposed the hidden frame");
      }
      onRead = undefined;
      await viewer.setVolume("off");
      if (focusedPixels !== second || live.size) throw Error("Focus returned before the current slices");

      // The host may move the cursor while the borrowed decoder fills the
      // texture or reads the centre a second time to describe the scene.
      if (!await viewer.setVolume("only", { cutaway: [1,1,1] })) throw Error("Cannot test nested edits");
      for (const stage of ["texture", "readout"]) {
        await viewer.setFrame(0);
        viewer.setPosition({ space: "storedVoxel", xyz: [1,1,1] });
        let reads = 0;
        onRead = i => {
          if (stage === "texture" ? i === 27 : i === 40 && ++reads === 2) {
            onRead = undefined;
            viewer.setPosition({ space: "storedVoxel", xyz: [0,0,0] });
          }
        };
        await viewer.setFrame(1);
        const volume = host.querySelector(".brainbrowser-volume canvas");
        if (onRead || viewer.selection.value !== 27 ||
            !volume.getAttribute("aria-description").includes("Frame 1. Value 27.")) {
          throw Error("Superseded cursor during " + stage);
        }
        const current = volume.toDataURL();
        viewer.setPosition({ space: "storedVoxel", xyz: [1,1,1] });
        if (volume.toDataURL() === current) throw Error("Cutaway must distinguish the two cursor positions");
        viewer.setPosition({ space: "storedVoxel", xyz: [0,0,0] });
        if (volume.toDataURL() !== current) throw Error("Superseded pixels during " + stage);
      }

      // A failed graphics device cannot be kept as a backup if 2D also
      // fails. Revoke reads and export, then prove the same mount can reload.
      onRead = () => { throw Error("slice decoder failed"); };
      fault = "draw";
      const exported = () => viewer.exportPNG({ panels: "visible" }).then(() => true, () => false);
      if (await exported() || await exported() || viewer.selection || viewer.image || live.size ||
          host.querySelector("canvas") || errors.length !== 1 || errors[0].stage !== "load" ||
          errors[0].cause.message !== "slice decoder failed") throw Error("Exportable stale slices after dual failure");
      fault = onRead = undefined;
      if ((await viewer.load(scan)).value !== 13) throw Error("Cannot reload after dual failure");
      errors.length = 0;
      if (!await viewer.setVolume("only")) throw Error("Cannot resume 3D");
      onRead = () => { throw Error("decoder unavailable"); };
      const advanced = await viewer.setFrame(1).then(() => true, () => false);
      if (advanced || viewer.selection || live.size || errors.length !== 1 || errors[0].stage !== "load") {
        throw Error("Reported a successful seek after both renderers failed");
      }

      // A host can synchronously replace a scan while it is being decoded.
      // No late error or cleanup from the old panel may affect its successor.
      errors.length = 0;
      onRead = undefined;
      await viewer.load(scan);
      for (const exit of ["off", "fallback", "failed redraw"]) {
        if (!await viewer.setVolume("only")) throw Error("Cannot start replacement check");
        await viewer.setFrame(1);
        let replacement;
        onRead = () => {
          onRead = undefined;
          replacement = viewer.load(scan);
          if (exit === "failed redraw") throw Error("old reader closed");
        };
        if (exit === "off") await viewer.setVolume("off");
        else {
          fault = "draw";
          if (await exported()) throw Error("Exported a superseded scan");
          fault = null;
        }
        if (!replacement || (await replacement).value !== 13 || viewer.selection.value !== 13 ||
            viewer.volumeMode !== "off" || errors.length || live.size) throw Error("Late cleanup after " + exit);
      }
    } finally {
      canvas.getContext = getContext;
      viewer.dispose();
      host.remove();
    }
  });
  console.log("WebGL2 startup, upload, draw, pick and export failures recovered the correct slices, focus and resources.");
}
