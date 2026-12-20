// SPDX-License-Identifier: AGPL-3.0-or-later
import { showSignal } from "./signal.mjs";

export async function setup(options) {
  const { viewer, controls, status, signal } = options;
  const { frames } = viewer.selection;
  const label = document.createElement("label");
  const frame = document.createElement("input");
  const count = document.createElement("output");
  frame.type = "range";
  frame.min = "1";
  frame.max = String(frames);
  label.append("Frame", frame);
  controls.append(label, count);

  function update(point) {
    frame.valueAsNumber = point.frame + 1;
    count.value = frame.value + " / " + frames;
    frame.setAttribute("aria-valuetext", "Frame " + frame.value + " of " + frames);
  }
  async function seek(index) {
    try {
      await viewer.setFrame(index);
    } catch (error) {
      if (signal.aborted || error.name === "AbortError" || !viewer.selection) return;
      frame.valueAsNumber = viewer.selection.frame + 1;
      status.textContent = "Could not change frames. Try again.";
    }
  }
  frame.addEventListener("input", () => seek(frame.valueAsNumber - 1), { signal });
  signal.addEventListener("abort", viewer.on("selection", update), { once: true });
  update(viewer.selection);
  await showSignal({ ...options, anchor: options.readout, seek });
}
