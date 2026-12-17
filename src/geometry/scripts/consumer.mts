// SPDX-License-Identifier: AGPL-3.0-or-later
import { createClassicImage, createScalarImage, decodeMgh, type Point, type Position, type ClassicVolume, type ScalarImage } from "@brainbrowser/geometry";
import { compareLandmarks, type Landmark } from "@brainbrowser/geometry";
import { createVoxelGeometry } from "@brainbrowser/geometry/voxel-geometry";
import { selectNiftiAffine } from "@brainbrowser/geometry/nifti-affine";
import { loadProgressiveNifti, type CancellationSignal, type RangeReader } from "@brainbrowser/geometry/progressive";
import { createSnapshotReader, loadGzipNifti, loadNiftiStream } from "@brainbrowser/geometry/stream";
import type { GzipOptions, StreamOptions, SignalOptions, SnapshotResponse } from "@brainbrowser/geometry";
import { createSurfaceReview, type SurfaceFinding } from "@brainbrowser/geometry/surface-finding";
import type { PairedFindingView } from "@brainbrowser/geometry/paired-finding";
import {
  createDisplacementField, decodeNifti, openNiftiSeries, parseNiftiHeader,
  type DisplacementFieldInput, type DeformationRegistration, type NiftiSeries
} from "@brainbrowser/geometry";

const position: Position = { space: "storedVoxel", xyz: [1, 2, 3] };
const landmarks: Landmark[] = [{ id: "p", worldMM: [1.5, 2, 3] }];
const qc = compareLandmarks(landmarks, landmarks, { from: "a", registration: "same-world" });
// @ts-expect-error Missing pairs or unavailable mappings have no distance.
const distance: number = qc.results[0].distanceMM;
if (qc.results[0].reason === null) qc.results[0].distanceMM.toFixed(3);
const geometry = createVoxelGeometry([4, 5, 6], selectNiftiAffine({}));
const point = geometry.locate(position);
declare function sample(indices: Point): number;
if (point.nearestStoredVoxel) sample(point.nearestStoredVoxel);
// @ts-expect-error Physical coordinates may be unavailable.
sample(point.worldMM);
// @ts-expect-error The voxel space must be explicit.
geometry.locate({ space: "voxel", xyz: [1, 2, 3] });

declare const reader: RangeReader;
declare const signal: CancellationSignal;
loadProgressiveNifti(reader, {
  signal, maxBytes: 4096, maxPreviewBytes: 512, chunkBytes: 64,
  onPreview(image) { image.sample(position); }
});
// @ts-expect-error Progressive reads require an explicit memory budget.
loadProgressiveNifti(reader, { signal, maxPreviewBytes: 512, chunkBytes: 64 });
declare const view: PairedFindingView;
// @ts-expect-error Saved views cannot request automatic playback.
view.autoplay;

declare const bytes: Uint8Array;
declare const classic: ClassicVolume;
const minc: ScalarImage = createClassicImage(classic, { units: "mm" });
const cortex = decodeMgh(bytes);
const secondary: ScalarImage = createScalarImage({
  dimensions: cortex.dimensions, affineMM: cortex.transform.affineMM, read(index) { return bytes[index]; }
});
// @ts-expect-error An affine in scanner millimetres has no NIfTI form.
cortex.transform.sform;
// @ts-expect-error The bridge requires an explicit assertion of spatial units.
createClassicImage(classic);
const header = parseNiftiHeader(bytes, reader.size);
const decoded = decodeNifti(bytes, "sform");
const series: NiftiSeries = await openNiftiSeries(reader, { signal, maxBytes: 4096, chunkBytes: 64 });
await series.loadFrame(0);
const probe: SignalOptions = { signal, maxSamples: 8 };
const samples = await series.sampleSignal(position, probe);
const sampledFrame: number = samples[0].frame;
// @ts-expect-error A sampled intensity can be unavailable.
const sampledValue: number = samples[0].value;
declare const response: SnapshotResponse;
const snapshot: RangeReader = createSnapshotReader({
  size: 4096, etag: '"scan-1"', async request() { return response; }
});
declare const compressed: AsyncIterable<Uint8Array>;
declare const limits: GzipOptions;
loadGzipNifti(compressed, limits);
declare const raw: AsyncIterable<Uint8Array>;
declare const streamLimits: StreamOptions;
loadNiftiStream(raw, streamLimits);
if (series.isResident(0, 0)) series.sample(position, header.info.frames - 1);
series.dispose();
// @ts-expect-error The decoder accepts a byte view with explicit bounds.
decodeNifti(bytes.buffer);
// @ts-expect-error Slice reads require both a frame and a stored slice.
series.loadSlice(0);

declare const grid: DisplacementFieldInput;
const field = createDisplacementField(grid);
const registration: DeformationRegistration = { deformation: { id: "warp", revision: "1" }, bToA: field };
const world = decoded.locate(position).worldMM;
if (world) {
  // @ts-expect-error Interpolation outside field support returns null.
  sample(registration.bToA.map(world));
}
// @ts-expect-error A saved mapping reference cannot provide a live direction.
const noField: DeformationRegistration = { deformation: registration.deformation };

const review = createSurfaceReview({ vertices: [1,2,3] }, minc, {
  mesh: { id: "lh", revision: "1" }, volume: { id: "scan", revision: "1" },
  maxDistanceMM: 1, registration: "same-world"
});
const cortical: SurfaceFinding = review.captureFinding({ vertex: 0 }, "Synthetic");
review.verifyFinding(cortical);
review.captureFinding({ position, frame: 1 });
// @ts-expect-error A single finding has exactly one anchor.
review.captureFinding({ vertex: 0, position });
