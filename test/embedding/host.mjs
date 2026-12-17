// SPDX-License-Identifier: AGPL-3.0-or-later
// The runner serves this host and only the modules in the installed tarball.
import { createViewer } from "./vendor/viewer/index.mjs";

const bytes = new Uint8Array(await (await fetch("./ramp.nii")).arrayBuffer());
const errors = [];

async function mount(id, colorMap, convention) {
  const host = document.getElementById(id);
  const output = host.querySelector("output");
  const viewer = createViewer(host, { display: { layout: "axial", colorMap, convention, window: [0, 255] } });
  const lifetime = new AbortController();
  // The host owns the timeline. Use the native slider's keyboard handling
  // and reflect committed frames, including automatic playback, on focus.
  const label = host.appendChild(document.createElement("label"));
  label.textContent = convention === "neurological" ? "Neurological frame" : "Radiological frame";
  const frame = label.appendChild(document.createElement("input"));
  frame.type = "range";
  frame.min = "1";
  // Include the range in WebKit's default keyboard navigation.
  frame.tabIndex = 0;
  frame.setAttribute("aria-description", "Arrow keys change frames. Home and End go to the first and last.");
  frame.disabled = true;
  const off = viewer.on("selection", point => {
    output.value = String(point.value);
    frame.max = String(point.frames);
    frame.value = String(point.frame + 1);
    frame.setAttribute("aria-valuetext", "Frame " + frame.value + " of " + point.frames);
    frame.disabled = point.frames < 2;
  });
  frame.addEventListener("input", async () => {
    try { await viewer.setFrame(frame.valueAsNumber - 1); }
    catch (error) {
      if (error.name === "AbortError" || lifetime.signal.aborted) return;
      if (viewer.selection) frame.value = String(viewer.selection.frame + 1);
      errors.push("seek");
    }
  }, { signal: lifetime.signal });
  lifetime.signal.addEventListener("abort", () => label.remove(), { once: true });
  viewer.on("error", event => {
    if (event.stage === "load") {
      output.value = "";
      frame.disabled = true;
      frame.removeAttribute("aria-valuetext");
    }
    errors.push(event.stage);
  });
  const source = {
    size: bytes.length,
    async read(offset, length, signal) {
      if (source.hold) {
        source.hold = false;
        // Keep the request alive until explicitly released, even after
        // cancellation, to reproduce a host transport returning late.
        source.signal = signal;
        await new Promise(resolve => { source.release = resolve; });
      }
      return bytes.slice(offset, offset + length);
    }
  };
  await viewer.load(source, { mode: "paged", signal: lifetime.signal, maxBytes: 704, chunkBytes: 160 });
  return { viewer, source, lifetime, off };
}

const primary = () => mount("a", "gray", "neurological");
const [a, b] = await Promise.all([primary(), mount("b", "hot", "radiological")]);
window.embedding = { a, b, primary, errors };
