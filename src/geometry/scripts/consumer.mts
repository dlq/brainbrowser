// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Point, Position } from "@brainbrowser/geometry";
import { createVoxelGeometry } from "@brainbrowser/geometry/voxel-geometry";
import { selectNiftiAffine } from "@brainbrowser/geometry/nifti-affine";
import { loadProgressiveNifti, type CancellationSignal, type RangeReader } from "@brainbrowser/geometry/progressive";
import type { PairedFindingView } from "@brainbrowser/geometry/paired-finding";

const position: Position = { space: "storedVoxel", xyz: [1, 2, 3] };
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
