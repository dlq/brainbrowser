// SPDX-License-Identifier: AGPL-3.0-or-later
import { createViewer } from "./vendor/viewer/index.mjs";
import { sample } from "./sample.mjs";

const host = document.querySelector("#viewer");
const readout = document.querySelector("#readout");
const status = document.querySelector("#status");
const close = document.querySelector("#close");
let viewer;

function closeScan() {
  if (!viewer) return;
  viewer.dispose(); // Cancels pending loads and removes the canvases and subscriptions.
  viewer = undefined;
  readout.value = "";
  close.disabled = true;
}

async function openScan(source) {
  closeScan();
  const current = createViewer(host);
  viewer = current;
  close.disabled = false;
  status.textContent = "Opening scan…";
  current.on("selection", point => {
    readout.value = "Voxel " + point.storedVoxel.join(", ") + " · Value " + (point.value ?? "unavailable");
  });
  try {
    await current.load(source);
    if (current.disposed) return;
    status.textContent = source instanceof File ? "Local file" : "Synthetic NIfTI";
    // The load promise handles initial failures. A later fatal redraw can also clear the scan.
    current.on("error", ({ stage }) => {
      if (stage !== "load") return;
      closeScan();
      status.textContent = "The display was lost. Reopen the scan or load the sample.";
    });
  } catch {
    if (current.disposed) return; // The user already closed or replaced this scan.
    closeScan();
    status.textContent = "Could not open the scan. Check for a complete scalar .nii or .nii.gz file, or load the sample.";
  }
}

document.querySelector("#file").onchange = event => {
  const file = event.target.files[0];
  event.target.value = "";
  if (file) openScan(file);
};
document.querySelector("#sample").onclick = () => openScan(sample());
close.onclick = () => {
  closeScan();
  status.textContent = "Scan closed. Open a file or load the sample.";
  document.querySelector("#sample").focus();
};
window.addEventListener("pagehide", event => {
  if (!event.persisted) closeScan();
});
openScan(sample());
