// SPDX-License-Identifier: AGPL-3.0-or-later
import { createViewer } from "./vendor/viewer/index.mjs";
import { watchPanels } from "./panels.mjs";

const bytes = new Uint8Array(await (await fetch("./ramp.nii")).arrayBuffer());
const stats = { mounts: 0, disposed: 0, callbacks: 0, stale: 0, errors: [] };
const items = new WeakMap();

function mount(panel, signal) {
  const output = panel.querySelector("output");
  const viewer = createViewer(panel, { display: { layout: "axial", window: [0, 255] } });
  const item = { viewer, signal };
  items.set(panel, item);
  stats.mounts++;
  const off = viewer.on("selection", point => {
    if (!panel.isConnected) stats.stale++;
    output.value = String(point.value);
  });
  // Page-wide control registered by the host, outside BrainBrowser.
  window.addEventListener("pause-panels", () => {
    stats.callbacks++;
    viewer.pause();
  }, { signal });
  signal.addEventListener("abort", () => {
    off();
    viewer.dispose();
    stats.disposed++;
  }, { once: true });
  const source = {
    size: bytes.length,
    async read(start, length, stop) {
      if (item.hold) {
        item.hold = false;
        item.request = stop;
        await new Promise(resolve => { item.release = resolve; });
      }
      return bytes.slice(start, start + length);
    }
  };
  viewer.load(source, { signal, mode: "paged", chunkBytes: 160, maxBytes: 704 })
    .catch(error => { if (!signal.aborted) stats.errors.push(error.name); });
}

window.portal = {
  stats, stop: watchPanels(document.body, mount),
  get: id => items.get(document.querySelector("#" + id + " [data-brainbrowser]")),
  pauseAll() {
    const before = stats.callbacks;
    window.dispatchEvent(new Event("pause-panels"));
    return stats.callbacks - before;
  }
};
