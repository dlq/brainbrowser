// SPDX-License-Identifier: AGPL-3.0-or-later
import { createNiftiGeometry, type NiftiVolume } from "@brainbrowser/geometry/nifti-volume";
import { captureViewerState } from "@brainbrowser/geometry/viewer-state";
import { captureFinding, verifyFinding } from "@brainbrowser/geometry/finding";
import { createComparison } from "@brainbrowser/geometry/comparison";
import type { ComparisonProbe, Finding, Position, SourceRef } from "@brainbrowser/geometry";
import { capturePairedFinding, verifyPairedFinding, type PairedFindingSources } from "@brainbrowser/geometry/paired-finding";
import { reslice } from "@brainbrowser/geometry/reslice";
import { differencePlane } from "@brainbrowser/geometry/qc";
import { createSurfaceLink } from "@brainbrowser/geometry/surface-link";
import { inspectFrame, temporalEnvelope } from "@brainbrowser/geometry/temporal";
import { measureVoxel, type MeasurementReport } from "@brainbrowser/geometry/measurement";
import { inspectContrasts } from "@brainbrowser/geometry/acquisition";
import { createDisplacementField } from "@brainbrowser/geometry/deformation";
import { createNiftiSampler, decodeNifti, niftiHeaderSize, parseNiftiHeader } from "@brainbrowser/geometry/nifti-codec";
import { openNiftiSeries } from "@brainbrowser/geometry/progressive";
import type { DeformationRegistration, NiftiHeader, NiftiSeries } from "@brainbrowser/geometry";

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

const linked = { registration: "same-world", commonUnits: true } as const;
const observation = capturePairedFinding(image, image, {
  ...linked, from: "a", a: state, b: captureViewerState(image, { source, position: world, frame: 0 }),
  view: { mode: "difference", tileSize: 8, flickerSide: "a", boundaries: false }
});
const expected: PairedFindingSources = { ...linked, a: source, b: source };
const restored = verifyPairedFinding(image, image, expected, JSON.parse(JSON.stringify(observation)));
const plane = { origin: world.xyz, column: [1, 0, 0], row: [0, 1, 0], width: 1, height: 1 } as const;
const at = (frame: number) => reslice(image, plane, { registration: "same-world", frame, interpolation: "nearest" });
const delta = differencePlane(at(restored.a.state.frame), at(restored.b.state.frame), { commonUnits: true });
if (!delta.valid[0] || delta.data[0] !== -12) throw new Error("Paired reslice drifted");

const link = createSurfaceLink({ vertices: world.xyz }, image, { registration: "same-world", maxDistanceMM: 0 });
const signal = [0, 1, 2, 3].map(frame => link.probeVertex(0, frame).value);
const peak = temporalEnvelope(signal, 1)[0].max;
const [contrast] = inspectContrasts(image, ras, [
  { id: "last", label: "Final frame", volume: image, frame: 3, registration: "same-world" }
]);
if (peak?.frame !== 3 || contrast.value !== 133 ||
    inspectFrame({ signal, times: [0, 2, 4, 6] }, peak.frame).value !== contrast.value) {
  throw new Error("Linked surface and volume measurements disagree");
}

const report: MeasurementReport = measureVoxel(image, ras, [3, 0]);
if (report.form !== "sform" || report.samples[0].value !== 133 || report.samples[1].value !== 121) {
  throw new Error("Unexpected measurement provenance or sample order");
}

// Two 2×2×2 frames in a big-endian, uncompressed NIfTI-2 file.
const bytes = new Uint8Array(544 + 16);
const view = new DataView(bytes.buffer);
view.setInt32(0, 540);
bytes.set([110, 43, 50, 0, 13, 10, 26, 10], 4);
view.setInt16(12, 2);
view.setInt16(14, 8);
[4n, 2n, 2n, 2n, 2n, 1n, 1n, 1n].forEach((n, i) => view.setBigInt64(16 + 8 * i, n));
view.setBigInt64(168, 544n);
view.setInt32(348, 1);
for (const offset of [400, 440, 480]) view.setFloat64(offset, 1);
view.setInt32(500, 2);
bytes[559] = 47;
const header: NiftiHeader = parseNiftiHeader(bytes.subarray(0, niftiHeaderSize(bytes)), bytes.length);
const scalar = createNiftiSampler(header, bytes.subarray(header.info.offset));
const decoded = decodeNifti(bytes);
const series: NiftiSeries = await openNiftiSeries({
  size: bytes.length, async read(offset, length) { return bytes.slice(offset, offset + length); }
}, {
  signal: { aborted: false, addEventListener() {}, removeEventListener() {} },
  chunkBytes: 64, maxBytes: 1024
});
try {
  const last: Position = { space: "storedVoxel", xyz: [1, 1, 1] };
  if (series.sample(last, 1) !== null) throw new Error("Expected a nonresident frame");
  const trace = await series.sampleSignal(last, { maxSamples: 2 });
  if (trace[0].value !== 0 || trace[1].frame !== 1 || trace[1].value !== 47 || series.cachedBytes !== 0) {
    throw new Error("Signal lost its original frame or displaced the cache");
  }
  await series.loadSlice(1, 1);
  if (scalar(15) !== 47 || decoded.sample(last, 1) !== 47 || series.sample(last, 1) !== 47) {
    throw new Error("Header, complete file and cached slice samples disagree");
  }
  const vectorsMM = new Float32Array(24);
  vectorsMM[18] = vectorsMM[21] = 1; // x' = x + yz
  const registration: DeformationRegistration = {
    deformation: { id: "displacement", revision: "1" },
    aToB: createDisplacementField({
      dimensions: [2, 2, 2], affineMM: [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0]], vectorsMM
    })
  };
  const target = { ...plane, origin: [0, 1, 1] as const };
  const warped = reslice(series, target, { registration, frame: 1, interpolation: "nearest" });
  if (!warped.valid[0] || warped.data[0] !== 47) throw new Error("Unexpected deformed slice");
} finally {
  series.dispose();
}
