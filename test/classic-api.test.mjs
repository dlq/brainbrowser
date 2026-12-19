// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import test from "node:test";
import { classicEntries } from "../scripts/classic-api.mjs";

const root = resolve(import.meta.dirname, "..");
const entries = classicEntries(root);
const byId = new Map(entries.map(entry => [entry.id, entry]));

test("classic reference preserves every named source record and gives each a unique anchor", () => {
  const dir = join(root, "src", "brainbrowser");
  const expected = [];
  for (const path of readdirSync(dir, { recursive: true })) {
    if (!path.endsWith(".js")) continue;
    const code = readFileSync(join(dir, path), "utf8");
    for (const [, name] of code.matchAll(/@name +([^\r\n]+)/g)) {
      expected.push("src/brainbrowser/" + path.replaceAll("\\", "/") + " " + name.trim());
    }
  }
  const actual = entries.filter(e => e.raw).map(e => e.path + " " + e.raw);
  assert.deepEqual(actual.sort(), expected.sort());
  assert.equal(byId.size, entries.length);
  for (const { id, description, line } of entries) {
    assert.match(id, /^[a-z0-9-]+$/);
    assert.ok(description && line > 0, id);
  }
});

test("classic signatures and event names reflect the public objects in both viewers", () => {
  const signatures = [
    "BrainBrowser.utils.createDataURL(data, mime_type)", "BrainBrowser.VolumeViewer.start(element, callback)",
    "BrainBrowser.SurfaceViewer.start(element, callback, options)", "viewer.annotations.add(vertex, data, options)",
    "viewer.loadVolume(volume_description, callback)", "viewer.loadModelFromURL(url, options)",
    "viewer.setClearColor(color, alpha)", "volume.worldToVoxel(x, y, z)", "volume.voxelToWorld(i, j, k)",
    "BrainBrowser.VolumeViewer.volume_loaders.nifti1(description, callback)",
    "BrainBrowser.VolumeViewer.volume_loaders.dicom.createSampler(volume, createVoxelGeometry)"
  ];
  for (const signature of signatures) assert.ok(entries.some(e => e.signature === signature), signature);
  for (const group of ["volume-viewer", "surface-viewer"]) {
    assert.ok(byId.get(group + "-start").signature);
    assert.equal(byId.get(group + "-viewer-dispose").signature, "viewer.dispose()");
  }
  assert.match(byId.get("surface-viewer-viewer-event-zoom").description, /event.zoom/);
  assert.match(byId.get("volume-viewer-panel-event-zoom").description, /zoom/);
  assert.match(byId.get("brainbrowser-object-addeventlistener").returns[0].text, /unsubscribe/i);
  assert.ok(byId.get("volume-viewer-viewer").property.some(p => p.name === "volumes"));
  const load = byId.get("volume-viewer-viewer-loadvolume");
  assert.match(load.param[0].text, /onError/);
  assert.match(load.description, /header_url/);
});
