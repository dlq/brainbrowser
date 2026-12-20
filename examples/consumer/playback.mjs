// SPDX-License-Identifier: AGPL-3.0-or-later
import { createViewer } from "./vendor/viewer/index.mjs";
import { example, followSample, loadSample, measurement, sampleHash, sampleRoute } from "./scans.mjs";

const host = document.querySelector("#viewer");
const viewer = createViewer(host);
const panel = host.closest(".preview");
const controls = panel?.querySelector(".view-tools .scans");
const play = document.querySelector("#play");
const frame = document.querySelector("#frame");
const status = document.querySelector("#status");
const counter = document.querySelector("#counter");
const readout = document.querySelector("#readout");
const reset = document.querySelector("#reset");
const choices = document.querySelectorAll("[data-scan]");
const expand = panel?.querySelector("#expand");
const openPoint = panel?.querySelector("#open-point");
let active, lifetime, restoreLayer, sampleKind;

// Loading clears the previous volume and overlay, but retains the slice layout.
viewer.on("loading", () => {
  if (viewer.display.layout === "sagittal") viewer.setDisplay({ layout: "three" });
});
viewer.on("selection", point => {
  frame.max = String(point.frames);
  frame.valueAsNumber = point.frame + 1;
  frame.setAttribute("aria-valuetext", "Frame " + frame.value + " of " + point.frames);
  counter.value = frame.value + " / " + point.frames;
  readout.value = measurement(point, true);
  if (panel && !point.provisional && point.origin !== "overlay") {
    const moved = point.origin === "position" || point.origin === "frame";
    const guide = panel.dataset.demo;
    const link = guide ? openPoint : expand;
    link.hidden = false;
    link.href = "examples/index.html" + (guide || moved ? sampleHash(sampleKind, point)
      : sampleKind === "bold" ? "#bold" : "");
  }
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
  controls?.replaceChildren();
  restoreLayer = undefined;
  play.disabled = frame.disabled = true;
  if (reset) reset.disabled = true;
  if (openPoint) openPoint.hidden = true;
  frame.value = "1";
  frame.removeAttribute("aria-valuetext");
  counter.value = readout.value = "";
  status.textContent = message;
}

viewer.on("error", ({ stage }) => {
  if (stage === "playback") stopped();
  if (stage === "load") clear("The display was lost. Reload the page to retry.");
});

const guides = {
  cutaway: { href: "cutaway.html", hint: "Drag to rotate. Move a crosshair to shift the cut planes." },
  surface: { href: "surface-link.html", hint: "Drag the cortex or use the arrow keys to rotate. Click a point to move the slice." }
};

async function openScan(kind, selection) {
  const guide = guides[kind];
  const scan = example(guide ? "t1" : kind);
  active = scan;
  clear("Opening " + scan.title + "…");
  lifetime = new AbortController();
  const { signal } = lifetime;
  if (panel) {
    for (const button of choices) button.setAttribute("aria-pressed", button.dataset.scan === kind);
    if (guide) panel.dataset.demo = kind;
    else delete panel.dataset.demo;
    panel.querySelector(".view-tools").hidden = !guide;
    panel.querySelector(".hint").textContent = guide?.hint ?? "";
    panel.querySelector(".planes").hidden = reset.hidden = !!guide;
    panel.querySelector(".timeline").hidden = kind !== "bold";
    sampleKind = kind === "surface" ? "t1" : kind;
    openPoint.textContent = kind === "surface" ? "Open T1 at this point" : "Open cutaway at this point";
    expand.href = guide?.href ?? (kind === "bold" ? "examples/index.html#bold" : "examples/index.html");
    expand.textContent = guide ? "Open guide" : "Open full viewer";
  } else {
    document.querySelector("#description").textContent = scan.description;
  }
  try {
    const { frames } = await loadSample(viewer, scan, selection);
    if (signal.aborted) return;
    if (guide) {
      status.textContent = kind === "surface" ? "Opening the left cortex…" : "Preparing the cutaway…";
      const { setup } = await import("./" + kind + ".mjs");
      if (!signal.aborted) await setup({ viewer, controls, host, status, signal });
      return;
    }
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
    if (guide && viewer.selection) {
      lifetime.abort();
      controls.replaceChildren();
      panel.querySelector(".view-tools").hidden = true;
      panel.querySelector(".planes").hidden = false;
      viewer.setDisplay({ layout: "three" });
      status.textContent = "Could not open this view. Showing the T1 slices. Select the view again to retry.";
      return;
    }
    clear(reset ? "Could not open this scan. Select a view to retry." : "Could not load the sample. Reload the page to retry.");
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
if (panel) {
  openScan("t1");
} else {
  const { kind, selection } = sampleRoute("bold");
  followSample(viewer, kind);
  openScan(kind, selection);
}
