// SPDX-License-Identifier: AGPL-3.0-or-later
// Opt-in host deployment. No scan, index or browser output is saved.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { access, readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { gunzipSync, gzipSync } from "node:zlib";
import playwright from "playwright";

const [flag, ...engines] = process.argv.slice(2);
assert.equal(flag, "--download", "Pass --download to fetch the CC0 public scan");
if (!engines.length) engines.push(process.env.BROWSER_ENGINE ?? "chromium");
for (const name of engines) assert.ok(["chromium", "webkit", "firefox"].includes(name));
const source = "https://raw.githubusercontent.com/dfsp-spirit/sub-01/" +
  "165428dea0eae88536063894af68686bea686c1c/bids/sub-01/dwi/sub-01_dwi.nii.gz";
const frameBytes = 112 * 112 * 72 * 2;
const sha = bytes => createHash("sha256").update(bytes).digest("hex");

// The original is sequential gzip. The trusted host verifies both HTTPS
// ranges and the entire snapshot before indexing decoded frames.
async function acquire() {
  const size = 63083964;
  const bytes = Buffer.alloc(size);
  const signal = AbortSignal.timeout(90000);
  let etag;
  for (const [first, last] of [[0, 511], [512, size - 1]]) {
    const span = first + "-" + last;
    const headers = { Range: "bytes=" + span, "Accept-Encoding": "identity" };
    if (etag) headers["If-Match"] = etag;
    const response = await fetch(source, { headers, signal, redirect: "error", credentials: "omit" });
    assert.equal(response.status, 206);
    assert.equal(response.headers.get("content-encoding"), null);
    assert.equal(response.headers.get("content-range"), "bytes " + span + "/" + size);
    etag ??= response.headers.get("etag");
    assert.match(etag, /^"[^"]+"$/);
    assert.equal(response.headers.get("etag"), etag);
    let cursor = first;
    for await (const chunk of response.body) {
      assert.ok(chunk.length <= last + 1 - cursor);
      bytes.set(chunk, cursor);
      cursor += chunk.length;
    }
    assert.equal(cursor, last + 1);
  }
  assert.equal(sha(bytes), "b35402d3f05a27cdb04850cf6813fef4d86c247d393fd1ba14467c7d81558a3f");
  const data = gunzipSync(bytes, { maxOutputLength: 352 + 72 * frameBytes });
  assert.equal(sha(data), "d5d63c5e719ea3bf02a7753c64572c389a945db083e534328fa5ea7ffa1ecd16");
  return data;
}

function pack(data) {
  const members = [];
  const spans = new Map();
  const hash = createHash("sha256");
  let size = 0;
  for (let frame = -1; frame < 72; frame++) {
    const start = frame < 0 ? 0 : 352 + frame * frameBytes;
    const decodedBytes = frame < 0 ? 352 : frameBytes;
    const bytes = gzipSync(data.subarray(start, start + decodedBytes), { level: 1 });
    assert.ok(bytes.length <= frameBytes);
    const span = size + "-" + (size + bytes.length - 1);
    spans.set("bytes=" + span, { frame, span, bytes });
    members.push({ compressedBytes: bytes.length, decodedBytes });
    hash.update(bytes);
    size += bytes.length;
  }
  return { spans, index: { size, members, etag: '"' + hash.digest("hex") + '"' } };
}

async function inspect({ endpoint, index, frameBytes }) {
  const { createViewer, createIndexedGzipReader } = await import("/viewer/index.mjs");
  const { createSnapshotReader } = await import("/geometry/index.mjs");
  const check = (ok, message) => { if (!ok) throw Error(message); };
  const host = document.querySelector("main");
  const viewer = createViewer(host, { display: { layout: "axial", cursor: false, window: [0,255] } });
  const frames = [];
  viewer.on("selection", selection => { if (selection.origin === "frame") frames.push(selection.frame); });
  const held = { seek: Promise.withResolvers(), trace: Promise.withResolvers() };
  const deadline = AbortSignal.timeout(20000);
  const source = createSnapshotReader({ ...index, async request(headers, signal) {
    const response = await fetch(endpoint, { headers, credentials: "omit", redirect: "error", cache: "no-store",
      signal: AbortSignal.any([deadline, signal]) });
    if (response.headers.has("X-Held")) held[response.headers.get("X-Held")].resolve(signal);
    return response;
  } });
  const decoded = createIndexedGzipReader(source, index.members, { chunkBytes: frameBytes });
  function landmark(frame, value) {
    const selection = viewer.selection;
    const pixel = host.querySelector("canvas").getContext("2d").getImageData(290, 226, 1, 1).data[0];
    check(selection.frame === frame && selection.frames === 72 && selection.value === value &&
      pixel === value && selection.storedVoxel.join() === "47,63,34", "Unexpected landmark on frame " + frame);
    check([17.92401123, 23.25366211, -6.62703705].every((v, i) => Math.abs(selection.worldMM[i] - v) < 1e-5),
      "Unexpected physical position");
  }
  try {
    await viewer.load(decoded, { mode: "paged", chunkBytes: frameBytes, maxBytes: 2 * frameBytes, signal: deadline });
    viewer.setPosition({ space: "storedVoxel", xyz: [47, 63, 34] });
    landmark(0, 108);
    await viewer.setFrame(71);
    landmark(71, 109);
    // The server sends headers and a prefix only. Supersede the in-flight
    // request after the browser receives the response, without a sleep.
    const cancelled = viewer.setFrame(35).then(() => "unexpected success", error => error.name);
    const signal = await Promise.race([held.seek.promise, cancelled.then(reason => { throw Error(reason); })]);
    await viewer.setFrame(2);
    check(await cancelled === "AbortError" && signal.aborted, "Seek remained active");
    landmark(2, 55);
    for (const frame of [21, 40]) {
      const error = await viewer.setFrame(frame).then(() => null, err => err);
      check(error?.message.includes("changed snapshot revision"), "Revision was not rejected");
      landmark(2, 55);
    }
    // Each scalar miss decompresses a complete member. Start at frame 2
    // so both endpoints are initially absent. Navigate while the first
    // endpoint is stalled. The last endpoint should now be a cache hit.
    const trace = viewer.sampleSeries({ maxSamples: 2 });
    const reading = await Promise.race([held.trace.promise, trace.then(() => { throw Error("Trace not held"); })]);
    landmark(2, 55);
    await viewer.setFrame(71);
    check(reading.aborted, "Stalled member still active");
    landmark(71, 109);
    const samples = await trace;
    landmark(71, 109);
    return { frames, samples };
  } finally {
    viewer.dispose();
    check(!host.childElementCount, "Incomplete disposal");
  }
}

async function run(engine, { spans, index }) {
  const requests = [];
  const closed = { seek: Promise.withResolvers(), trace: Promise.withResolvers() };
  let accepted = 0;
  let preflights = 0;
  const app = createServer(async (req, res) => {
    if (req.url === "/") {
      return res.writeHead(200, { "Content-Type": "text/html",
        "Content-Security-Policy": "default-src 'self'; connect-src " + endpoint }).end("<!doctype html><main></main>");
    }
    if (/^\/(viewer|geometry)\/[a-z0-9-]+\.mjs$/.test(req.url)) {
      const script = await readFile(new URL("../../build" + req.url, import.meta.url)).catch(() => null);
      if (script) return res.writeHead(200, { "Content-Type": "text/javascript" }).end(script);
    }
    res.writeHead(404).end();
  });
  app.listen(0, "127.0.0.1");
  await once(app, "listening");
  const origin = "http://127.0.0.1:" + app.address().port;
  const server = createServer((req, res) => {
    if (req.url !== "/series" || req.headers.origin !== origin) return res.writeHead(403).end();
    res.setHeader("Access-Control-Allow-Origin", origin);
    if (req.method === "OPTIONS") {
      preflights++;
      return res.writeHead(204, { "Access-Control-Allow-Methods": "GET",
        "Access-Control-Allow-Headers": "Range, If-Match" }).end();
    }
    const part = spans.get(req.headers.range);
    if (req.method !== "GET" || !part) return res.writeHead(416).end();
    if (req.headers["if-match"] !== index.etag) return res.writeHead(412).end("Unpinned");
    const { frame, span, bytes } = part;
    requests.push(frame);
    const hold = frame === 35 ? "seek" : frame === 0 && requests.filter(f => f === 0).length === 2 ? "trace" : null;
    // Test both an honest precondition failure and a 206 with the wrong revision.
    if (frame === 40) return res.writeHead(412).end("Changed");
    res.writeHead(206, {
      "Access-Control-Expose-Headers": "ETag, Content-Range, Content-Encoding, X-Held",
      "Content-Range": "bytes " + span + "/" + index.size, "Content-Length": bytes.length,
      "Content-Type": "application/octet-stream", "Cache-Control": "no-store",
      ETag: frame === 21 ? '"other"' : index.etag, ...(hold && { "X-Held": hold })
    });
    if (hold) {
      res.once("close", () => closed[hold].resolve(!res.writableFinished));
      res.write(bytes.subarray(0, 64));
      return;
    }
    if (frame !== 21) accepted += bytes.length;
    res.end(bytes);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const endpoint = "http://127.0.0.1:" + server.address().port + "/series";
  let browser;
  try {
    browser = await playwright[engine].launch();
    const page = await browser.newPage({ serviceWorkers: "block" });
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.goto(origin);
    const { frames, samples } = await page.evaluate(inspect, { endpoint, index, frameBytes });
    assert.ok(preflights > 0);
    assert.deepEqual(frames, [71, 2, 71]);
    assert.deepEqual(samples, [{ frame: 0, value: 108 }, { frame: 71, value: 109 }]);
    assert.deepEqual(requests, [-1, 0, 71, 35, 2, 21, 40, 0, 71, 0]);
    assert.deepEqual(errors, []);
    const timer = AbortSignal.timeout(5000);
    for (const [operation, gate] of Object.entries(closed)) {
      assert.ok(await Promise.race([gate.promise, once(timer, "abort").then(() => false)]), operation + " still open");
    }
    console.log(JSON.stringify({ engine, version: browser.version(), frames, samples, requests, preflights,
      acceptedCompressedBytes: accepted, indexedBytes: index.size, cancelled: [35, 0], rejected: [21, 40] }));
  } finally {
    await browser?.close();
    server.closeAllConnections();
    server.close();
    app.closeAllConnections();
    app.close();
  }
}

await access(new URL("../../build/viewer/index.mjs", import.meta.url));
const scan = pack(await acquire());
for (const engine of engines) await run(engine, scan);
