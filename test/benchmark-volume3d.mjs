// SPDX-License-Identifier: AGPL-3.0-or-later
// Optional WebGL2 experiment. See docs/guides/benchmark-viewer.md.
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { cpus, release } from "node:os";
import { parseArgs } from "node:util";
import playwright from "playwright";
import { serveReview } from "./review-server.mjs";

const { values: { browser: engine, large } } = parseArgs({ options: {
  large: { type: "boolean", default: false },
  browser: { type: "string", default: process.env.BROWSER_ENGINE ?? "chromium" }
} });
if (!["chromium", "firefox", "webkit"].includes(engine)) throw new Error("Unknown browser engine");
const report = {
  status: "failed", started: new Date().toISOString(), cycles: 24,
  environment: { engine, node: process.version, os: process.platform, arch: process.arch,
    release: release(), cpu: cpus()[0]?.model, playwright: createRequire(import.meta.url)("playwright/package.json").version },
  viewport: { width: 800, height: 600 }, warmup: [], samples: [], failures: []
};

async function prepare(large) {
  const { createNiftiGeometry } = await import("/geometry/index.mjs");
  const { createVolumeView } = await import("/viewer/volume3d.mjs");
  const host = document.body.appendChild(document.createElement("div"));
  host.style.width = host.style.height = "256px";
  const dimensions = large ? [256, 256, 256] : [128, 128, 64];
  const [nx, ny, nz] = dimensions;
  const frames = large ? 1 : 2;
  const matrix = [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0]];
  const data = new Int16Array(nx * ny * nz * frames);
  if (large) data.fill(-1); // Commit all host pages, with a sub-window background.
  const position = { space: "storedVoxel", xyz: dimensions.map(n => n / 2) };
  const display = { window: [0, 8], camera: { yaw: 0, pitch: 0, zoom: large ? Math.sqrt(3) : 1.5 }, cutaway: null };
  // The two patterns occupy separate frames or, on the single large frame,
  // opposite Z halves. Each ray traverses both emitting slabs for exactly 1 mm.
  const slabs = [[[2, 7], [5, 1]], [[4, 8], [6, 3]]];
  const planes = large ? [0, ny - 1] : [24, 96];
  for (let frame = 0; frame < frames; frame++) for (let z = 0; z < nz; z++) for (let x = 0; x < nx; x++) {
    const offset = x + nx * ny * (z + nz * frame);
    const [a, b] = slabs[large ? Number(z >= nz / 2) : frame][Number(x >= nx / 2)];
    data[offset + nx * planes[0]] = a;
    data[offset + nx * planes[1]] = b;
  }
  const image = createNiftiGeometry({ type: "nifti", data, header: {
    time: { space_length: frames }, nifti: { dimensions, xyztUnits: 2, qform: { code: 0, qfac: 1 },
      sform: { code: 1, matrix } }
  } });
  function expected(pattern, reverse) {
    // Integrate the two homogeneous layers exactly, independent of shader step size.
    return [0, 1].map(side => {
      const pair = slabs[pattern][reverse ? 1 - side : side];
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
    const gl = host.querySelector("canvas").getContext("webgl2");
    const debug = gl.getExtension("WEBGL_debug_renderer_info");
    const timer = gl.getExtension("EXT_disjoint_timer_query_webgl2");
    const device = {
      renderer: gl.getParameter(debug?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER),
      vendor: gl.getParameter(debug?.UNMASKED_VENDOR_WEBGL ?? gl.VENDOR),
      version: gl.getParameter(gl.VERSION), textureLimit: gl.getParameter(gl.MAX_3D_TEXTURE_SIZE),
      timer: !!timer, explicitLoss: !!gl.getExtension("WEBGL_lose_context")
    };
    const x0 = large ? 0 : 64, width = large ? 256 : 129;
    const rows = (large ? [0, 255] : [128]).map(y => ({ y, pixels: new Uint8Array(width * 4) }));
    async function draw(frame, reverse) {
      const settings = { ...display, camera: { ...display.camera, yaw: reverse ? 180 : 0 } };
      const query = timer && gl.createQuery();
      if (query) gl.beginQuery(timer.TIME_ELAPSED_EXT, query);
      try {
        const t = now();
        view.draw(image, position, frame, settings);
        const submitMS = now() - t;
        if (query) gl.endQuery(timer.TIME_ELAPSED_EXT);
        for (const { y, pixels } of rows) gl.readPixels(x0, y, width, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
        const readbackMS = now() - t;
        if (gl.getError() !== gl.NO_ERROR || gl.drawingBufferWidth !== 256 || gl.drawingBufferHeight !== 256) {
          throw new Error("Unexpected WebGL error or raster size");
        }
        const rays = rows.flatMap(({ pixels }, row) => {
          const reference = expected(large ? row : frame, reverse);
          return [0, pixels.length - 4].map((index, side) => {
            const rgba = pixels.slice(index, index + 4);
            if (rgba[3] !== 255 || rgba.slice(0, 3).some(c => Math.abs(c - reference[side]) > 1)) {
              throw new Error("Incorrect ray " + rgba + " expected " + reference[side]);
            }
            return rgba[0];
          });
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
      const upload = large ? undefined : await draw(1, false);
      const rotate = await draw(frames - 1, true);
      const texture = gl.getParameter(gl.TEXTURE_BINDING_3D);
      const program = gl.getParameter(gl.CURRENT_PROGRAM);
      if (!gl.isTexture(texture) || !gl.isProgram(program)) throw new Error("Missing live GPU resources");
      if (window.recordMemory) await window.recordMemory();
      const before = now();
      view.dispose();
      const disposeMS = now() - before;
      const released = { canvas: !host.firstChild, texture: !gl.isTexture(texture),
        program: !gl.isProgram(program), contextLost: gl.isContextLost() };
      if (!released.canvas || !released.texture || !released.program) throw new Error("Incomplete WebGL teardown");
      return { device, mountMS, first, upload, rotate, disposeMS, released };
    } finally {
      view.dispose();
    }
  };
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", data));
  const textureBytes = nx * ny * nz * Float32Array.BYTES_PER_ELEMENT;
  return { dimensions, matrix, frames, inputBytes: data.byteLength, textureBytes, stagingBytes: textureBytes,
    inputSHA256: Array.from(digest, x => x.toString(16).padStart(2, "0")).join(""),
    display, raster: [256, 256], deviceScale: devicePixelRatio, slabs, planes };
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
  report.fixture = await page.evaluate(prepare, large);
  report.buildSHA256 = createHash("sha256").update(JSON.stringify((await Promise.all(scripts)).sort())).digest("hex");
  const cdp = large && engine === "chromium" && await page.context().newCDPSession(page);
  async function memory(collect) {
    if (collect) await cdp.send("HeapProfiler.collectGarbage");
    const { usedSize, backingStorageSize } = await cdp.send("Runtime.getHeapUsage");
    return { heapBytes: usedSize, backingBytes: backingStorageSize, ...await cdp.send("Memory.getDOMCounters") };
  }
  let mounted;
  if (cdp) {
    report.memory = { fixture: await memory(true) };
    await page.exposeFunction("recordMemory", async () => { mounted = await memory(false); });
  } else if (large) report.memory = { unavailable: "Chromium DevTools memory counters unavailable" };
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
    if (cdp) sample.memory = { mounted, disposed: await memory(true) };
    (i < 0 ? report.warmup : report.samples).push(sample);
  }
  if (cdp) {
    const baseline = report.warmup.at(-1).memory.disposed;
    const last = report.samples.at(-1).memory.disposed;
    report.memory.postGCDelta = Object.fromEntries(Object.keys(last).map(key => [key, last[key] - baseline[key]]));
    await page.evaluate(() => { delete window.measure; });
    report.memory.afterSourceRelease = await memory(true);
  }
  report.summaryMS = {
    mount: summarize(report.samples.map(s => s.mountMS)),
    dispose: summarize(report.samples.map(s => s.disposeMS))
  };
  for (const phase of large ? ["first", "rotate"] : ["first", "upload", "rotate"]) {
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
