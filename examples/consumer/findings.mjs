// SPDX-License-Identifier: AGPL-3.0-or-later
import { createViewer } from "./vendor/viewer/index.mjs";
import { example, measurement } from "./scans.mjs";

// The host identifies the exact input. Change the revision if the data changes.
const { source, load, title } = example("t1");
const viewer = createViewer(document.querySelector("#viewer"));
const save = document.querySelector("#save");
const restore = document.querySelector("#restore");
const record = document.querySelector("#record");
const status = document.querySelector("#status");

viewer.on("selection", point => {
  document.querySelector("#readout").value = measurement(point);
});
save.onclick = () => {
  const finding = viewer.captureFinding(source);
  record.textContent = JSON.stringify(finding, null, 2);
  document.querySelector("details").hidden = false;
  restore.disabled = false;
  status.textContent = "Saved voxel " + finding.state.storedVoxel.join(", ") + " with value " + finding.value + ".";
};
restore.onclick = async () => {
  try {
    const finding = await viewer.restoreFinding(source, JSON.parse(record.textContent));
    status.textContent = "Verified and restored voxel " + finding.state.storedVoxel.join(", ") + ".";
  } catch (error) {
    if (error.name === "AbortError" || !viewer.selection) return;
    status.textContent = "Could not verify this finding against the sample. Save a new finding and try again.";
  }
};
window.addEventListener("pagehide", event => {
  if (!event.persisted) viewer.dispose();
});

try {
  await load(viewer);
  save.disabled = false;
  status.textContent = title;
  viewer.on("error", ({ stage }) => {
    if (stage !== "load") return;
    save.disabled = restore.disabled = true;
    document.querySelector("#readout").value = "";
    status.textContent = "The display was lost. Reload the page to retry.";
  });
} catch {
  status.textContent = "Could not load the sample. Reload the page to retry.";
}
