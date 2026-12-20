// SPDX-License-Identifier: AGPL-3.0-or-later
import { createViewer } from "./vendor/viewer/index.mjs";
import { example, measurement } from "./scans.mjs";

const viewer = createViewer(document.querySelector("#viewer"));
const play = document.querySelector("#play");
const frame = document.querySelector("#frame");
const status = document.querySelector("#status");
const counter = document.querySelector("#counter");
const readout = document.querySelector("#readout");
const reset = document.querySelector("#reset");
const choices = document.querySelectorAll("[data-scan]");
let active, lifetime, restoreLayer;

viewer.on("selection", point => {
  frame.max = String(point.frames);
  frame.valueAsNumber = point.frame + 1;
  frame.setAttribute("aria-valuetext", "Frame " + frame.value + " of " + point.frames);
  counter.value = frame.value + " / " + point.frames;
  readout.value = measurement(point, true);
});
viewer.on("preview", point => {
  if (point.frames > 1) status.textContent = "First frame ready. Loading the rest for playback…";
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
    else viewer.play(active.fps, "every-frame");
  } catch {
    stopped();
  }
};
frame.oninput = () => seek(frame.valueAsNumber - 1);
async function seek(index) {
  try {
    await viewer.setFrame(index);
    status.textContent = "";
  } catch (error) {
    if (error.name === "AbortError" || !viewer.selection) return;
    frame.valueAsNumber = viewer.selection.frame + 1;
    status.textContent = "Could not change frames. Try again or reload the page.";
  }
}
window.addEventListener("pagehide", event => {
  if (event.persisted) return;
  lifetime?.abort();
  viewer.dispose();
});

function clear(message) {
  lifetime?.abort();
  restoreLayer = undefined;
  play.disabled = frame.disabled = true;
  if (reset) reset.disabled = true;
  frame.value = "1";
  frame.removeAttribute("aria-valuetext");
  counter.value = readout.value = "";
  status.textContent = message;
}

viewer.on("error", ({ stage }) => {
  if (stage === "playback") stopped();
  if (stage === "load") clear("The display was lost. Reload the page to retry.");
});

async function openScan(kind) {
  const scan = example(kind);
  active = scan;
  clear("Opening " + scan.title + "…");
  lifetime = new AbortController();
  const { signal } = lifetime;
  if (reset) {
    for (const button of choices) button.setAttribute("aria-pressed", button.dataset.scan === kind);
    document.querySelector(".timeline").hidden = kind !== "bold";
    document.querySelector("#expand").href = kind === "bold" ? "examples/playback.html" : "examples/index.html";
  } else {
    document.querySelector("#description").textContent = scan.description;
  }
  try {
    const { frames } = await scan.load(viewer);
    if (signal.aborted) return;
    status.textContent = "";
    if (scan.showSignal) {
      try {
        const { showSignal } = await import("./signal.mjs");
        if (signal.aborted) return;
        const anchor = document.querySelector(".timeline") ?? readout;
        const restore = await showSignal({ viewer, scan, anchor, status, signal, seek });
        if (signal.aborted) return;
        restoreLayer = restore;
      } catch {
        if (signal.aborted) return;
        status.textContent = "The signal plot is unavailable. You can still play the original frames.";
      }
    }
    if (reset) reset.disabled = false;
    play.disabled = frame.disabled = frames < 2;
  } catch {
    if (active !== scan || viewer.disposed) return;
    clear(reset ? "Could not open this scan. Select a scan to retry." : "Could not load the sample. Reload the page to retry.");
  }
}

for (const button of choices) button.onclick = () => openScan(button.dataset.scan);
if (reset) reset.onclick = async () => {
  viewer.pause();
  try {
    await viewer.reset();
    status.textContent = "";
    restoreLayer?.();
  } catch (error) {
    if (error.name !== "AbortError") status.textContent = "Could not reset the view. Select a scan to retry.";
  }
};
openScan(reset ? "t1" : "bold");
