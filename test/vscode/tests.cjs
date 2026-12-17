// SPDX-License-Identifier: AGPL-3.0-or-later
const vscode = require("vscode");
const { readFileSync, writeFileSync } = require("node:fs");
const { randomBytes } = require("node:crypto");
const { join } = require("node:path");
const assert = require("node:assert/strict");

exports.run = async function() {
  const dist = vscode.Uri.file(join(__dirname, "../host/node_modules/@brainbrowser/viewer/dist"));
  const root = vscode.Uri.file(__dirname);
  const panel = vscode.window.createWebviewPanel("brainbrowserTest", "Synthetic viewer test", vscode.ViewColumn.One,
    { enableScripts: true, localResourceRoots: [root, dist] });
  const { webview } = panel;
  const nonce = randomBytes(18).toString("hex");
  const src = webview.asWebviewUri(vscode.Uri.joinPath(root, "web.js"));
  const viewer = webview.asWebviewUri(vscode.Uri.joinPath(dist, "viewer", "index.mjs"));
  let timer;
  try {
    const result = await new Promise((resolve, reject) => {
      timer = setTimeout(() => reject(new Error("Webview did not reply")), 45000);
      webview.onDidReceiveMessage(message => {
        if (message.type === "ready") {
          const data = Uint8Array.from(readFileSync(join(__dirname, "fixture.nii"))).buffer;
          webview.postMessage({ type: "image", data }).then(sent => {
            if (!sent) reject(new Error("Webview unavailable"));
          }, reject);
        } else if (message.type === "done") resolve(message);
        else reject(new Error("Failed webview check at " + message.stage + " (" + message.name + ")"));
      });
      webview.html = `<!doctype html><html lang="en"><head><meta charset="utf-8">
        <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src ${webview.cspSource} 'nonce-${nonce}'; worker-src 'none'; connect-src 'none'; base-uri 'none';">
        <meta name="viewer" content="${viewer}"></head>
        <body><main></main><script nonce="${nonce}" src="${src}"></script></body></html>`;
    });
    assert.deepEqual(result.values, [321,1321,2321,3321]);
    assert.deepEqual(result.index, [1,2,3]);
    assert.deepEqual(result.ras, [4,1,3]);
    assert.equal(result.remaining, 0);
    assert.equal(result.png, "image/png");
    assert.equal(result.replayed, 3321);
    assert.equal(result.violations, 0);
    assert.equal(result.panels, result.gpu ? 4 : 3);
    writeFileSync(join(__dirname, "verified.json"), JSON.stringify({
      version: vscode.version, platform: process.platform, ...result
    }));
  } finally {
    clearTimeout(timer);
    panel.dispose();
  }
};
