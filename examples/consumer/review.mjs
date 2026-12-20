// SPDX-License-Identifier: AGPL-3.0-or-later
export async function setup({ viewer, controls, status, scan, signal }) {
  const save = document.createElement("button");
  const restore = document.createElement("button");
  const comparison = document.createElement("output");
  save.type = restore.type = "button";
  save.textContent = "Save finding";
  restore.textContent = "Restore finding";
  restore.disabled = true;
  comparison.className = "finding-comparison";
  comparison.setAttribute("aria-live", "off");
  controls.append(save, restore, comparison);
  let saved;

  // Both points are voxel centres in the same scan's physical space.
  function compare(point) {
    if (!saved) return;
    const origin = saved.state.worldMM;
    const offset = origin && point.worldMM
      ? Math.hypot(...point.worldMM.map((value, i) => value - origin[i])).toFixed(1) + " mm from saved voxel"
      : "Distance unavailable";
    const difference = Number((point.value - saved.value).toFixed(3));
    const change = Number.isFinite(point.value)
      ? "Value change " + (difference > 0 ? "+" : "") + difference
      : "Value unavailable";
    comparison.value = offset + " · " + change;
  }

  save.addEventListener("click", () => {
    try {
      saved = viewer.captureFinding(scan.source);
      compare(viewer.selection);
      restore.disabled = false;
      status.textContent = "Saved voxel " + saved.state.storedVoxel.join(", ") +
        " with value " + saved.value + ". Move the crosshair to compare.";
    } catch {
      status.textContent = "Could not save this point. Select a voxel with a value.";
    }
  }, { signal });

  restore.addEventListener("click", async () => {
    try {
      const finding = saved;
      const result = await viewer.restoreFinding(scan.source, finding, { signal });
      if (signal.aborted || saved !== finding) return;
      status.textContent = "Verified and restored voxel " + result.state.storedVoxel.join(", ") +
        " with value " + result.value + ".";
    } catch (error) {
      if (signal.aborted || error.name === "AbortError" || !viewer.selection) return;
      status.textContent = "Could not verify this point. Save a new finding and try again.";
    }
  }, { signal });
  signal.addEventListener("abort", viewer.on("selection", compare), { once: true });
}
