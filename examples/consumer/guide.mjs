// SPDX-License-Identifier: AGPL-3.0-or-later
import { createViewer } from "./vendor/viewer/index.mjs";
import { example, measurement, sampleHash } from "./scans.mjs";

const panel = document.querySelector("[data-demo]");
const { demo, guide, source } = panel.dataset;
const host = panel.querySelector("#viewer");
const controls = panel.querySelector(".scans");
const status = panel.querySelector("#status");
const readout = panel.querySelector("#readout");
const expand = panel.querySelector("#expand");
const scan = example(source);
const viewer = createViewer(host);
const lifetime = new AbortController();
const { signal } = lifetime;
function dispose() {
  lifetime.abort();
  viewer.dispose();
}
window.addEventListener("pagehide", event => {
  if (!event.persisted) dispose();
});
function failed() {
  if (signal.aborted) return;
  dispose();
  controls.replaceChildren();
  host.replaceChildren();
  readout.value = "";
  expand.hidden = true;
  status.textContent = "Could not display this example. Reload to retry. The guide is available below.";
}
viewer.on("error", ({ stage }) => {
  if (stage === "load") failed();
});
viewer.on("selection", point => {
  readout.value = measurement(point, true);
  if (point.provisional) return;
  expand.href = "examples/index.html" + sampleHash(demo === "cutaway" ? "cutaway" : source, point);
  expand.hidden = false;
});
viewer.on("preview", point => {
  if (point.frames > 1) status.textContent = "First frame ready. Loading the rest of the signal…";
});

try {
  const [{ setup }] = await Promise.all([import("./" + demo + ".mjs"), scan.load(viewer)]);
  if (!signal.aborted) {
    status.textContent = "";
    await setup({ viewer, controls, status, readout, host, scan, signal, guide });
    if (!signal.aborted) panel.dataset.ready = "true";
  }
} catch {
  failed();
}
