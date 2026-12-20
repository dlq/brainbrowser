// SPDX-License-Identifier: AGPL-3.0-or-later
// These are public examples. Keep the offline kit independent of the MRI data.
const guides = {
  "getting-started": ["display", "Move the crosshair with the mouse or arrow keys. Reset returns to the centre of this T1 MRI."],
  controls: ["display", "Focus a slice and press the arrow keys. Changing the contrast keeps the same voxel and value."],
  "first-viewer": ["display", "The code below creates these linked slices. The layout, colour and contrast controls here belong to the demo."],
  reproducibility: ["review", "Save the current point, move the crosshair and restore the finding. Open Findings below to see the saved JSON."],
  integrations: ["display", "Try a single slice, three linked views or a lightbox in the same container."],
  troubleshooting: ["display", "Test the controls here. Change the contrast, then reset the view to recover the original image."],
  viewer: ["display", "Switch layouts, adjust contrast or try a different colour map. Page Up and Page Down move between slices."],
  embedding: ["pair", "Select a point in either copy of the scan. Close the second viewer and keep working in the first."],
  progressive: ["inspection", "The first fMRI frame appears before the signal is ready. Once loaded, choose any of the eight frames on the plot.", "bold"],
  review: ["review", "Save a point, move the crosshair and compare the measurements. Restore the finding to return to it."],
  inspection: ["inspection", "Select a voxel to plot its signal across eight fMRI frames. Pick a point on the plot to change frames.", "bold"],
  cutaway: ["cutaway", "Drag the brain to rotate it. Move a slice crosshair to shift the cut planes, or choose another corner."],
  "surface-link": ["surface", "Drag the cortex or use the arrow keys to rotate. Click the cortex to move the slice, or select a nearby voxel to highlight its closest vertex."],
  deformation: ["pair", "Move the left crosshair. The right view follows a demonstration displacement in millimetres on the same T1 scan."],
  webview: ["review", "Try saving and restoring a voxel in this browser before wiring the same actions into your editor."],
  portal: ["pair", "Try replacing one panel without losing the selection in the other. This example runs entirely in the browser."],
  classic: ["display", "Explore the modern slice controls here, then compare the classic viewers using the local examples below."],
  geometry: ["coordinates", "Pick a point to see how the geometry library maps stored indices to physical coordinates."],
  "nifti-affine": ["coordinates", "Follow the selected voxel from stored indices to RAS millimetres. Switching conventions changes the display."],
  "nifti-codec": ["coordinates", "Inspect a decoded T1 NIfTI-1 image. Each selection shows a stored index, a position in millimetres and a sample."],
  mgh: ["surface", "Drag the FreeSurfer surface to rotate it. Click a point to explore the matching brain.mgz, shown here as a cropped NIfTI."],
  dicom: ["coordinates", "Compare DICOM patient coordinates (LPS) with RAS on a known NIfTI image. This coordinate example runs without the DICOM plugin."],
  support: ["display", "Check your browser here. Focus a slice with Tab and move the crosshair with the arrow keys."],
  migration: ["coordinates", "Track one physical point as you change display convention. Check the stored indices and millimetres separately."]
};

export function guidePreview(key) {
  if (!Object.hasOwn(guides, key)) return "";
  const [demo, hint, scan = "t1"] = guides[key];
  const open = demo === "surface" ? "Open T1 at this point"
    : demo === "pair" ? "Open first point in viewer" : "Open full viewer";
  return `<section class="preview" data-guide="${key}" data-demo="${demo}" data-source="${scan}" aria-label="Interactive MRI example">
    <p>${hint}</p>
    <div class="scans" role="group" aria-label="Viewer controls"></div>
    <div class="scan">
      <div id="viewer"></div>
      <output id="readout" aria-live="off"></output>
      <div id="status" role="status">Opening ${scan === "bold" ? "resting-state fMRI" : "T1 MRI"}…</div>
    </div>
    <div class="credit">MRI by <a href="https://doi.org/10.5281/zenodo.22697454">Schaefer et al.</a> ·
      <a href="https://github.com/dfsp-spirit/sub-01-derived#license">CC0</a>
      <a href="examples.html#scan-sources">Scan sources</a>
      <a id="expand" href="examples/index.html" hidden>${open}</a>
    </div>
  </section>
  <script type="module" src="examples/guide.mjs"></script>`;
}
