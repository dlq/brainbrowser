// SPDX-License-Identifier: AGPL-3.0-or-later
export { validateAffine, toMillimeters } from "./affine.mjs";
export type { CheckedAffine, InvalidReason, Matrix, MatrixInput, SpatialUnits } from "./affine.mjs";
export { selectNiftiAffine } from "./nifti-affine.mjs";
export type { NiftiTransform } from "./nifti-affine.mjs";
export { createClassicImage, type ClassicVolume } from "./classic.mjs";
export { createScalarImage, type ScalarImage, type ImageAffine } from "./scalar-image.mjs";
export { decodeMgh, type MghImage } from "./mgh.mjs";
export { createNiftiGeometry } from "./nifti-volume.mjs";
export type { NiftiGeometry, NiftiVolume, NiftiTiming } from "./nifti-volume.mjs";
export { decodeNifti, parseNiftiHeader, niftiHeaderSize, createNiftiSampler } from "./nifti-codec.mjs";
export type { NiftiHeader } from "./nifti-codec.mjs";
export { createVoxelGeometry } from "./voxel-geometry.mjs";
export type { Location, Point, Position, VoxelGeometry } from "./voxel-geometry.mjs";
export { captureViewerState, parseViewerState, restoreViewerState } from "./viewer-state.mjs";
export type { DisplayState, SourceRef, ViewerSelection, ViewerState } from "./viewer-state.mjs";
export { captureFinding, parseFinding, verifyFinding } from "./finding.mjs";
export type { Finding } from "./finding.mjs";
export { createComparison } from "./comparison.mjs";
export { createDisplacementField } from "./deformation.mjs";
export type { DisplacementField, DisplacementFieldInput, DeformationRegistration } from "./deformation.mjs";
export type {
  Comparison,
  ComparisonOptions,
  ComparisonProbe,
  ComparisonReadout,
  ComparisonResult,
  ComparisonVolume,
  Registration
} from "./comparison.mjs";
export { capturePairedFinding, parsePairedFinding, verifyPairedFinding } from "./paired-finding.mjs";
export type {
  PairedFinding,
  PairedFindingOptions,
  PairedFindingSources,
  PairedFindingView,
  SavedRegistration
} from "./paired-finding.mjs";
export { createGridSampler, reslice } from "./reslice.mjs";
export type { ResliceOptions, ReslicePlane, ResliceResult, ResliceVolume } from "./reslice.mjs";
export { checkerboard, compareLandmarks, differencePlane, segmentationBoundaries } from "./qc.mjs";
export type { Landmark, LandmarkReport, LandmarkResidual } from "./qc.mjs";
export { loadProgressiveNifti, openNiftiSeries } from "./progressive.mjs";
export type {
  CancellationSignal,
  NiftiSeries,
  ProgressiveHeader,
  ProgressiveOptions,
  RangeReader,
  SeriesOptions,
  SignalOptions
} from "./progressive.mjs";
export { createSnapshotReader, loadGzipNifti, loadNiftiStream } from "./stream.mjs";
export type { SnapshotOptions, SnapshotResponse, GzipOptions, StreamOptions } from "./stream.mjs";
export { measureVoxel } from "./measurement.mjs";
export type { MeasurementReport } from "./measurement.mjs";
export { inspectFrame, temporalEnvelope } from "./temporal.mjs";
export type { TemporalBin, TemporalEvent, TemporalExtremum, TemporalFrame, TemporalSeries } from "./temporal.mjs";
export {
  diffusionTable,
  inspectContrasts,
  reorderDiffusion,
  rotateDiffusion,
  rotateDiffusionByFrame
} from "./acquisition.mjs";
export type {
  ContrastEntry,
  ContrastParameter,
  ContrastReadout,
  DiffusionFrame,
  DiffusionInput,
  DiffusionMotion,
  Rotation
} from "./acquisition.mjs";
export { createSurfaceLink } from "./surface-link.mjs";
export type { SurfaceLink, SurfaceLinkOptions, SurfaceMesh, SurfaceProbe } from "./surface-link.mjs";
export { createSurfaceReview, parseSurfaceFinding } from "./surface-finding.mjs";
export type { SurfaceReview, SurfaceReviewOptions, SurfaceSelection, SurfaceFinding } from "./surface-finding.mjs";
