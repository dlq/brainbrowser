// SPDX-License-Identifier: AGPL-3.0-or-later
import { language } from "./viewer.mjs";
import { readScalarImage } from "./vendor/viewer/index.mjs";
import { setup as showCutaway } from "./cutaway.mjs";
import { showSignal } from "./signal.mjs";

const el = id => document.getElementById(id);

// Keep all tools on the same mounted viewer until Close or a new file.
export function attachTools({ viewer, host, scan, signal, feedback, cutaway }) {
  const on = (id, event, fn) => el(id).addEventListener(event, fn, { signal });
  const report = text => { if (!signal.aborted) feedback.textContent = text; };
  const volume = el("volume"), controls = el("corners");
  let view;
  function toggle3D() {
    const open = !view;
    view?.abort();
    view = open ? new AbortController() : null;
    controls.hidden = !open;
    volume.setAttribute("aria-pressed", String(open));
    report("");
    if (open) {
      showCutaway({ viewer, host, controls, signal: view.signal, status: feedback, window: null });
    } else {
      controls.replaceChildren();
      viewer.setVolume("off").catch(() => report("Could not close 3D. Try reopening the file."));
    }
  }
  on("volume", "click", toggle3D);
  if (cutaway) toggle3D();

  el("timeline").hidden = viewer.image.frames < 2;
  const changes = viewer.image.frames > 1 ? playback(viewer, scan, signal, on, report, feedback) : null;
  const compare = attachComparison(viewer, on, signal, changes);
  const record = el("record"), saved = el("saved");
  on("save", "click", () => {
    try {
      viewer.pause();
      const finding = viewer.captureFinding(scan.source);
      record.textContent = JSON.stringify(finding, null, 2);
      el("restore").disabled = saved.hidden = false;
      report("Saved voxel " + language.list(finding.state.storedVoxel) + " at frame " + (finding.state.frame + 1) + " in this tab.");
    } catch {
      report("Select a voxel with a value to save a finding.");
    }
  });
  on("restore", "click", async () => {
    viewer.pause();
    try {
      const result = await viewer.restoreFinding(scan.source, JSON.parse(record.textContent), { signal });
      if (signal.aborted) return;
      // restoreFinding returns to slices. Retire the old cutaway controls too.
      if (view) toggle3D();
      if (el("compare-panel").hidden) changes?.();
      else compare();
      report("Verified and restored voxel " + language.list(result.state.storedVoxel) + " at frame " + (result.state.frame + 1) + ".");
    } catch (error) {
      if (error.name !== "AbortError") report("Could not verify this finding. Save a new point.");
    }
  });

  on("png", "click", async () => {
    try {
      viewer.pause();
      const blob = await viewer.exportPNG({ panels: "visible" });
      if (signal.aborted) return;
      const a = document.createElement("a");
      const url = URL.createObjectURL(blob);
      a.href = url;
      a.download = "brainbrowser.png";
      a.click();
      if (host.querySelector(".anatomy:not([hidden])")) {
        report("The PNG shows the 3 mm fMRI and change map. The 1 mm reference is for on-screen viewing only.");
      }
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      report("Could not save a PNG. Check the display and try again with slices only.");
    }
  });

  signal.addEventListener("abort", () => {
    view?.abort();
    volume.setAttribute("aria-pressed", "false");
    controls.replaceChildren();
    controls.hidden = saved.hidden = el("restore").disabled = true;
    saved.open = false;
    record.textContent = "";
    el("timeline").hidden = true;
  }, { once: true });
}

function playback(viewer, scan, signal, on, report, feedback) {
  const frame = el("frame"), play = el("play");
  const count = viewer.image.frames;
  frame.max = String(count);
  play.textContent = "Play";
  function update(point) {
    frame.valueAsNumber = point.frame + 1;
    frame.setAttribute("aria-valuetext", "Frame " + frame.value + " of " + count + ", frame index " + point.frame);
    el("counter").value = frame.value + " / " + count;
    el("time").textContent = point.timeSeconds === null ? "" : language.duration(point.timeSeconds);
  }
  update(viewer.selection);
  viewer.on("selection", update);
  viewer.on("playback", ({ playing }) => { play.textContent = playing ? "Pause" : "Play"; });
  viewer.on("error", ({ stage }) => {
    if (stage === "playback") report("Playback stopped. Try Play again or step through frames.");
  });
  async function seek(index) {
    viewer.pause();
    try {
      await viewer.setFrame(index);
    } catch (error) {
      if (signal.aborted || error.name === "AbortError") return;
      update(viewer.selection);
      report("Could not change frames. Try another frame.");
    }
  }
  on("frame", "input", () => seek(frame.valueAsNumber - 1));
  on("play", "click", () => {
    if (viewer.playing) viewer.pause();
    else viewer.play(scan.fps, "every-frame");
  });
  // The plot is quantitative. Never apply the sample's display thresholds to a chosen file.
  return showSignal({ viewer, scan,
    anchor: el("readout"), signal, seek, status: feedback });
}

// Only a user who knows the registration can assert that two scans share a space.
function attachComparison(viewer, on, signal, changes) {
  const panel = el("compare-panel"), input = el("second"), status = el("comparison");
  const registered = el("registered"), remove = el("remove");
  let image, job, range;
  function clear() {
    job?.abort();
    job = image = null;
    if (!signal.aborted && viewer.selection?.overlay) viewer.setOverlay(null);
    remove.disabled = true;
    status.textContent = "";
  }
  function apply() {
    if (!image) return;
    const kind = el("style").value;
    try {
      viewer.setOverlay({
        image, registration: "same-world", source: { id: "comparison", revision: "in-tab" },
        frame: image.frames === 1 ? 0 : "linked", opacity: el("opacity").valueAsNumber / 100,
        style: kind === "scalar"
          ? { kind, interpolation: "nearest", window: range, colorMap: "viridis" }
          : { kind, color: [255, 105, 188] }
      });
      status.textContent = "Local image B · " + (image.frames === 1 ? "Single frame" : "Linked by frame index") +
        " · Slices only. Findings and the signal plot use A.";
    } catch {
      resetComparison();
      status.textContent = "Could not compare these images. Check world coordinates and frame counts.";
    }
  }
  function resetComparison() {
    clear();
    registered.checked = false;
    input.disabled = true;
  }
  on("compare", "click", () => {
    panel.hidden = !panel.hidden;
    el("compare").setAttribute("aria-expanded", String(!panel.hidden));
    if (panel.hidden) resetComparison();
    changes?.(!panel.hidden);
  });
  on("registered", "change", () => {
    input.disabled = !registered.checked;
    if (input.disabled) clear();
  });
  on("second", "change", async () => {
    const file = input.files[0];
    input.value = "";
    if (!file || !registered.checked) return;
    clear();
    input.disabled = true;
    const request = job = new AbortController();
    status.textContent = "Opening image B…";
    remove.disabled = false;
    try {
      const next = await readScalarImage(file, { signal: request.signal });
      if (request.signal.aborted) return;
      if (next.frames !== 1 && next.frames !== viewer.image.frames) {
        resetComparison();
        status.textContent = "Choose a single frame or a series with the same frame count as A.";
        return;
      }
      image = next;
      range = displayWindow(next);
      apply();
    } catch {
      if (request.signal.aborted) return;
      resetComparison();
      status.textContent = "Could not open B. Choose a complete scalar NIfTI file.";
    }
  });
  on("remove", "click", resetComparison);
  on("style", "change", apply);
  on("opacity", "input", apply);
  signal.addEventListener("abort", () => {
    resetComparison();
    panel.hidden = true;
    el("style").value = "scalar";
    el("opacity").value = "55";
    el("compare").setAttribute("aria-expanded", "false");
  }, { once: true });
  return apply;
}

// Estimate a display range on a coarse grid. Measurements always use the source samples.
function displayWindow(image) {
  let low = Infinity, high = -Infinity;
  const [nx, ny, nz] = image.dimensions;
  const step = n => Math.ceil(n / 24);
  for (let k = 0; k < nz; k += step(nz)) for (let j = 0; j < ny; j += step(ny)) {
    for (let i = 0; i < nx; i += step(nx)) {
      const v = image.sample({ space: "storedVoxel", xyz: [i, j, k] }, 0);
      if (!Number.isFinite(v)) continue;
      low = Math.min(low, v);
      high = Math.max(high, v);
    }
  }
  return low < high ? [low, high] : [0, 1];
}
