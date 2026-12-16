import { selectNiftiAffine } from "../build/geometry/nifti-affine.mjs";
import { createNiftiGeometry, type NiftiVolume } from "../build/geometry/nifti-volume.mjs";
import { createVoxelGeometry, type Point } from "../build/geometry/voxel-geometry.mjs";
import { captureViewerState, restoreViewerState, type SourceRef } from "../build/geometry/viewer-state.mjs";
import { captureFinding, verifyFinding, type Finding } from "../build/geometry/finding.mjs";
import { createComparison, type ComparisonProbe } from "../build/geometry/comparison.mjs";
import { capturePairedFinding, type PairedFindingOptions } from "../build/geometry/paired-finding.mjs";
import { reslice, type ReslicePlane } from "../build/geometry/reslice.mjs";
import { differencePlane } from "../build/geometry/qc.mjs";
import { createSurfaceLink } from "../build/geometry/surface-link.mjs";
import { temporalEnvelope } from "../build/geometry/temporal.mjs";
import { diffusionTable } from "../build/geometry/acquisition.mjs";

const transform = selectNiftiAffine({
  xyztUnits: 10,
  sform: { code: 1, matrix: [[-2, 0, 0, -32], [0, 2.5, 0, -50], [0, 0, 3, -36]] }
});
const geometry = createVoxelGeometry([32, 40, 24], transform);
const point = geometry.locate({ space: "rasVoxel", xyz: [9, 17, 8] });
declare function sample(storedIndex: Point): number;
if (point.nearestStoredVoxel) sample(point.nearestStoredVoxel);
if (point.worldMM) geometry.locate({ space: "worldMM", xyz: point.worldMM });
// @ts-expect-error A potentially missing sample cannot be read unconditionally.
sample(point.nearestStoredVoxel);
// @ts-expect-error Stored and RAS voxel positions must be distinguished.
geometry.locate({ space: "voxel", xyz: [9, 17, 8] });
// @ts-expect-error Only three spatial dimensions belong here.
createVoxelGeometry([32, 40, 24, 8], transform);

declare const volume: NiftiVolume;
const image = createNiftiGeometry(volume, "qform");
const intensity: number | null = image.sample({ space: "rasVoxel", xyz: [9, 17, 8] }, 3);
if (intensity !== null) intensity.toFixed(1);
// @ts-expect-error Out-of-bounds samples are nullable.
const unsafe: number = image.sample({ space: "storedVoxel", xyz: [0, 0, 0] });
// @ts-expect-error The selector accepts NIfTI transform names, not coordinate spaces.
createNiftiGeometry(volume, "worldMM");

declare const source: SourceRef;
const probe: ComparisonProbe = { from: "a", position: { space: "rasVoxel", xyz: [9, 17, 8] }, frameA: 3, frameB: 0 };
const state = captureViewerState(image, { source, position: probe.position, frame: probe.frameA });
const finding: Finding = verifyFinding(image, source, captureFinding(image, source, state));
restoreViewerState(image, source, finding.state);
// @ts-expect-error A source ID by itself cannot identify a revision.
verifyFinding(image, { id: source.id }, finding);
// @ts-expect-error A captured finding is immutable.
finding.value = 0;
// @ts-expect-error Differences can be unavailable even for a valid probe.
const difference: number = createComparison(image, image).probe(probe).difference;

declare const options: PairedFindingOptions;
const paired = capturePairedFinding(image, image, options);
// @ts-expect-error A paired finding retains a static side selection.
paired.view.flickerSide = "b";
declare const plane: ReslicePlane;
const sampled = reslice(image, plane, { registration: "same-world", frame: 0, interpolation: "linear" });
// @ts-expect-error Plane dimensions do not establish registration.
reslice(image, plane, { frame: 0, interpolation: "nearest" });
// @ts-expect-error Signed differences require confirmed comparable units.
differencePlane(sampled, sampled, { commonUnits: false });
// @ts-expect-error A finite spatial cutoff must be supplied.
createSurfaceLink(null, image, { registration: "same-world" });
// @ts-expect-error An all-missing temporal bin has no maximum.
temporalEnvelope([null], 1)[0].max.frame;
// @ts-expect-error Gradient coordinates have three components.
diffusionTable(1, [{ frame: 0, bValue: 1000, gradient: [1, 0] }], "scanner");
