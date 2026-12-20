// SPDX-License-Identifier: AGPL-3.0-or-later
import { faceOctant } from "./vendor/viewer/volume3d.mjs";

export async function setup({ viewer, controls, status, host, signal, window: intensity = [32, 125] }) {
  controls.innerHTML = `
    <button type="button" aria-pressed="true">Cutaway</button>
    <select aria-label="Cut corner"></select>
    <button type="button">Reset view</button>
    <button type="button" hidden>Retry 3D</button>`;
  const [toggle, corner, reset, retry] = controls.children;
  const centre = viewer.selection.storedVoxel;
  // The same RAS signs point the camera at the corner we remove.
  const corners = [];
  for (const z of [1, -1]) for (const y of [1, -1]) for (const x of [1, -1]) {
    const name = [x > 0 ? "Right" : "Left", y > 0 ? "Front" : "Back", z > 0 ? "Top" : "Bottom"];
    corner.add(new Option(name.join(" · ")));
    corners.push([x, y, z]);
  }

  let cut = true;
  function showControls(active) {
    if (signal.aborted || !viewer.selection) return;
    const focused = document.activeElement;
    host.classList.toggle("cutaway-active", active);
    toggle.hidden = corner.hidden = reset.hidden = !active;
    retry.hidden = active;
    status.textContent = active ? "" : "3D needs WebGL2. You can still explore the linked slices.";
    if (controls.contains(focused) && focused.hidden) (active ? toggle : retry).focus();
  }

  async function draw(faceCut = true) {
    if (signal.aborted || !viewer.selection) return;
    const signs = corners[corner.selectedIndex];
    toggle.setAttribute("aria-pressed", String(cut));
    corner.disabled = !cut;
    // Size the canvas before the first render. Toggling preserves a hand-rotated camera.
    host.classList.add("cutaway-active");
    const settings = { cutaway: cut ? signs : null, cutawaySpace: "rasVoxel", window: intensity };
    if (faceCut) settings.camera = faceOctant(signs, 1.65);
    try {
      showControls(await viewer.setVolume("alongside", settings));
    } catch {
      showControls(false);
    }
  }

  toggle.addEventListener("click", () => {
    cut = !cut;
    return draw(false);
  }, { signal });
  corner.addEventListener("change", () => draw(), { signal });
  reset.addEventListener("click", () => {
    cut = true;
    corner.selectedIndex = 0;
    viewer.setPosition({ space: "storedVoxel", xyz: centre });
    return draw();
  }, { signal });
  retry.addEventListener("click", () => draw(), { signal });
  const unsubscribe = viewer.on("error", ({ stage }) => {
    if (stage === "volume") showControls(false);
  });
  signal.addEventListener("abort", () => {
    unsubscribe();
    host.classList.remove("cutaway-active");
  }, { once: true });
  await draw();
}
