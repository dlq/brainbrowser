// SPDX-License-Identifier: AGPL-3.0-or-later
import { createViewer, language } from "./viewer.mjs";
import { createDisplacementField } from "./vendor/geometry/index.mjs";

export async function setup({ viewer, host, guide, controls, signal, status }) {
  const mapping = guide === "deformation";
  const panel = document.createElement("div");
  host.append(panel);
  viewer.setDisplay({ layout: "axial" });
  let second;
  function close() {
    second?.dispose();
    second = undefined;
    panel.hidden = true;
  }
  signal.addEventListener("abort", close, { once: true });

  async function mount() {
    panel.hidden = false;
    second = createViewer(panel, { display: {
      layout: mapping ? "axial" : "sagittal", colorMap: mapping ? "gray" : "viridis"
    } });
    // The second mount borrows the first viewer's resident image until disposal.
    await second.load(viewer.image);
  }
  await mount();
  if (signal.aborted) return;
  if (!mapping) {
    controls.innerHTML = '<button type="button">Close second viewer</button>';
    const toggle = controls.firstElementChild;
    toggle.onclick = async () => {
      toggle.disabled = true;
      try {
        if (second) close();
        else await mount();
        status.textContent = "";
      } catch {
        close();
        if (!signal.aborted) status.textContent = "Could not reopen the second viewer. Try again.";
      } finally {
        toggle.textContent = second ? "Close second viewer" : "Reopen second viewer";
        toggle.disabled = false;
      }
    };
    return;
  }

  // A known constant field on a 2×2×2 grid enclosing the MRI. Only the
  // point moves. No registration is inferred and no scan is warped.
  controls.innerHTML = '<label>Rightward shift <input type="range" min="-25" max="25" value="15"></label><output></output>';
  const slider = controls.querySelector("input");
  const delta = controls.querySelector("output");
  let field;
  function map(point) {
    const target = field.map(point.worldMM);
    const sample = target && viewer.image.sample({ space: "worldMM", xyz: target });
    if (sample == null) {
      second.setDisplay({ cursor: false });
      status.textContent = "Mapped point outside the scan.";
      return;
    }
    second.setDisplay({ cursor: true });
    second.setPosition({ space: "worldMM", xyz: target });
    status.textContent = "Mapped voxel " + language.list(second.selection.storedVoxel) + " · Value " + language.number(sample);
  }
  function update() {
    const dx = slider.valueAsNumber;
    const vectorsMM = new Float32Array(24);
    for (let i = 0; i < vectorsMM.length; i += 3) vectorsMM[i] = dx;
    field = createDisplacementField({
      dimensions: [2, 2, 2], vectorsMM,
      affineMM: [[400, 0, 0, -200], [0, 400, 0, -200], [0, 0, 400, -200]]
    });
    delta.value = dx + " mm";
    map(viewer.selection);
  }
  panel.inert = true;
  viewer.on("selection", map);
  slider.oninput = update;
  update();
}
