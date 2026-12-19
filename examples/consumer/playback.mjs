// SPDX-License-Identifier: AGPL-3.0-or-later
import { createViewer } from "./vendor/viewer/index.mjs";
import { sample } from "./sample.mjs";

const viewer = createViewer(document.querySelector("#viewer"));
const play = document.querySelector("#play");
const frame = document.querySelector("#frame");
const status = document.querySelector("#status");
const counter = document.querySelector("#counter");
const readout = document.querySelector("#readout");

viewer.on("selection", point => {
  frame.valueAsNumber = point.frame + 1;
  frame.setAttribute("aria-valuetext", "Frame " + frame.value + " of " + point.frames);
  counter.value = frame.value + " / " + point.frames;
  readout.value = "Voxel " + point.storedVoxel.join(", ") + " · Value " + point.value;
});
// Playback also stops at the end of the series or when the tab is hidden.
viewer.on("playback", event => {
  play.textContent = event.playing ? "Pause" : "Play";
});
function stopped() {
  status.textContent = "Playback stopped. Frame " + frame.value + " is still selected. Try Play again or reload the page.";
}
play.onclick = () => {
  status.textContent = "";
  try {
    if (viewer.playing) viewer.pause();
    else viewer.play(1, "every-frame");
  } catch {
    stopped();
  }
};
frame.oninput = async () => {
  try {
    await viewer.setFrame(frame.valueAsNumber - 1);
    status.textContent = "";
  } catch (error) {
    if (error.name === "AbortError" || !viewer.selection) return;
    frame.valueAsNumber = viewer.selection.frame + 1;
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
  viewer.on("error", ({ stage }) => {
    if (stage === "playback") stopped();
    if (stage === "load") {
      play.disabled = frame.disabled = true;
      frame.removeAttribute("aria-valuetext");
      counter.value = readout.value = "";
      status.textContent = "The display was lost. Reload the page to retry.";
    }
  });
} catch {
  status.textContent = "Could not load the sample. Reload the page to retry.";
}
