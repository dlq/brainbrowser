// SPDX-License-Identifier: AGPL-3.0-or-later
// Optional macOS check. Never enable automation or attach to an existing session.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { once } from "node:events";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { installViewer } from "./embedding/install.mjs";
import { embeddingAssets } from "./embedding/assets.mjs";

const driver = "/usr/bin/safaridriver";
const loopback = "127.0.0.1";

function unavailable(reason) {
  console.error("Safari unavailable:", reason);
  process.exitCode = 2;
}

async function checkHost() {
  document.title = "mounted";
  const { a, b, errors } = window.embedding;
  const canvas = document.querySelector("#a canvas");
  // Wait for a paint after both mounts, including in a fresh automation window.
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  // Distinguish a machine with no functional canvas backing store from
  // an incorrect pixel in the viewer. Fail the smoke test in either case.
  document.title = "standalone canvas";
  const probe = document.createElement("canvas");
  probe.width = probe.height = 4;
  const control = probe.getContext("2d");
  control.fillStyle = "#00ff00";
  control.fillRect(0, 0, 4, 4);
  if (control.getImageData(1, 1, 1, 1).data[1] !== 255) throw new Error("Canvas readback unavailable");
  const ctx = canvas.getContext("2d");
  document.title = "read pixel " + canvas.width + "x" + canvas.height + " lost=" + ctx.isContextLost?.();
  const pixel = ctx.getImageData(64, 64, 1, 1).data[0];
  const center = a.viewer.selection.value;
  const source = { id: "ramp", revision: "1" };
  a.viewer.setDisplay({ cursor: false });
  const plain = JSON.parse(JSON.stringify(a.viewer.capture(source)));

  // Treat the integer ramp as a second registered image. Translating by
  // 3 mm maps base x=1 to label x=4 and leaves base x=2 outside the map.
  document.title = "registered overlay";
  const { readScalarImage } = await import("./vendor/viewer/index.mjs");
  const image = await readScalarImage(a.source);
  a.viewer.setOverlay({
    image, source: { id: "labels", revision: "2" }, frame: 0, opacity: 1,
    registration: { aToB: [[1, 0, 0, 3], [0, 1, 0, 0], [0, 0, 1, 0]] },
    style: { kind: "labels", color: [255, 0, 0] }
  });
  document.title = "keyboard pick";
  canvas.focus();
  canvas.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true, cancelable: true }));
  const message = "Stored voxel 1, 2, 1. Frame 0. Value 121. Overlay frame 0. Value 124.";
  const readout = document.activeElement === canvas && canvas.getAttribute("aria-description").startsWith(message) &&
    document.querySelector('#a [role="status"]').textContent === message;

  // The same voxel is right of centre under the radiological convention.
  // The five columns occupy 7/8 of the canvas width.
  document.title = "mirrored pointer pick";
  const other = document.querySelector("#b canvas");
  const box = other.getBoundingClientRect();
  other.dispatchEvent(new MouseEvent("click", { bubbles: true,
    clientX: box.left + box.width * (0.5 + 7 / 40), clientY: box.top + box.height / 2 }));
  await b.viewer.setFrame(3);
  const values = [a.viewer.selection.value, a.viewer.selection.overlay.value, b.viewer.selection.value];
  const slider = document.querySelector("#b input").getAttribute("aria-valuetext");
  document.title = "export PNG";
  const file = await a.viewer.exportPNG(256);
  const bitmap = await createImageBitmap(file);
  probe.width = probe.height = 256;
  control.drawImage(bitmap, 0, 0);
  bitmap.close();
  // The registered column is at (0.5 - 7/40) * 256 = 83.2.
  const png = [file.type, ...control.getImageData(83, 128, 1, 1).data, ...control.getImageData(128, 128, 1, 1).data];
  document.title = "restore plain session";
  await a.viewer.restore(source, plain);
  const restored = !a.viewer.selection.overlay && a.viewer.selection.value === center &&
    !canvas.getAttribute("aria-description").includes("Overlay") && ctx.getImageData(166, 256, 1, 1).data[0] === 121;

  // Round-trip a paged measurement between mounts. The receiving
  // viewer must not publish the wrong scalar, even when a seek evicts
  // pages that held the previous frame.
  document.title = "verify finding";
  const record = JSON.parse(JSON.stringify(b.viewer.captureFinding(source, "synthetic")));
  const frames = [];
  const stop = a.viewer.on("selection", selection => frames.push(selection.frame));
  const rejected = await a.viewer.restoreFinding(source, { ...record, value: record.value + 1 })
    .then(() => false, error => error.name === "RangeError");
  const unchanged = rejected && a.viewer.selection.value === center && !frames.length;
  const verified = await a.viewer.restoreFinding(source, record);
  stop();
  const finding = unchanged && frames.join() === "3" && verified.note === "synthetic" &&
    a.viewer.selection.value === 3121 && a.viewer.display.convention === "radiological" &&
    a.viewer.display.colorMap === "gray" && !document.body.textContent.includes(verified.note);
  await a.viewer.restore(source, plain);

  // A hosted browser may allocate a WebGL2 context without a working
  // shader compiler. Distinguish that from a bug in the volume program
  // with an independent vertex and fragment shader on a fresh canvas.
  function shaderControl() {
    const test = document.createElement("canvas");
    test.width = test.height = 4;
    const gl = test.getContext("webgl2", {
      alpha: true, premultipliedAlpha: false, antialias: false, depth: false, preserveDrawingBuffer: true
    });
    if (!gl) return "no WebGL2 context";
    try {
      for (const [type, code] of [
        [gl.VERTEX_SHADER, "void main() { gl_Position = vec4(0.0,0.0,0.0,1.0); }"],
        [gl.FRAGMENT_SHADER, "precision highp float; out vec4 color; void main() { color = vec4(1.0); }"]
      ]) {
        const stage = type === gl.VERTEX_SHADER ? "vertex" : "fragment";
        const shader = gl.createShader(type);
        if (!shader) return "no " + stage + " shader";
        gl.shaderSource(shader, "#version 300 es\n" + code);
        gl.compileShader(shader);
        const ok = gl.getShaderParameter(shader, gl.COMPILE_STATUS);
        gl.deleteShader(shader);
        if (!ok) return "minimal " + stage + " shader failed, lost=" + gl.isContextLost() +
          ", GL error=" + gl.getError();
      }
      return null;
    } finally {
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    }
  }
  document.title = "WebGL2";
  // Give the linked panel a definite size independent of WebDriver's
  // window geometry and the enclosing page's intrinsic height.
  const panel = document.querySelector("#a .brainbrowser-volume");
  panel.style.width = panel.style.height = "101px";
  let failure, unavailable = null, ray = null;
  const off = a.viewer.on("error", e => { if (e.stage === "volume") failure = e.cause?.message; });
  const gpu = await a.viewer.setVolume("alongside", { window: [0, 1], camera: { yaw: 0, pitch: 0, zoom: 1 } });
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  off();
  if (gpu) {
    // All five voxels on the central ray saturate. At 1 mm spacing
    // the expected brightness is 255 * (1 - exp(-5)).
    document.title = "volume ray";
    const scene = panel.querySelector("canvas");
    if (!scene) throw Error(failure || "Volume disappeared");
    const gl = scene.getContext("webgl2");
    const rgba = new Uint8Array(4);
    gl.readPixels(Math.floor(scene.width / 2), Math.floor(scene.height / 2), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
    const error = gl.getError();
    if (gl.isContextLost() || error !== gl.NO_ERROR) throw Error("WebGL2 readback failed " + error);
    // The first saturated voxel under the central ray is [2, 0, 1].
    // A lost linked slice must reject this pick until it can repaint.
    const pick = () => {
      for (let i = 0; i < 2; i++) scene.dispatchEvent(new KeyboardEvent("keydown",
        { key: "Enter", bubbles: true, cancelable: true }));
      return a.viewer.selection.value;
    };
    document.title = "linked pick recovery";
    scene.focus();
    canvas.dispatchEvent(new Event("contextlost"));
    const blocked = pick();
    const status = panel.querySelector('[role="status"]').textContent;
    canvas.dispatchEvent(new Event("contextrestored"));
    ray = { rgba: [...rgba], blocked, status, retry: pick() };
  } else {
    // A shader or upload error on a capable machine must fail the test.
    document.title = "slice fallback";
    unavailable = shaderControl();
    if (!unavailable || !/WebGL2 is unavailable|Cannot (compile volume|allocate a WebGL2 volume) shader|WebGL2 context lost/.test(failure)) {
      throw Error(failure || "Unexpected slice fallback on WebGL2");
    }
    if (a.viewer.volumeMode !== "off" || panel.childElementCount || !canvas.isConnected ||
        ctx.getImageData(64, 64, 1, 1).data[0] !== pixel) {
      throw Error("Slice changed during fallback");
    }
  }
  document.title = "dispose";
  a.lifetime.abort();
  b.lifetime.abort();
  a.viewer.dispose();
  a.viewer.dispose();
  b.viewer.dispose();
  const remaining = document.querySelectorAll(".brainbrowser-viewer, canvas, input[type=range]").length;
  return { pixel, center, values, readout, slider, png, restored, finding, gpu, ray, unavailable, remaining, errors };
}

// The hosted VM can verify slices without a usable GPU. Target hardware
// checks must be able to require the ray, just as in the Playwright suite.
export function verifySafariResult({ unavailable, ray, ...result }, requireWebGL2 = process.env.BB_REQUIRE_WEBGL2 === "1") {
  const gpu = result.gpu === true;
  assert.deepEqual(result, {
    pixel: 140, center: 122, values: [121, 124, 3121], readout: true, slider: "Frame 4 of 4",
    png: ["image/png", 255, 0, 0, 255, 122, 122, 122, 255], restored: true, finding: true, gpu,
    remaining: 0, errors: gpu ? [] : ["volume"]
  });
  if (gpu) {
    assert.equal(unavailable, null);
    const { rgba, ...pick } = ray;
    assert.equal(rgba.length, 4);
    assert.equal(rgba[3], 255);
    const expected = Math.round(255 * (1 - Math.exp(-5)));
    assert.ok(rgba.slice(0, 3).every(v => Number.isInteger(v) && Math.abs(v - expected) <= 1),
      "Unexpected WebGL2 ray " + rgba);
    assert.deepEqual(pick, { blocked: 122, status: "Selection unchanged. Retry after the slices return.", retry: 102 });
    return "WebGL2 ray verified";
  }
  assert.equal(ray, null);
  assert.ok(unavailable);
  assert.ok(!requireWebGL2, "WebGL2 required for Safari ray verification (" + unavailable + ")");
  return "3D unverified (" + unavailable + "), slice fallback verified";
}

// A local browser can run the same page without granting automation
// access. Accept one small same-origin report on a single-use URL.
async function localCheck(server, url, module) {
  const { origin, host, pathname } = new URL(url);
  const result = Promise.withResolvers();
  module.body += `
    const response = await fetch("./result", { method: "POST",
      headers: { "Content-Type": "application/json" }, body: document.title });
    document.title = "BrainBrowser graphics check";
    document.body.textContent = await response.text() + " You can close this tab.";
  `;
  // The host module awaits its checks before sending the title.
  server.on("request", async (request, response) => {
    if (request.method !== "POST") return;
    if (request.url !== pathname + "result" ||
        request.headers.host !== host || request.headers.origin !== origin ||
        request.headers["content-type"] !== "application/json" ||
        !(Number(request.headers["content-length"]) <= 4096)) return response.writeHead(404).end();
    try {
      let body = "";
      for await (const chunk of request) body += chunk;
      const report = JSON.parse(body);
      const message = verifySafariResult(report, true);
      response.end("BrainBrowser passed the slice, finding and WebGL2 checks.", () => result.resolve({
        report, message, browser: request.headers["user-agent"]
      }));
    } catch (error) {
      response.end("BrainBrowser check failed. See the terminal.", () => result.reject(error));
    }
  });
  console.log("Open this address in the target browser within two minutes:", url);
  const timer = setTimeout(() => result.reject(Error("No local browser report received")), 120000);
  try {
    const { report, message, browser } = await result.promise;
    console.log(JSON.stringify({ browser, report }));
    console.log(message);
  } finally {
    clearTimeout(timer);
  }
}

async function test(command) {
  const temp = mkdtempSync(join(tmpdir(), "brainbrowser-safari-"));
  const server = createServer();
  try {
    const dist = installViewer(temp);
    const host = join(temp, "host");
    const archive = readdirSync(host).find(name => name.endsWith(".tgz"));
    console.log(archive, createHash("sha256").update(readFileSync(join(host, archive))).digest("hex"));
    server.listen(0, loopback);
    await once(server, "listening");
    const origin = "http://" + loopback + ":" + server.address().port;
    const url = origin + "/portal/tools/scan/" + randomUUID() + "/";
    const files = embeddingAssets(dist, url);
    // Run after both mounts inside the permitted host module. Only read
    // the title via WebDriver, avoiding injected async scripts under CSP.
    const module = files.get(url + "host.mjs");
    module.body += "\nawait (" + checkHost + `)().then(
      result => { document.title = JSON.stringify(result); },
      failure => { document.title = JSON.stringify({ stage: document.title, name: failure.name,
        reason: String(failure.message).slice(0, 200) }); }
    );`;
    server.on("request", (request, response) => {
      if (!command && request.method === "POST") return;
      const asset = files.get(origin + request.url);
      if (!asset || request.method !== "GET") return response.writeHead(404).end();
      response.writeHead(200, { ...asset.headers, "Content-Type": asset.contentType }).end(asset.body);
    });
    if (!command) return await localCheck(server, url, module);
    await command("url", { url });
    let title;
    for (let n = 0; n < 100; n++) {
      title = await command("title", undefined, "GET");
      if (title.startsWith("{")) break;
      await wait(100);
    }
    assert.ok(title.startsWith("{"), "Safari did not complete the smoke check at " + title);
    console.log(verifySafariResult(JSON.parse(title)));
  } finally {
    server.closeAllConnections();
    server.close();
    rmSync(temp, { recursive: true, force: true });
  }
}

async function run() {
  if (process.platform !== "darwin" || !existsSync(driver)) return unavailable("macOS and safaridriver required");
  const reservation = createServer().listen(0, loopback);
  await once(reservation, "listening");
  const port = reservation.address().port;
  await new Promise(resolve => reservation.close(resolve));

  const child = spawn(driver, ["--port", String(port)], { stdio: ["ignore", "ignore", "inherit"] });
  let session;
  async function request(path, body, method = "POST") {
    const response = await fetch("http://" + loopback + ":" + port + "/" + path, {
      method, body: JSON.stringify(body), headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(path === "status" ? 1000 : path === "session" ? 90000 : 30000), redirect: "error"
    }).catch(error => {
      if (error.name === "TimeoutError") throw Error("Safari timed out on " + path.split("/").at(-1));
      throw error;
    });
    const { value } = await response.json();
    if (!response.ok || value?.error) throw Error(value?.message || value?.error || response.statusText);
    return value;
  }
  try {
    await once(child, "spawn");
    let status;
    for (let n = 0; n < 50 && child.exitCode === null; n++) {
      try { status = await request("status", undefined, "GET"); break; }
      catch (error) {
        if (error.cause?.code !== "ECONNREFUSED") throw error;
        await wait(100);
      }
    }
    if (!status?.ready || child.exitCode !== null) return unavailable(status?.message || "driver did not start");
    let started;
    try {
      started = await request("session", { capabilities: { alwaysMatch: { browserName: "safari" } } });
    } catch (error) {
      return unavailable(error.message);
    }
    assert.ok(started.sessionId, "Expected a WebDriver session ID");
    console.log("Testing Safari", started.capabilities.browserVersion);
    session = "session/" + encodeURIComponent(started.sessionId);
    await test((path, body, method) => request(session + "/" + path, body, method));
    console.log("Safari", started.capabilities.browserVersion, "passed registered picks, readouts, PNG, restore, paged findings and disposal");
  } finally {
    try {
      if (session) await request(session, undefined, "DELETE");
    } finally {
      if (child.exitCode === null) child.kill();
    }
  }
}

if (import.meta.main) {
  if (process.argv[2] === "--local") await test();
  else await run();
}
