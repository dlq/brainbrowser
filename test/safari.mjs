// SPDX-License-Identifier: AGPL-3.0-or-later
// Optional macOS check. Never enable automation or attach to an existing session.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { installViewer } from "./embedding/install.mjs";
import { embeddingAssets } from "./verify-embedding.mjs";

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
  document.title = "set selection";
  a.viewer.setPosition({ space: "storedVoxel", xyz: [1, 2, 1] });
  document.title = "set frame";
  await b.viewer.setFrame(3);
  const values = [a.viewer.selection.value, b.viewer.selection.value];
  document.title = "export PNG";
  const type = (await a.viewer.exportPNG(256)).type;
  document.title = "dispose";
  a.viewer.dispose();
  a.viewer.dispose();
  b.viewer.dispose();
  return { pixel, center, values, type, remaining: document.querySelectorAll("canvas").length, errors };
}

async function test(command) {
  const temp = mkdtempSync(join(tmpdir(), "brainbrowser-safari-"));
  const server = createServer();
  try {
    const dist = installViewer(temp);
    server.listen(0, loopback);
    await once(server, "listening");
    const origin = "http://" + loopback + ":" + server.address().port;
    const url = origin + "/portal/tools/scan/";
    const files = embeddingAssets(dist, url);
    // Run after both mounts inside the permitted host module. Only read
    // the title via WebDriver, avoiding injected async scripts under CSP.
    const module = files.get(url + "host.mjs");
    module.body += "\n(" + checkHost + `)().then(
      result => { document.title = JSON.stringify(result); },
      failure => { document.title = JSON.stringify({ stage: document.title, name: failure.name }); }
    );`;
    server.on("request", (request, response) => {
      const asset = files.get(origin + request.url);
      if (!asset || request.method !== "GET") return response.writeHead(404).end();
      response.writeHead(200, { ...asset.headers, "Content-Type": asset.contentType }).end(asset.body);
    });
    await command("url", { url });
    let title;
    for (let n = 0; n < 100; n++) {
      title = await command("title", undefined, "GET");
      if (title.startsWith("{")) break;
      await wait(100);
    }
    assert.ok(title.startsWith("{"), "Safari did not complete the smoke check at " + title);
    assert.deepEqual(JSON.parse(title), { pixel: 140, center: 122, values: [121, 3122], type: "image/png", remaining: 0, errors: [] });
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
    console.log("Safari", started.capabilities.browserVersion, "passed packaged viewer, landmarks, PNG and disposal");
  } finally {
    try {
      if (session) await request(session, undefined, "DELETE");
    } finally {
      if (child.exitCode === null) child.kill();
    }
  }
}

if (import.meta.main) await run();
