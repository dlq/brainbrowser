// SPDX-License-Identifier: AGPL-3.0-or-later
import { language } from "./viewer.mjs";
import { readScalarImage } from "./vendor/viewer/index.mjs";
import { createSliceView, normalizeSliceDisplay } from "./vendor/viewer/slices.mjs";

// Only for the two pinned, co-registered excerpts. The original 3 mm grid
// continues to own every pick, keyboard step, time series and measurement.
export async function showAnatomy(viewer, signal, unavailable) {
  const url = new URL("./anatomy.nii.gz", import.meta.url);
  const image = await readScalarImage(async stop => {
    const response = await fetch(url, { signal: stop });
    if (!response.ok || !response.body) throw Error("Missing T1 reference");
    return response.body;
  }, { signal, compression: "gzip" });
  signal.throwIfAborted();
  const bold = viewer.image;
  const aligned = bold.dimensions.every((n, i) => image.dimensions[i] === n * 3) &&
    [[0, 0, 0], bold.dimensions.map(n => n - 1)].every(xyz => {
      const world = bold.locate({ space: "storedVoxel", xyz }).worldMM;
      const location = image.locate({ space: "worldMM", xyz: world });
      return location.storedVoxel.every((n, i) => n === 3 * xyz[i] + 1);
    });
  if (!aligned) throw Error("Unexpected reference grid");
  const host = document.createElement("div");
  host.className = "anatomy";
  host.inert = true;
  host.setAttribute("aria-hidden", "true");
  const settings = normalizeSliceDisplay({ window: [25, 245] });
  const slices = createSliceView(host, () => {}, undefined, undefined, language);
  let point;
  function update(selection) {
    if (host.hidden || selection.storedVoxel.join(",") === point) return;
    slices.draw(image, { space: "worldMM", xyz: selection.worldMM }, 0, settings);
    point = selection.storedVoxel.join(",");
  }
  // A lost reference canvas must never interrupt BOLD navigation.
  const off = viewer.on("selection", update);
  function dispose() {
    off();
    slices.dispose();
    host.remove();
    signal.removeEventListener("abort", dispose);
  }
  host.addEventListener("contextlost", () => {
    dispose();
    unavailable();
  }, { capture: true, once: true });
  signal.addEventListener("abort", dispose, { once: true });
  try {
    update(viewer.selection);
  } catch (error) {
    dispose();
    throw error;
  }
  document.querySelector("#viewer .brainbrowser-planes").append(host);
  return visible => {
    host.hidden = !visible;
    if (visible) update(viewer.selection);
  };
}
