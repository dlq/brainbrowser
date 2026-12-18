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
import { diffusionTable, rotateDiffusionByFrame, type DiffusionMotion } from "../build/geometry/acquisition.mjs";
import { createDisplacementField, type DisplacementFieldInput } from "../build/geometry/deformation.mjs";
import { decodeNifti, parseNiftiHeader, createNiftiSampler } from "../build/geometry/nifti-codec.mjs";
import { openNiftiSeries, type RangeReader, type SeriesOptions } from "../build/geometry/progressive.mjs";
import { createSnapshotReader, loadGzipNifti } from "../build/geometry/stream.mjs";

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
declare const motion: DiffusionMotion;
const table = diffusionTable(1, [{ frame: 0, bValue: 0, gradient: [0, 0, 0] }], "scanner");
rotateDiffusionByFrame(table, motion);
// @ts-expect-error A rotation needs its original acquisition frame identifier.
rotateDiffusionByFrame(table, { ...motion, rotations: [{ rotation: motion.rotations[0].rotation }] });

declare const grid: DisplacementFieldInput;
const field = createDisplacementField(grid);
const registration = { deformation: source, bToA: field };
createComparison(image, image, { registration }).probe({ ...probe, from: "b" });
reslice(image, plane, { registration, from: "b", frame: 0, interpolation: "linear" });
// @ts-expect-error A mapping can be unsupported even with a valid world point.
const mapped: Point = field.map([1, 2, 3]);
// @ts-expect-error The vectors are floating-point millimetres.
createDisplacementField({ ...grid, vectorsMM: new Int16Array(3) });
if (paired.registration !== "same-world" && "deformation" in paired.registration) {
  // @ts-expect-error The record contains the identity only, without live mapping data.
  createComparison(image, image, { registration: paired.registration });
}

declare const bytes: Uint8Array;
declare const reader: RangeReader;
declare const budget: SeriesOptions;
const header = parseNiftiHeader(bytes, reader.size);
const value: number = createNiftiSampler(header, bytes.subarray(header.info.offset))(0);
decodeNifti(bytes, "qform");
// @ts-expect-error A fixed header alone cannot establish the total file size.
parseNiftiHeader(bytes);
// @ts-expect-error Opening a random-access series requires an explicit budget.
openNiftiSeries(reader, { signal: budget.signal, chunkBytes: 256 });
const series = await openNiftiSeries(reader, budget);
await series.loadSlice(1, 2);
reslice(series, plane, { registration, frame: 1, interpolation: "nearest" });
// @ts-expect-error Nonresident samples can be unavailable.
const resident: number = series.sample(probe.position, 1);
const remote: number | null = await series.readVoxel(probe.position, 1, budget.signal);
// @ts-expect-error An asynchronous read must specify a frame.
series.readVoxel(probe.position);
const samples = await series.sampleSignal(probe.position, { maxSamples: 100, signal: budget.signal });
const signalValue: number | null = samples[0].value;
// @ts-expect-error A signal probe requires an explicit frame cap.
series.sampleSignal(probe.position, {});
series.dispose();

// A fetch Response is structurally compatible without DOM types in the package.
const snapshot: RangeReader<AbortSignal> = createSnapshotReader<AbortSignal>({
  size: bytes.length, etag: '"scan-1"',
  request: (headers, signal) => fetch("/scan.nii", { headers, signal })
});
declare const compressed: AsyncIterable<Uint8Array>;
declare const decodeStream: (input: AsyncIterable<Uint8Array>, signal: AbortSignal) => AsyncIterable<Uint8Array>;
const transfer = { ...budget, signal: new AbortController().signal, maxPreviewBytes: 0, decompress: decodeStream };
loadGzipNifti(compressed, { ...transfer, maxCompressedBytes: 1000, maxDecodedBytes: 4000 });
// @ts-expect-error A gzip stream must declare its expansion limit.
loadGzipNifti(compressed, { ...transfer, maxCompressedBytes: 1000 });
