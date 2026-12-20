// SPDX-License-Identifier: AGPL-3.0-or-later
export function setup({ viewer, controls, host, guide, status }) {
  controls.innerHTML = `
    <select aria-label="Layout">
      <option value="three">Three planes</option><option value="lightbox">Lightbox</option>
      <option value="axial">Axial</option><option value="coronal">Coronal</option>
      <option value="sagittal">Sagittal</option>
    </select>
    <select aria-label="Colour map">
      <option value="gray">Grayscale</option><option value="viridis">Viridis</option>
      <option value="hot">Hot</option>
    </select>
    <label>Contrast <input type="range" min="30" max="240" step="5" value="150"></label>
    <button type="button">Reset</button>`;
  const [layout, palette] = controls.querySelectorAll("select");
  const contrast = controls.querySelector("input");
  function change() {
    const half = contrast.valueAsNumber / 2;
    host.classList.toggle("single", !["three", "lightbox"].includes(layout.value));
    viewer.setDisplay({
      layout: layout.value, colorMap: palette.value, window: [75 - half, 75 + half],
      lightbox: { plane: "axial", first: 52, count: 9, step: 12 }
    });
  }
  layout.onchange = palette.onchange = contrast.oninput = change;
  controls.querySelector("button").onclick = async () => {
    try {
      await viewer.reset();
      layout.value = "three";
      palette.value = "gray";
      contrast.value = "150";
      change();
      status.textContent = "";
    } catch (error) {
      if (error.name !== "AbortError") status.textContent = "Could not reset the view. Reload to retry.";
    }
  };
  if (guide === "viewer") layout.value = "lightbox";
  if (guide === "integrations") palette.value = "viridis";
  change();
}
