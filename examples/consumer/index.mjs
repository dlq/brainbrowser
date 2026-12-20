// SPDX-License-Identifier: AGPL-3.0-or-later
import { createViewer, language, measurement } from "./viewer.mjs";
import { example, loadSample, sampleRoute } from "./scans.mjs";
import { attachTools } from "./workspace.mjs";

const byId = id => document.getElementById(id);
const status = byId("status"), feedback = byId("feedback");
const host = byId("viewer"), close = byId("close");
const initial = sampleRoute();
let lifetime;

function closeScan() {
  lifetime?.abort();
  lifetime = undefined;
  byId("readout").value = feedback.textContent = byId("precision").textContent = "";
  byId("tools").hidden = byId("inspector").hidden = close.disabled = true;
}

async function openScan(file, { kind, selection, cutaway } = {}) {
  closeScan();
  lifetime = new AbortController();
  const { signal } = lifetime;
  const viewer = createViewer(host);
  signal.addEventListener("abort", () => viewer.dispose(), { once: true });
  close.disabled = false;
  status.textContent = file ? "Reading scan…" : "Opening sample…";
  // Local findings live only for this particular load. Never use the filename as an identifier.
  const scan = file ? {
    title: "Local file", source: { id: "local", revision: crypto.getRandomValues(new Uint32Array(4)).join("-") }, fps: 2
  } : example(kind);

  viewer.on("selection", point => {
    const second = point.overlay?.source.id === "comparison" && point.overlay;
    byId("readout").value = measurement(point) +
      (second ? " · B " + (Number.isFinite(second.value) ? language.number(Number(second.value.toPrecision(6))) : "unavailable") : "");
    byId("precision").textContent = "Stored voxel " + language.list(point.storedVoxel) +
      " · Frame index " + point.frame + " · Value " + language.number(point.value) +
      (point.worldMM ? " · RAS " + language.list(point.worldMM.map(n => Number(n.toFixed(3)))) + " mm" : " · Storage coordinates only");
  });
  viewer.on("preview", () => {
    feedback.textContent = "First frame ready. Reading the rest of the scan…";
  });
  try {
    if (file) await viewer.load(file);
    else await loadSample(viewer, scan, selection);
  } catch {
    if (signal.aborted) return;
    closeScan();
    status.textContent = file
      ? "Could not open the scan. Check for a complete scalar .nii or .nii.gz file within the 256 MiB decoded limit, or load the sample."
      : "Could not open the sample. Try loading it again or open a local file.";
    return;
  }
  if (signal.aborted) return;
  const { frames, dimensions } = viewer.image;
  status.textContent = (file ? scan.title : "Sample · " + scan.title) + " · " + dimensions.join(" × ") +
    " · " + frames + (frames === 1 ? " frame" : " frames");
  feedback.textContent = "";
  byId("tools").hidden = byId("inspector").hidden = false;
  viewer.on("error", ({ stage }) => {
    if (stage === "load") {
      closeScan();
      status.textContent = "The display was lost. Reopen the scan or load the sample.";
    }
  });
  attachTools({ viewer, host, scan, signal, feedback, cutaway });
}

byId("file").onchange = event => {
  const file = event.target.files[0];
  event.target.value = "";
  if (file) openScan(file);
};
byId("sample").onclick = () => openScan(null, {
  kind: initial.kind === "synthetic" ? "synthetic" : "t1", cutaway: initial.cutaway
});
byId("bold").hidden = initial.kind === "synthetic";
byId("bold").onclick = () => openScan(null, { kind: "bold" });
close.onclick = () => {
  closeScan();
  status.textContent = "Scan closed. Open a file or load the sample.";
  byId("sample").focus();
};
window.addEventListener("pagehide", event => {
  if (!event.persisted) closeScan();
});
openScan(null, initial);
