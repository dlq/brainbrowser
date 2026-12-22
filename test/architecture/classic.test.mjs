// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import policy from "../../module-boundaries.json" with { type: "json" };
import { checkClassic } from "./classic.mjs";

const root = new URL("../../", import.meta.url);
const src = "src/brainbrowser/";
const plugin = "src/plugins/dicom.js";
const gifti = src + "workers/gifti.worker.js";

test("first-party classic scripts depend only on their own bundle and declared globals", () => {
  // The classic build supplies pako and SAX. The surface viewer embeds Three.js r69.
  const vendor = new Set([src + "lib/pako.js", src + "workers/gifti-reader.js", src + "surface-viewer/lib/three.js"]);
  for (const directory of [src, "src/plugins/"]) {
    for (const name of readdirSync(new URL(directory, root), { recursive: true })) {
      const file = directory + name.replaceAll("\\", "/");
      if (!file.endsWith(".js") || vendor.has(file)) continue;
      checkClassic(file, readFileSync(new URL(file, root), "utf8"), policy.classic);
    }
  }
});

test("classic checks distinguish code from comments, strings and local names", () => {
  checkClassic(src + "surface-viewer.js", `
    // window.CBRAIN
    function setup(CBRAIN) { return CBRAIN["BrainBrowser.VolumeViewer"]; }
    BrainBrowser.SurfaceViewer.modules.demo = setup;
  `, policy.classic);
});

test("classic dependencies cannot cross viewer, host, plugin or worker boundaries", () => {
  for (const [file, code] of [
    [src + "lib/loader.js", "BrainBrowser.VolumeViewer.start()"],
    [src + "volume-viewer.js", "BrainBrowser?.['SurfaceViewer']"],
    [src + "surface-viewer/modules/loading.js", "const { VolumeViewer } = BrainBrowser"],
    [src + "volume-viewer.js", "window.daikon.Parser"],
    [plugin, "BrainBrowser.SurfaceViewer"],
    [plugin, "window.CBRAIN.load()"],
    [plugin, "globalThis.CBRAIN.load()"],
    [src + "surface-viewer.js", "BIDSExplorer.index()"],
    [src + "surface-viewer.js", "import('../viewer/index.mjs')"],
    [src + "lib/loader.js", "require('../examples/demo')"],
    [src + "workers/deindex.worker.js", "importScripts('gifti-reader.js')"],
    [gifti, "importScripts(input.url + 'other.js')"],
    [gifti, "importScripts(input.url + 'gifti-reader.js')"],
    [gifti, "importScripts('other/' + 'gifti-reader.js')"],
    [gifti, "self.BrainBrowser"],
    [gifti, "document.body"]
  ]) {
    assert.throws(() => checkClassic(file, code, policy.classic), /cannot depend on/, file + " " + code);
  }
});
