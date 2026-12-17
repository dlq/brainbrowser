// SPDX-License-Identifier: AGPL-3.0-or-later
// Opt-in workspace extension fixture. Only this fixed, public CC0 acquisition
// is addressable. No URLs, paths or authorization cross the webview bridge.
const { createHash, randomBytes } = require("node:crypto");
const { performance } = require("node:perf_hooks");

const url = "https://raw.githubusercontent.com/dfsp-spirit/sub-01/" +
  "165428dea0eae88536063894af68686bea686c1c/bids/sub-01/dwi/sub-01_dwi.nii.gz";
const digest = "b35402d3f05a27cdb04850cf6813fef4d86c247d393fd1ba14467c7d81558a3f";
const size = 63083964;
const chunkBytes = 256 * 1024;

// Keep at most one application block plus the current transport chunk.
// Withhold the final block until the body length and SHA-256 both match.
async function* blocks(signal, stats) {
  const start = performance.now();
  const response = await fetch(url, { signal, redirect: "error", credentials: "omit",
    headers: { "Accept-Encoding": "identity" } });
  stats.responseMS = performance.now() - start;
  if (response.status !== 200 || !response.body || response.headers.get("content-encoding")) {
    throw new Error("Unexpected HTTPS response");
  }
  const hash = createHash("sha256");
  let block = new Uint8Array(chunkBytes), used = 0;
  for await (const bytes of response.body) {
    signal.throwIfAborted();
    if (bytes.length > size - stats.received) throw new Error("Excess scan data");
    stats.received += bytes.length;
    hash.update(bytes);
    for (let at = 0; at < bytes.length;) {
      const n = Math.min(bytes.length - at, block.length - used);
      block.set(bytes.subarray(at, at + n), used);
      at += n;
      used += n;
      if (used === block.length && stats.received - bytes.length + at < size) {
        yield block.buffer;
        block = new Uint8Array(chunkBytes);
        used = 0;
      }
    }
  }
  if (stats.received !== size || hash.digest("hex") !== digest) throw new Error("Acquisition mismatch");
  stats.verified = true;
  stats.eofMS = performance.now() - start;
  yield block.buffer.slice(0, used);
}

exports.createTransfer = function() {
  const inputs = [0, 1].map(() => ({ snapshot: randomBytes(16).toString("hex"), size, chunkBytes }));
  const trials = inputs.map(() => ({ reads: 0, sent: 0, received: 0 }));
  let current = 0, controller, stream, busy = false;
  function close() {
    if (controller && !trials[current].verified) controller.abort();
    void stream?.return().catch(() => {});
    controller = stream = undefined;
    busy = false;
  }
  async function receive({ snapshot, type, id, offset, length }, send) {
    const stats = trials[current];
    if (snapshot !== inputs[current].snapshot) throw new Error("Unexpected acquisition");
    if (type === "cancel") {
      if (current !== 0 || !controller || !stats.sent || stats.received >= size) throw new Error("Late cancel");
      close();
      stats.cancelled = true;
      current++;
      return;
    }
    if (type !== "read" || busy || id !== stats.reads + 1 || offset !== stats.sent ||
        offset >= size || length !== Math.min(chunkBytes, size - offset)) throw new Error("Invalid stream request");
    if (!controller) {
      controller = new AbortController();
      stream = blocks(controller.signal, stats);
    }
    const signal = controller.signal;
    busy = true;
    try {
      const { done, value } = await stream.next();
      if (signal.aborted) return;
      if (done || value.byteLength !== length) throw new Error("Unexpected transfer size");
      stats.reads++;
      stats.sent += length;
      busy = false;
      send({ type: "bytes", snapshot, id, data: value });
    } catch (error) {
      if (!signal.aborted) throw error;
    }
  }
  function report() {
    if (!trials[0].cancelled || !trials[1].verified || trials[1].sent !== size || busy) {
      throw new Error("Incomplete acquisition");
    }
    return { digest, trials };
  }
  return { inputs, receive, close, report };
};
