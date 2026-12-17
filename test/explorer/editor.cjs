// SPDX-License-Identifier: AGPL-3.0-or-later
// Runs inside the disposable extension host. Observe only public messages,
// including the pinned sidebar's own canvas inspection response.
const assert = require("node:assert/strict");
const { writeFileSync } = require("node:fs");
const { join } = require("node:path");
const { setTimeout: delay } = require("node:timers/promises");
const { gzipSync } = require("node:zlib");
const vscode = require("vscode");
const { ImageView } = require("./host/ui/imageView.js");
const { NiftiPreviewManager } = require("./host/ui/niftiPreview.js");
const { viewerFixture } = require("./host/test/viewerFixture.js");

async function wait(label, read) {
  const until = Date.now() + 15000;
  while (Date.now() < until) {
    const value = await read();
    if (value) return value;
    await delay(60);
  }
  throw Error("Timed out waiting for " + label);
}

async function trial(manager, sidebar, mode) {
  const gzip = mode === "gzip", broken = mode === "truncated";
  const cancel = mode === "cancel";
  const bytes = viewerFixture(cancel ? 48 : 8);
  if (gzip) new DataView(bytes).setFloat32(280, -2, true);
  const name = "sub-01_task-" + mode + "_bold.nii" + (gzip ? ".gz" : "");
  const uri = vscode.Uri.file(join(__dirname, name));
  writeFileSync(uri.fsPath, gzip ? gzipSync(new Uint8Array(bytes)) : new Uint8Array(bytes, 0, bytes.byteLength - Number(broken)));
  const entry = { uri: uri.toString(), datasetUri: vscode.Uri.file(__dirname).toString(),
    relativePath: name, name, kind: "file" };
  const [panel, duplicate] = await Promise.all([manager.open(uri, entry), manager.open(uri, entry)]);
  assert.equal(panel, duplicate);
  let latest, preview, rendered, shot, reads = 0, stopped = false;
  const monitor = sidebar.webview.onDidReceiveMessage(message => {
    if (message.type === "rendered") rendered = message;
  });
  const listener = panel.webview.onDidReceiveMessage(message => {
    if (message === "readNiftiChunk") reads++;
    if (message === "cancelNiftiRead") stopped = true;
    if (message.type === "imageState") {
      latest = message;
      if (message.previewFrames && !preview) {
        preview = message;
        if (cancel) void panel.webview.postMessage({ type: "imageControl", control: { action: "cancel" } });
      }
    }
    if (message.type === "screenshotCaptured" && message.request === "in-memory") shot = Buffer.from(message.bytes);
  });
  async function inspect(predicate) {
    await wait("Imaging view in " + mode, async () => {
      if (rendered && predicate(rendered)) return true;
      await sidebar.webview.postMessage({ type: "inspect" });
    });
  }
  try {
    await wait("file transport in " + mode, () => latest?.loadedFrames ||
      latest?.status === "Unable to load image" || (latest?.status === "Cancelled" && stopped));
    assert.equal(preview?.previewFrames, 1);
    assert.equal(preview.loadedFrames, 0);
    assert.equal(preview.signal, undefined);
    if (cancel) assert.ok(reads > 0 && reads < Math.ceil(bytes.byteLength / 262144));
    else assert.ok(reads >= (gzip ? 2 : 3));
    if (broken || cancel) {
      assert.equal(latest.status, cancel ? "Cancelled" : "Unable to load image");
      assert.equal(latest.loadedFrames, 0);
      assert.equal(latest.navigationEnabled, false);
      assert.equal(latest.previewFrames, 0);
      assert.equal(latest.coordinates, undefined);
      await inspect(state => !state.controlsEnabled && !state.signalVisible);
      return { reads, stopped, withdrawn: true };
    }

    const world = [gzip ? -76 : -14, -7.5, -12], first = gzip ? 100 : 87;
    const control = (action, value) => panel.webview.postMessage({ type: "imageControl", control: { action, value } });
    await control("position", { space: "physical", coordinates: world });
    await wait("physical navigation and JSON timing", () => latest.coordinates?.voxel.join() === "9,17,8" &&
      latest.signal?.x.at(-1) === 8.75 && latest.signal.voxel.join() === "9,17,8");
    assert.deepEqual(latest.coordinates.physical, world);
    assert.equal(latest.voxelValue, String(first));
    assert.deepEqual(latest.signal.values, Array.from({ length: 8 }, (_, i) => first + 4 * i));
    assert.deepEqual(latest.signal.x, Array.from({ length: 8 }, (_, i) => 1.25 * i));
    await control("frame", 8);
    await wait("8th frame", () => latest.display.frame === 8);
    assert.equal(latest.voxelValue, String(first + 28));
    await inspect(state => state.controlsEnabled && state.signalDrawn && state.signalVisible &&
      state.frameValue === "8" && state.signalAxis.includes("JSON RepetitionTime"));

    // Use an independent request ID so the host never opens its save dialog.
    await panel.webview.postMessage({ type: "captureScreenshot", request: "in-memory", imageName: "Synthetic" });
    await wait("in-memory PNG", () => shot);
    assert.deepEqual([...shot.subarray(0, 8)], [137,80,78,71,13,10,26,10]);
    const png = [shot.readUInt32BE(16), shot.readUInt32BE(20)];
    assert.ok(png.every(n => n >= 32));
    return { reads, first, last: first + 28, seconds: latest.signal.x.at(-1), png };
  } finally {
    monitor.dispose();
    listener.dispose();
    panel.dispose();
  }
}

exports.run = async function() {
  const extension = vscode.Uri.file(__dirname);
  const provider = new ImageView(extension, async () => ({
    status: "resolved", sources: [], related: [],
    fields: [{ key: "RepetitionTime", value: {
      type: "number", valueText: "1.25", sourceUri: "fixture", pointer: "/RepetitionTime"
    } }]
  }));
  const manager = new NiftiPreviewManager(extension, provider);
  let sidebar;
  const registration = vscode.window.registerWebviewViewProvider("bidsExplorer.imageControls", {
    resolveWebviewView(view) {
      provider.resolveWebviewView(view);
      sidebar = view;
    }
  });
  try {
    await vscode.commands.executeCommand("bidsExplorer.imageControls.focus");
    await wait("Imaging sidebar", () => sidebar?.visible);
    const report = {};
    for (const mode of ["plain", "cancel", "gzip", "truncated"]) report[mode] = await trial(manager, sidebar, mode);
    return report;
  } finally {
    manager.dispose();
    provider.dispose();
    registration.dispose();
  }
};
