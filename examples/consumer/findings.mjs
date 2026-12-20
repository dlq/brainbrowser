// SPDX-License-Identifier: AGPL-3.0-or-later
import { createViewer, language, measurement } from "./viewer.mjs";
import { example, followSample, loadSample, sampleRoute } from "./scans.mjs";

// The host identifies the exact input. Change the revision if the data changes.
const { kind, selection } = sampleRoute();
const scan = example(kind);
const { source, title } = scan;
const viewer = createViewer(document.querySelector("#viewer"));
const save = document.querySelector("#save");
const restore = document.querySelector("#restore");
const record = document.querySelector("#record");
const status = document.querySelector("#status");
const sample = document.querySelector("#sample");

// The static T1 and the time series use different grids.
if (kind === "t1") {
  const playback = document.querySelector('nav a[href="./playback.html"]');
  playback.removeAttribute("data-follow");
  playback.textContent = "Try fMRI playback";
}
followSample(viewer, kind);

viewer.on("selection", point => {
  document.querySelector("#readout").value = measurement(point);
  sample.textContent = title + (point.frames > 1 ? " · Frame " + (point.frame + 1) + " of " + point.frames : "");
});
save.onclick = () => {
  const finding = viewer.captureFinding(source);
  record.textContent = JSON.stringify(finding, null, 2);
  record.closest("details").hidden = false;
  restore.disabled = false;
  status.textContent = "Saved voxel " + language.list(finding.state.storedVoxel) + " with value " + language.number(finding.value) + ".";
};
restore.onclick = async () => {
  try {
    const finding = await viewer.restoreFinding(source, JSON.parse(record.textContent));
    status.textContent = "Verified and restored voxel " + language.list(finding.state.storedVoxel) + ".";
  } catch (error) {
    if (error.name === "AbortError" || !viewer.selection) return;
    status.textContent = "Could not verify this finding against the sample. Save a new finding and try again.";
  }
};
window.addEventListener("pagehide", event => {
  if (!event.persisted) viewer.dispose();
});

try {
  await loadSample(viewer, scan, selection);
  save.disabled = false;
  status.textContent = "";
  viewer.on("error", ({ stage }) => {
    if (stage !== "load") return;
    save.disabled = restore.disabled = true;
    sample.textContent = "";
    document.querySelector("#readout").value = "";
    status.textContent = "The display was lost. Reload the page to retry.";
  });
} catch {
  sample.textContent = "";
  document.querySelector("#readout").value = "";
  status.textContent = "Could not load the sample. Reload the page to retry.";
}
