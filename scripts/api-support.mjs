// SPDX-License-Identifier: AGPL-3.0-or-later
// Only the standalone geometry preview exposes these implementation details.
// Keep the compatibility checks and the generated API reference in agreement.
export const internalHelpers = ["parseNiftiPrefix", "abortReason", "loadSequentialNifti"];
export const previewHelpers = [
  "checkedRegistration", "mapRegisteredPoint", "registeredPosition",
  "checkedDeformation", "displacedPoint", "displacement",
  "plainText", "createSampledNiftiGeometry", "sourceRef", "nearestTransformed"
];

// The combined reference covers two packages with overlapping exports.
// Classify the call itself, including the high-level viewer's 3D controls.
export function supportNote(name) {
  if (internalHelpers.includes(name) || previewHelpers.includes(name)) {
    return "Implementation helper. Use the geometry root in new applications.";
  }
  if (["createVolumeView", "defaultVolumeDisplay", "faceOctant", "viewer.setVolume",
    "viewer.volumeMode", "VolumeDisplay", "VolumeCamera", "VolumeMode", "Octant"].includes(name)) {
    return "Experimental 3D API. Keep a slice fallback available.";
  }
}
