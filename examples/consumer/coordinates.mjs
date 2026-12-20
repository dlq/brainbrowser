// SPDX-License-Identifier: AGPL-3.0-or-later
import { fixed, separator } from "./viewer.mjs";
export function setup({ viewer, controls, host, guide, signal }) {
  controls.innerHTML = `
    <button type="button" value="neurological" aria-pressed="true">Neurological</button>
    <button type="button" value="radiological" aria-pressed="false">Radiological</button>`;
  for (const button of controls.children) {
    button.onclick = () => {
      viewer.setDisplay({ convention: button.value });
      for (const item of controls.children) item.setAttribute("aria-pressed", item === button);
    };
  }
  const coords = document.createElement("output");
  coords.className = "coordinates";
  coords.setAttribute("aria-live", "off");
  host.after(coords);
  function update({ worldMM }) {
    const format = xyz => xyz.map(n => fixed(n, 2)).join(separator) + " mm";
    coords.value = "RAS " + format(worldMM);
    if (guide === "dicom") {
      const [r, a, s] = worldMM;
      coords.value += " · LPS " + format([-r, -a, s]);
    }
  }
  viewer.on("selection", update);
  signal.addEventListener("abort", () => coords.remove(), { once: true });
  update(viewer.selection);
}
