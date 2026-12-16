// SPDX-License-Identifier: AGPL-3.0-or-later
import { createNiftiGeometry, type NiftiVolume } from "@brainbrowser/geometry/nifti-volume";
import { captureViewerState } from "@brainbrowser/geometry/viewer-state";
import { captureFinding, verifyFinding } from "@brainbrowser/geometry/finding";
import { createComparison } from "@brainbrowser/geometry/comparison";
import type { ComparisonProbe, Finding, Position, SourceRef } from "@brainbrowser/geometry";

const data = new Int16Array(32 * 40 * 24 * 4);
// In the permuted image RAS (9,17,8) corresponds to stored (17,30,8).
for (let frame = 0; frame < 4; frame++) {
  data[frame * 30720 + 8 * 1280 + 30 * 32 + 17] = 20 + 17 + 2 * 30 + 3 * 8 + 4 * frame;
}
const volume: NiftiVolume = {
  type: "nifti", data,
  header: {
    time: { space_length: 4 },
    nifti: {
      dimensions: [32, 40, 24], xyztUnits: 10, qform: { code: 0, qfac: 1 },
      sform: { code: 1, matrix: [[0, -2.5, 0, -32], [2, 0, 0, -50], [0, 0, 3, -36]] }
    }
  }
};
const image = createNiftiGeometry(volume);
const ras: Position = { space: "rasVoxel", xyz: [9, 17, 8] };
const world: Position = { space: "worldMM", xyz: [-107, -16, -12] };
if (image.frames !== 4 || image.sample(ras) !== 121 || image.sample(world, 3) !== 133) {
  throw new Error("Unexpected voxel or frame from installed NIfTI bridge");
}
if (image.sample({ space: "storedVoxel", xyz: [32, 0, 0] }) !== null) {
  throw new Error("Expected null outside the image");
}

const source: SourceRef = { id: "phantom", revision: "1" };
const state = captureViewerState(image, { source, position: ras, frame: 3 });
const saved = JSON.stringify(captureFinding(image, source, state));
const reopened: Finding = verifyFinding(createNiftiGeometry(volume), source, JSON.parse(saved));
if (reopened.value !== 133 || reopened.state.frame !== 3) throw new Error("Finding drifted");

const probe: ComparisonProbe = { from: "b", position: world, frameA: 3, frameB: 0 };
const unlinked = createComparison(image, image).probe(probe);
if (unlinked.reason !== "missing-registration" || unlinked.difference !== null) {
  throw new Error("Unexpected implicit registration");
}
const pair = createComparison(image, image, { registration: "same-world", commonUnits: true });
if (pair.probe(probe).difference !== -12) throw new Error("Expected B minus A across frames");
