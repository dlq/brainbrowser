// SPDX-License-Identifier: AGPL-3.0-or-later
// Optional WebGL2 experiment. See docs/guides/benchmark-viewer.md.
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { cpus, release } from "node:os";
import { parseArgs } from "node:util";
import playwright from "playwright";
import { serveReview } from "./review-server.mjs";

const { values: { browser: engine } } = parseArgs({ options: {
  browser: { type: "string", default: process.env.BROWSER_ENGINE ?? "chromium" }
} });
if (!["chromium", "firefox", "webkit"].includes(engine)) throw new Error("Unknown browser engine");
const report = {
  status: "failed", started: new Date().toISOString(), cycles: 24,
  environment: { engine, node: process.version, os: process.platform, arch: process.arch,
    release: release(), cpu: cpus()[0]?.model, playwright: createRequire(import.meta.url)("playwright/package.json").version },
  viewport: { width: 800, height: 600 }, warmup: [], samples: [], failures: []
};

async function prepare() {
  const { createNiftiGeometry } = await import("/geometry/index.mjs");
  const { createVolumeView } = await import("/viewer/volume3d.mjs");
  const host = document.body.appendChild(document.createElement("div"));
  host.style.width = host.style.height = "256px";
  const dimensions = [128, 128, 64];
  const matrix = [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0]];
  const data = new Int16Array(128 * 128 * 64 * 2);
  const position = { space: "storedVoxel", xyz: [64, 64, 32] };
  const display = { window: [0, 8], camera: { yaw: 0, pitch: 0, zoom: 1.5 }, cutaway: null };
  // Each half of the image has two 1 mm slabs. Frame and direction changes
  // must yield different intensities on *both* reference rays.
  const slabs = [[[2, 7], [5, 1]], [[4, 8], [6, 3]]];
  for (const frame of [0, 1]) for (let z = 0; z < 64; z++) for (let x = 0; x < 128; x++) {
    const offset = x + 128 * 128 * (z + 64 * frame);
    const [a, b] = slabs[frame][Number(x >= 64)];
    data[offset + 128 * 24] = a;
    data[offset + 128 * 96] = b;
  }
  const image = createNiftiGeometry({ type: "nifti", data, header: {
    time: { space_length: 2 }, nifti: { dimensions, xyztUnits: 2, qform: { code: 0, qfac: 1 },
      sform: { code: 1, matrix } }
  } });
  function expected(frame, reverse) {
    // Integrate the two homogeneous layers exactly, independent of shader step size.
    return [0, 1].map(side => {
      const pair = slabs[frame][reverse ? 1 - side : side];
      const a = pair[Number(reverse)] / 8, b = pair[Number(!reverse)] / 8;
      const transmittance = Math.exp(-a * a);
      return Math.round(255 * ((1 - transmittance) * a + transmittance * (1 - Math.exp(-b * b)) * b));
    });
  }
  const now = () => performance.now();
  const tick = () => new Promise(resolve => setTimeout(resolve, 4));
  window.measure = async () => {
    const start = now();
    let view;
    try {
      view = createVolumeView(host, () => {});
    } catch (error) {
      if (/WebGL2 is unavailable/.test(error.message) && !host.firstChild) return { unsupported: error.message };
      throw error;
    }
    const mountMS = now() - start;
    const gl = host.firstChild.getContext("webgl2");
    const debug = gl.getExtension("WEBGL_debug_renderer_info");
    const timer = gl.getExtension("EXT_disjoint_timer_query_webgl2");
    const device = {
      renderer: gl.getParameter(debug?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER),
      vendor: gl.getParameter(debug?.UNMASKED_VENDOR_WEBGL ?? gl.VENDOR),
      version: gl.getParameter(gl.VERSION), textureLimit: gl.getParameter(gl.MAX_3D_TEXTURE_SIZE),
      timer: !!timer, explicitLoss: !!gl.getExtension("WEBGL_lose_context")
    };
    const pixels = new Uint8Array(129 * 4);
    async function draw(frame, reverse) {
      const settings = { ...display, camera: { ...display.camera, yaw: reverse ? 180 : 0 } };
      const query = timer && gl.createQuery();
      if (query) gl.beginQuery(timer.TIME_ELAPSED_EXT, query);
      try {
        const t = now();
        view.draw(image, position, frame, settings);
        const submitMS = now() - t;
        if (query) gl.endQuery(timer.TIME_ELAPSED_EXT);
        gl.readPixels(64, 128, 129, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
        const readbackMS = now() - t;
        if (gl.getError() !== gl.NO_ERROR || gl.drawingBufferWidth !== 256 || gl.drawingBufferHeight !== 256) {
          throw new Error("Unexpected WebGL error or raster size");
        }
        const reference = expected(frame, reverse);
        const rays = [0, 512].map((index, side) => {
          const rgba = pixels.slice(index, index + 4);
          if (rgba[3] !== 255 || rgba.slice(0, 3).some(c => Math.abs(c - reference[side]) > 1)) {
            throw new Error("Incorrect ray " + rgba + " expected " + reference[side]);
          }
          return rgba[0];
        });
        // Never substitute wall time for a missing, disjoint or invalid GPU query.
        const result = { submitMS, readbackMS, rays, gpuMS: null, timer: "unavailable" };
        if (query) {
          while (!gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE) && now() - t < 2000) await tick();
          if (gl.getParameter(timer.GPU_DISJOINT_EXT)) result.timer = "disjoint";
          else if (!gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE)) result.timer = "timeout";
          else {
            const elapsed = gl.getQueryParameter(query, gl.QUERY_RESULT);
            result.timer = Number.isFinite(elapsed) && elapsed > 0 ? "ok" : "invalid";
            if (result.timer === "ok") result.gpuMS = elapsed / 1e6;
          }
        }
        return result;
      } finally {
        if (query) gl.deleteQuery(query);
      }
    }
    try {
      const first = await draw(0, false);
      const upload = await draw(1, false);
      const rotate = await draw(1, true);
      const before = now();
      view.dispose();
      const disposeMS = now() - before;
      if (host.firstChild) throw new Error("Canvas survived disposal");
      return { device, mountMS, first, upload, rotate, disposeMS };
    } finally {
      view.dispose();
    }
  };
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", data));
  return { dimensions, matrix, frames: 2, inputBytes: data.byteLength, textureBytes: 128 * 128 * 64 * 4,
    inputSHA256: Array.from(digest, x => x.toString(16).padStart(2, "0")).join(""),
    display, raster: [256, 256], deviceScale: devicePixelRatio, slabs };
}

function summarize(input) {
  const sorted = input.filter(Number.isFinite).sort((a, b) => a - b);
  const n = sorted.length;
  if (n < 20) return { n, median: null, p95: null };
  return { n, median: (sorted[Math.floor((n - 1) / 2)] + sorted[Math.floor(n / 2)]) / 2,
    p95: sorted[Math.ceil(n * 0.95) - 1] };
}

async function run(browser, url) {
  const page = await browser.newPage({ viewport: report.viewport, deviceScaleFactor: 1 });
  report.environment.browser = browser.version();
  const scripts = [];
  page.on("pageerror", error => report.failures.push(error.message));
  page.on("response", response => {
    if (response.request().resourceType() === "script") scripts.push(response.body().then(bytes =>
      [new URL(response.url()).pathname, createHash("sha256").update(bytes).digest("hex")]));
  });
  await page.goto(url + "test-host/");
  report.fixture = await page.evaluate(prepare);
  report.buildSHA256 = createHash("sha256").update(JSON.stringify((await Promise.all(scripts)).sort())).digest("hex");
  for (let i = -3; i < report.cycles; i++) {
    const { device, unsupported, ...sample } = await page.evaluate(() => window.measure());
    if (report.failures.length) throw new Error("Page error");
    if (unsupported) {
      if (i !== -3) throw new Error("WebGL2 became unavailable during repeated mounts");
      report.status = "unsupported";
      report.reason = unsupported;
      return;
    }
    if (i === -3) report.environment.device = device;
    (i < 0 ? report.warmup : report.samples).push(sample);
  }
  report.summaryMS = {
    mount: summarize(report.samples.map(s => s.mountMS)),
    dispose: summarize(report.samples.map(s => s.disposeMS))
  };
  for (const phase of ["first", "upload", "rotate"]) {
    report.summaryMS[phase] = Object.fromEntries(["submitMS", "readbackMS", "gpuMS"].map(key =>
      [key, summarize(report.samples.map(s => s[phase][key]))]));
  }
  report.status = "verified";
}

const { server, url } = await serveReview();
let browser;
try {
  browser = await playwright[engine].launch();
  await run(browser, url);
} catch (error) {
  report.failures.push(error.message);
  process.exitCode = 1;
} finally {
  await browser?.close();
  server.closeAllConnections();
  server.close();
  console.log(JSON.stringify(report, null, 2));
}
