// SPDX-License-Identifier: AGPL-3.0-or-later
export { validateAffine, toMillimeters } from "./affine.mjs";
export type { CheckedAffine, InvalidReason, Matrix, MatrixInput, SpatialUnits } from "./affine.mjs";
export { selectNiftiAffine } from "./nifti-affine.mjs";
export type { NiftiTransform } from "./nifti-affine.mjs";
export { createNiftiGeometry } from "./nifti-volume.mjs";
export type { NiftiGeometry, NiftiVolume } from "./nifti-volume.mjs";
export { createVoxelGeometry } from "./voxel-geometry.mjs";
export type { Location, Point, Position, VoxelGeometry } from "./voxel-geometry.mjs";
export { captureViewerState, parseViewerState, restoreViewerState } from "./viewer-state.mjs";
export type { DisplayState, SourceRef, ViewerSelection, ViewerState } from "./viewer-state.mjs";
export { captureFinding, parseFinding, verifyFinding } from "./finding.mjs";
export type { Finding } from "./finding.mjs";
export { createComparison } from "./comparison.mjs";
export type {
  Comparison, ComparisonOptions, ComparisonProbe, ComparisonReadout,
  ComparisonResult, ComparisonVolume, Registration
} from "./comparison.mjs";
