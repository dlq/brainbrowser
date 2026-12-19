// SPDX-License-Identifier: AGPL-3.0-or-later
import { createViewer } from "./vendor/viewer/index.mjs";
import { sample } from "./sample.mjs";

const viewer = createViewer(document.querySelector("#viewer"));
const play = document.querySelector("#play");
const frame = document.querySelector("#frame");
const status = document.querySelector("#status");

viewer.on("selection", point => {
  frame.valueAsNumber = point.frame + 1;
  document.querySelector("#counter").value = frame.value + " / " + point.frames;
  document.querySelector("#readout").value = "Voxel " + point.storedVoxel.join(", ") + " · Value " + point.value;
});
// Playback also stops at the end of the series or when the tab is hidden.
viewer.on("playback", event => {
  play.textContent = event.playing ? "Pause" : "Play";
});
play.onclick = () => viewer.playing ? viewer.pause() : viewer.play(1, "every-frame");
frame.oninput = async () => {
  try {
    await viewer.setFrame(frame.valueAsNumber - 1);
    status.textContent = "";
  } catch (error) {
    if (error.name === "AbortError") return;
    if (viewer.selection) frame.valueAsNumber = viewer.selection.frame + 1;
    status.textContent = "Could not change frames. Try again or reload the page.";
  }
};
window.addEventListener("pagehide", event => {
  if (!event.persisted) viewer.dispose();
});

try {
  const { frames } = await viewer.load(sample());
  frame.max = String(frames);
  play.disabled = frame.disabled = false;
  status.textContent = "";
} catch {
  status.textContent = "Could not load the sample. Reload the page to retry.";
}
