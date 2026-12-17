// SPDX-License-Identifier: AGPL-3.0-or-later
const vscode = require("vscode");
const { existsSync, readFileSync, writeFileSync } = require("node:fs");
const { randomBytes } = require("node:crypto");
const { join } = require("node:path");
const assert = require("node:assert/strict");

exports.run = async function() {
  const remote = vscode.env.remoteName !== undefined;
  if (remote) {
    assert.equal(vscode.env.remoteName, "brainbrowser");
    assert.equal(process.env.BB_SERVER_PROCESS, "loopback");
    const extension = vscode.extensions.getExtension("local.brainbrowser-smoke");
    assert.equal(extension.extensionKind, vscode.ExtensionKind.Workspace);
  }
  const dist = vscode.Uri.file(join(__dirname, "../host/node_modules/@brainbrowser/viewer/dist"));
  const root = vscode.Uri.file(join(__dirname, "assets"));
  const panel = vscode.window.createWebviewPanel("brainbrowserTest", "Synthetic viewer test", vscode.ViewColumn.One,
    { enableScripts: true, localResourceRoots: [root, dist] });
  const { webview } = panel;
  const nonce = randomBytes(18).toString("hex");
  const src = webview.asWebviewUri(vscode.Uri.joinPath(root, "web.js"));
  const viewer = webview.asWebviewUri(vscode.Uri.joinPath(dist, "viewer", "index.mjs"));
  const snapshot = randomBytes(16).toString("hex");
  const bytes = Uint8Array.from(readFileSync(join(__dirname, "fixture.nii")));
  const live = existsSync(join(__dirname, "transfer.cjs")) && require("./transfer.cjs").createTransfer();
  let reads = 0, initialBytes = 0, mounted = false;
  let timer;
  try {
    if (remote) {
      assert.match(src.authority, /^vscode-remote\+/);
      assert.match(viewer.authority, /^vscode-remote\+/);
    }
    const result = await new Promise((resolve, reject) => {
      timer = setTimeout(() => reject(new Error("Webview did not reply")), live ? 80000 : 45000);
      const send = payload => webview.postMessage(payload).then(sent => {
        if (!sent) reject(new Error("Webview unavailable"));
      }, reject);
      webview.onDidReceiveMessage(message => {
        if (message.type === "ready") {
          send({ type: "image", snapshot, size: bytes.length, inputs: live ? live.inputs : undefined });
        } else if (live && (message.type === "read" || message.type === "cancel") && message.snapshot !== snapshot) {
          live.receive(message, send).catch(reject);
        } else if (message.type === "read") {
          const { id, offset, length } = message;
          if (message.snapshot !== snapshot || id !== reads + 1 || id > 64 ||
              !Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(length) ||
              length < 1 || length > 280 || offset > bytes.length - length) {
            return reject(new Error("Invalid snapshot request"));
          }
          if (!mounted) {
            if (offset !== initialBytes) return reject(new Error("Unexpected initial range"));
            initialBytes += length;
          }
          reads++;
          send({ type: "bytes", snapshot, id, data: bytes.slice(offset, offset + length).buffer });
        } else if (message.type === "mounted") {
          mounted = true;
        } else if (message.type === "done") resolve(message);
        else reject(new Error("Failed webview check at " + message.stage + " (" + message.name + ")"));
      });
      webview.html = `<!doctype html><html lang="en"><head><meta charset="utf-8">
        <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src ${webview.cspSource} 'nonce-${nonce}'; worker-src 'none'; connect-src 'none'; base-uri 'none';">
        <meta name="viewer" content="${viewer}"></head>
        <body><main></main><script nonce="${nonce}" src="${src}"></script></body></html>`;
    });
    assert.ok(mounted);
    assert.equal(initialBytes, 352 + 5 * 7 * 4 * 2);
    assert.deepEqual(result.values, [321,1321,2321,3321]);
    assert.deepEqual(result.index, [1,2,3]);
    assert.deepEqual(result.ras, [4,1,3]);
    assert.equal(result.remaining, 0);
    // Axial radiological order puts j=2 and j=4 at x=96 and 160 in
    // the 256px tile. Window [3000,3400] maps 3321 and 3341 to 205 and 217.
    assert.deepEqual(result.png, ["image/png", 768, 256, 205,205,205,255, 217,217,217,255]);
    // One 34 px caption row under a square quad or the three fallback slices.
    assert.deepEqual(result.size, result.gpu ? [734,768] : [768,290]);
    assert.equal(result.colorMap, "hot");
    assert.equal(result.replayed, 3321);
    assert.equal(result.violations, 0);
    assert.equal(result.panels, result.gpu ? 4 : 3);
    if (live) {
      result.transfer = live.report();
      assert.equal(result.stream.length, 2);
      assert.ok(result.stream[0].cancelMS >= 0);
      assert.equal(result.stream[1].seekMS.length, 24);
      assert.ok(result.stream[1].visibleMS < result.stream[1].readyMS);
    }
    if (existsSync(join(__dirname, "explorer.cjs"))) result.explorer = await require("./explorer.cjs").run();
    writeFileSync(join(__dirname, "verified.json"), JSON.stringify({
      ...result, version: vscode.version, platform: process.platform, remote, initialBytes, reads
    }));
  } finally {
    clearTimeout(timer);
    if (live) live.close();
    panel.dispose();
  }
};
