// SPDX-License-Identifier: AGPL-3.0-or-later
// Serve the installed viewer and synthetic case only to this WKWebView.
import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { installViewer } from "../embedding/install.mjs";
import { embeddingAssets } from "../verify-embedding.mjs";

const hostLabels = ["Neurological frame", "Radiological frame"];
const left = "axial slice 1. Left L, right R, top A, bottom P.";
const right = "axial slice 1. Left R, right L, top A, bottom P.";
const centre = "Stored voxel 2, 2, 1. Frame 0. Value 122.";
const shifted = "Stored voxel 3, 2, 1. Frame 0. Value 123.";
const picked = "Stored voxel 2, 0, 1. Frame 0. Value 102. Overlay frame 0. Value 9.";
const cut = centre + " Overlay frame 0. Value 0.";
const last = "Lightbox 3 of 3. axial slice 2. Left L, right R, top A, bottom P.";

function verify({ phase, nodes, changes }) {
  const mode = phase.split(" ")[0];
  const focused = { slices: left, frame: hostLabels[0],
    aim: "3D volume", volume: "3D volume", cutaway: "3D volume", lightbox: last }[mode];
  const panels = nodes.filter(n => n.AXKeyShortcutsValue);
  const sliders = nodes.filter(n => n.AXRole === "AXSlider");
  const regions = nodes.filter(n => n.AXSubrole === "AXLandmarkRegion");
  const live = nodes.filter(n => n.AXARIALive === "polite" || n.AXARIALive === "assertive");
  assert.deepEqual(regions.map(n => n.AXTitle), ["First", "Second"]);
  assert.deepEqual(nodes.filter(n => n.AXFocused).map(n => n.AXTitle), focused ? [focused] : []);
  if (mode === "disposed") {
    assert.equal(panels.length + sliders.length + live.length, 0);
    assert.ok(!nodes.some(n => n.readout));
    return;
  }
  assert.deepEqual(live.map(n => [n.AXARIALive, n.AXARIAAtomic]), [["polite", true], ["polite", true]]);
  const status = live.map(n => {
    const child = nodes[nodes.indexOf(n) + 1];
    return child?.depth > n.depth ? child.AXValue : "";
  });
  if (mode === "aim") {
    assert.match(status[0], /^Column \d+ of \d+, row \d+ of \d+\./);
    assert.equal(status[1], "");
  } else {
    assert.deepEqual(status, [{ slices: shifted, volume: picked, cutaway: cut }[mode] ?? "", ""]);
  }
  assert.deepEqual(sliders.map(n => n.AXTitle), hostLabels);
  for (const [index, node] of sliders.entries()) {
    const value = mode === "frame" && !index ? 2 : 1;
    assert.deepEqual([node.AXMinValue, node.AXValue, node.AXMaxValue], [1, value, 4]);
    assert.equal(node.AXValueDescription, "Frame " + value + " of 4");
    assert.match(node.readout, /^Arrow keys change frames/);
  }
  // WebKit can send separate notifications for the value and its description.
  if (mode === "frame") assert.ok(changes.length, "Missing AXValueChanged");
  for (const change of changes) assert.deepEqual(change, [hostLabels[0], mode === "frame" ? 2 : 1]);
  assert.equal(panels.at(-1).AXTitle, right);
  assert.ok(panels.at(-1).readout.startsWith(centre));
  assert.equal(panels.length, mode === "lightbox" ? 4 : 2);
  const active = panels[mode === "lightbox" ? 2 : 0];
  if (focused === "3D volume") {
    assert.equal(active.AXTitle, "3D volume");
    if (mode === "aim") {
      assert.match(active.AXKeyShortcutsValue, /Escape/);
      assert.ok(active.readout.includes(status[0]));
    } else {
      assert.ok(active.readout.startsWith(mode === "volume" ? picked : cut));
      if (mode === "cutaway") assert.match(active.readout, /Cutaway right posterior superior\./);
      assert.match(active.readout, /Arrow keys rotate/);
    }
  } else {
    assert.equal(active.AXTitle, mode === "lightbox" ? last : left);
    assert.match(active.AXKeyShortcutsValue, /ArrowRight/);
    if (mode === "lightbox") assert.match(active.AXKeyShortcutsValue, /Enter Space/);
    assert.ok(active.readout.startsWith({ ready: centre, slices: shifted,
      frame: "Stored voxel 3, 2, 1. Frame 1. Value 1123.",
      lightbox: "Stored voxel 2, 2, 2. Frame 0. Value 222." }[mode]));
  }
}

if (process.platform !== "darwin") {
  console.error("Requires macOS and the Xcode command line tools");
  process.exit(2);
}

const temp = mkdtempSync(join(tmpdir(), "brainbrowser-wk-"));
const server = createServer();
try {
  const host = join(temp, "check");
  execFileSync("xcrun", ["clang", "-fobjc-arc", "-framework", "AppKit", "-framework", "WebKit",
    "-framework", "ApplicationServices", "-framework", "Accessibility", "WebView.m", "-o", host], { cwd: import.meta.dirname });
  const dist = installViewer(temp);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const origin = "http://127.0.0.1:" + server.address().port;
  const url = origin + "/portal/tools/scan/";
  const files = embeddingAssets(dist, url);
  files.get(url + "host.mjs").body += "\n" + readFileSync(new URL("./probe.mjs", import.meta.url), "utf8");
  server.on("request", (request, response) => {
    const file = files.get(origin + request.url);
    if (request.method !== "GET" || !file) return response.writeHead(404).end();
    response.writeHead(200, { ...file.headers, "Content-Type": file.contentType }).end(file.body);
  });
  const { stdout, stderr } = await promisify(execFile)(host, [url], { timeout: 30000 });
  if (stderr) process.stderr.write(stderr);
  const snapshots = stdout.trim().split("\n").map(line => JSON.parse(line));
  assert.deepEqual(snapshots.map(s => s.phase.split(" ")[0]),
    ["ready", "slices", "frame", "aim", "volume", "cutaway", "lightbox", "disposed"]);
  for (const snapshot of snapshots) verify(snapshot);
  console.log("WKWebView passed macOS AX panel names, high-priority descriptions, frame notifications, " +
    "focus, live text, registered 3D picks, Lightbox and disposal. RGBA " +
    snapshots[4].phase + " and " + snapshots[5].phase);
} catch (failure) {
  if (failure.stderr) process.stderr.write(failure.stderr);
  if (!failure.stderr) console.error(failure);
  process.exitCode = failure.code === 2 ? 2 : 1;
} finally {
  server.close();
  server.closeAllConnections();
  rmSync(temp, { recursive: true, force: true });
}
