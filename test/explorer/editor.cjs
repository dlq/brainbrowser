// SPDX-License-Identifier: AGPL-3.0-or-later
// Runs inside the disposable extension host. Observe only public messages,
// including the pinned sidebar's own canvas inspection response.
const assert = require("node:assert/strict");
const { writeFileSync } = require("node:fs");
const { join } = require("node:path");
const { setTimeout: delay } = require("node:timers/promises");
const { gzipSync } = require("node:zlib");
const vscode = require("vscode");
const metadata = require("./metadata.cjs");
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
  const { path, entry, axis, times, verify } = metadata.fixture(mode, name);
  const uri = vscode.Uri.file(path);
  writeFileSync(uri.fsPath, gzip ? gzipSync(new Uint8Array(bytes)) : new Uint8Array(bytes, 0, bytes.byteLength - Number(broken)));
  const [panel, duplicate] = await Promise.all([manager.open(uri, entry), manager.open(uri, entry)]);
  assert.equal(panel, duplicate);
  let latest, preview, rendered, shot, finding, reads = 0, stopped = false;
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
    if (message.type === "findingCaptured") finding = message.finding;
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

    await wait("metadata in " + mode, verify);
    const world = [gzip ? -76 : -14, -7.5, -12], first = gzip ? 100 : 87;
    const control = (action, value) => panel.webview.postMessage({ type: "imageControl", control: { action, value } });
    await control("position", { space: "physical", coordinates: world });
    await wait("physical navigation and JSON timing", () => latest.coordinates?.voxel.join() === "9,17,8" &&
      latest.signal?.x.at(-1) === times.at(-1) && latest.signal.voxel.join() === "9,17,8");
    assert.deepEqual(latest.coordinates.physical, world);
    assert.equal(latest.voxelValue, String(first));
    assert.deepEqual(latest.signal.values, Array.from({ length: 8 }, (_, i) => first + 4 * i));
    assert.deepEqual(latest.signal.x, times);
    await control("frame", 8);
    await wait("8th frame", () => latest.display.frame === 8);
    assert.equal(latest.voxelValue, String(first + 28));
    await inspect(state => state.controlsEnabled && state.signalDrawn && state.signalVisible &&
      state.frameValue === "8" && state.signalAxis.includes(axis));

    // Use an independent request ID so the host never opens its save dialog.
    await panel.webview.postMessage({ type: "captureScreenshot", request: "in-memory", imageName: "Synthetic" });
    await wait("in-memory PNG", () => shot);
    assert.deepEqual([...shot.subarray(0, 8)], [137,80,78,71,13,10,26,10]);
    const png = [shot.readUInt32BE(16), shot.readUInt32BE(20)];
    assert.ok(png.every(n => n >= 32));
    if (gzip) {
      await control("layout", "axial");
      await wait("axial display", () => latest.display.layout === "axial");
      await control("orientation", "radiological");
      await wait("radiological display", () => latest.display.orientation === "radiological");
      const source = { id: "phantom-reflected", revision: "v1" };
      const note = "Synthetic <QC> & follow-up";
      await panel.webview.postMessage({ type: "captureFinding", source, note });
      await wait("portable finding", () => finding);
      assert.deepEqual(finding.state.source, source);
      assert.deepEqual(finding.state.storedVoxel, [22,17,8]);
      assert.deepEqual(finding.state.worldMM, world);
      assert.deepEqual(finding.state.display,
        { layout: "axial", zoom: 1, window: [0,255], convention: "radiological" });
      assert.equal(finding.state.frame, 7);
      assert.equal(finding.value, 128);
      assert.ok(finding.note === note);
      // Outside all exposed resource roots. Only the optional trial runner
      // can export this synthetic pair before the extension is removed.
      writeFileSync(join(__dirname, "scan.nii"), new Uint8Array(bytes), { flag: "wx", mode: 0o600 });
      writeFileSync(join(__dirname, "finding.json"), JSON.stringify(finding), { flag: "wx", mode: 0o600 });
    }
    return { reads, axis, first, last: first + 28, seconds: latest.signal.x.at(-1), png };
  } finally {
    monitor.dispose();
    listener.dispose();
    panel.dispose();
  }
}

exports.run = async function() {
  const extension = vscode.Uri.file(__dirname);
  const provider = new ImageView(extension, metadata.load);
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
    for (const mode of ["plain", "cancel", "gzip", "truncated", "missing", "ambiguous"]) report[mode] = await trial(manager, sidebar, mode);
    return report;
  } finally {
    manager.dispose();
    provider.dispose();
    registration.dispose();
  }
};
