// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Point, Position } from "@brainbrowser/geometry";
import { createVoxelGeometry } from "@brainbrowser/geometry/voxel-geometry";
import { selectNiftiAffine } from "@brainbrowser/geometry/nifti-affine";

const position: Position = { space: "storedVoxel", xyz: [1, 2, 3] };
const geometry = createVoxelGeometry([4, 5, 6], selectNiftiAffine({}));
const point = geometry.locate(position);
declare function sample(indices: Point): number;
if (point.nearestStoredVoxel) sample(point.nearestStoredVoxel);
// @ts-expect-error Physical coordinates may be unavailable.
sample(point.worldMM);
// @ts-expect-error The voxel space must be explicit.
geometry.locate({ space: "voxel", xyz: [1, 2, 3] });
