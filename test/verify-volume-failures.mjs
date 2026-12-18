// SPDX-License-Identifier: AGPL-3.0-or-later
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
    let fault;
    canvas.getContext = function(type, options) {
      if (type !== "webgl2") return getContext.call(this, type, options);
      if (fault === "context") return null;
      const gl = getContext.call(this, type, options);
      for (const kind of ["Program", "Shader", "Texture"]) {
        const create = gl["create" + kind].bind(gl), remove = gl["delete" + kind].bind(gl);
        gl["create" + kind] = (...args) => {
          if (fault === kind && (kind !== "Shader" || args[0] === gl.FRAGMENT_SHADER)) return null;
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
        if (fault === "upload") args[3] = -1; // INVALID_VALUE, no JS exception
        upload(...args);
      };
      return gl;
    };
    try {
      await viewer.load(createScalarImage({ dimensions: [3,3,3], frames: 2,
        affineMM: [[1,0,0,0],[0,1,0,0],[0,0,1,0]], read: i => i }));
      viewer.setDisplay({ layout: "axial", window: [0,54] });
      const slice = host.querySelector('[data-plane="axial"]');
      const first = slice.toDataURL();
      await viewer.setFrame(1);
      const second = slice.toDataURL();
      if (first === second) throw Error("Fixture must distinguish the two frames");
      await viewer.setFrame(0);
      slice.focus();
      function fallback(message, frame) {
        const [error] = errors;
        if (errors.length !== 1 || error.stage !== "volume" || !message.test(error.cause.message)) {
          throw Error(fault + " failure reported as " + error?.cause);
        }
        errors.length = 0;
        if (live.size || host.querySelector(".brainbrowser-volume canvas") || viewer.volumeMode !== "off" ||
            document.activeElement !== slice || !slice.clientWidth || viewer.selection.frame !== frame ||
            viewer.selection.value !== 13 + 27 * frame || slice.toDataURL() !== (frame ? second : first)) {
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
    } finally {
      canvas.getContext = getContext;
      viewer.dispose();
      host.remove();
    }
  });
  console.log("WebGL2 allocation, compile, link and upload failures preserved slices and released resources.");
}
