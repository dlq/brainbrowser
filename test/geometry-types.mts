import { selectNiftiAffine } from "../build/geometry/nifti-affine.mjs";
import { createVoxelGeometry, type Point } from "../build/geometry/voxel-geometry.mjs";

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
