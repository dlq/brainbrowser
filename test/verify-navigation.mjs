// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";

const cases = [
  ["positive", [2, 0, 0, 2.5], [9, 17, 8], [-14, -7.5, -12], 99],
  ["reflected", [-2, 0, 0, 2.5], [22, 17, 8], [-76, -7.5, -12], 112],
  ["permuted", [0, -2.5, 2, 0], [17, 30, 8], [-107, -16, -12], 133]
];

// Run the same integration checks against each page's actual loader.
async function inspect(inputs) {
  const { createNiftiGeometry } = await import("https://geometry.test/geometry/nifti-volume.mjs");
  function load(bytes) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("NIfTI loader timed out")), 3000);
      window.BrainBrowser.VolumeViewer.volume_loaders.nifti1({ nii_source: bytes }, volume => {
        clearTimeout(timer);
        resolve(volume);
      });
    });
  }

  const navigation = [];
  for (const input of inputs) {
    const volume = await load(window.niftiFixture.navigation(input));
    const image = createNiftiGeometry(volume);
    const point = { space: "rasVoxel", xyz: [9, 17, 8] };
    const { nearestStoredVoxel, worldMM } = image.locate(point);
    const [i, j, k] = nearestStoredVoxel;
    // Legacy NIfTI indices run from slowest to fastest file axis.
    const { x, y, z } = volume.voxelToWorld(k, j, i);
    volume.setWorldCoords(x, y, z);
    volume.current_time = 3;
    navigation.push({
      nearestStoredVoxel, worldMM, timing: image.timing, legacyWorld: [x, y, z],
      signal: Array.from({ length: image.frames }, (_, t) => image.sample(point, t)),
      legacySignal: Array.from({ length: 8 }, (_, t) => volume.getIntensityValue(k, j, i, t)),
      worldValue: image.sample({ space: "worldMM", xyz: worldMM }, 3),
      cursor: volume.getIntensityValue(), voxel: volume.getVoxelCoords()
    });
  }

  const point = { space: "storedVoxel", xyz: [1, 2, 3] };
  async function forms(sform, qform, units = 10) {
    const rows = [[2, 0, 0, 10], [0, 3, 0, 20], [0, 0, 4, 30]];
    if (sform === "singular") rows[0] = [0, 0, 0, 0];
    if (sform === "tied") {
      rows[0] = [1, -1, 0, 10];
      rows[1] = [1, 1, 0, 20];
    }
    const bytes = window.niftiFixture([5, 7, 4], [2, 3, 4], 4, rows,
      (i, j, k, t) => 1000 * t + 100 * k + 10 * j + i);
    const header = new DataView(bytes);
    header.setUint8(123, units);
    header.setInt16(254, sform === "unknown" ? 6 : sform ? 1 : 0, true);
    if (qform) {
      header.setInt16(252, qform === "unknown" ? 6 : 1, true);
      header.setFloat32(76, -1, true); // qfac reflects the third axis.
      if (qform === "rotate") {
        header.setFloat32(264, 1, true); // 180 degrees about Z.
        header.setFloat32(112, 2, true);
        header.setFloat32(116, -7, true);
      }
      [10, 20, 30].forEach((v, i) => header.setFloat32(268 + 4 * i, v, true));
    }
    return load(bytes);
  }

  function summary(volume, preference) {
    const image = createNiftiGeometry(volume, preference);
    return [image.transform.selected, image.locate(point).worldMM, image.sample(point)];
  }

  function checkUnits(volume) {
    const { displayTransform, sform, qform } = volume.header.nifti;
    const { x, y, z } = volume.voxelToWorld(3, 2, 1);
    const [, world] = summary(volume);
    if (world) volume.setWorldCoords(...world);
    const raw = displayTransform === "sform" ? sform : qform;
    return { classic: [x, y, z], world, rawX: raw.matrix?.[0][3], sample: world && volume.getIntensityValue() };
  }

  const both = await forms(true, true);
  const image = createNiftiGeometry(both);
  const invalidFrames = [-1, 1.5, 4, NaN].map(frame => {
    try { image.sample(point, frame); } catch (error) { return error.name; }
    return null;
  });
  const fallback = await forms("singular", true);
  const unknown = await forms("unknown", true);
  const unknownQ = await forms(false, "unknown");
  const tied = await forms("tied", false);
  const oblique = createNiftiGeometry(tied);
  const tiedWorld = tied.voxelToWorld(3, 2, 1);
  tied.setWorldCoords(9, 23, 42);
  return {
    navigation, invalidFrames,
    display: [both, fallback, tied].map(volume => volume.header.nifti.displayTransform),
    tied: [oblique.locate(point).worldMM, oblique.rasDimensions, oblique.diagnostics, oblique.sample(point)],
    tiedPanel: [tied.header.orientation_ambiguous, tied.getIntensityValue(), tiedWorld],
    outside: image.sample({ space: "storedVoxel", xyz: [5, 2, 3] }),
    conflict: image.transform.conflict,
    both: summary(both),
    explicit: summary(both, "qform"),
    rotatedScaled: summary(await forms(false, "rotate")),
    qform: summary(await forms(false, true)),
    fallback: summary(fallback),
    unknown: [unknown.header.nifti.displayTransform, unknown.voxelToWorld(3, 2, 1), summary(unknown)],
    unknownQ: [unknownQ.header.nifti.displayTransform, summary(unknownQ)],
    requiredInvalid: summary(fallback, "sform"),
    missing: summary(await forms(false, false)),
    metres: checkUnits(await forms(true, false, 9)),
    microns: checkUnits(await forms(false, true, 11)),
    spacing: checkUnits(await forms(false, false, 9)),
    uncalibrated: checkUnits(await forms(true, false, 4)),
    badUnits: summary(await forms(true, false, 4))
  };
}

export async function verifyViewerSignals(page) {
  await page.addScriptTag({ url: "/nifti1-fixture.js" });
  for (const [name, input, stored, world, frameThree] of cases) {
    const results = await page.evaluate(async input => {
      const { createViewer } = await import("./lib/viewer/index.mjs");
      const host = document.body.appendChild(document.createElement("div"));
      const viewer = createViewer(host);
      const bytes = new Uint8Array(window.niftiFixture.navigation(input));
      const frameBytes = 32 * 40 * 24 * 2;
      const point = { space: "rasVoxel", xyz: [9, 17, 8] };
      const results = [];
      try {
        for (const mode of ["sequential", "paged"]) {
          // One resident frame and one read buffer force sampling outside the cache.
          await viewer.load(bytes, mode === "paged" ? { mode, chunkBytes: frameBytes, maxBytes: 2 * frameBytes } : {});
          viewer.setPosition(point);
          await viewer.setFrame(3);
          const lastBeforeTrace = viewer.image.sample(point, 7);
          const signal = await viewer.sampleSeries();
          const { nearestStoredVoxel, worldMM, frame, value } = viewer.selection;
          results.push({ mode, nearestStoredVoxel, worldMM, frame, value, lastBeforeTrace, signal });
        }
        return results;
      } finally {
        viewer.dispose();
        host.remove();
      }
    }, input);
    const signal = Array.from({ length: 8 }, (_, frame) => ({ frame, value: frameThree + 4 * (frame - 3) }));
    assert.deepEqual(results, ["sequential", "paged"].map(mode => ({
      mode, nearestStoredVoxel: stored, worldMM: world, frame: 3, value: frameThree,
      lastBeforeTrace: mode === "paged" ? null : signal[7].value, signal
    })), name);
  }
  console.log("Viewer signals matched all eight frames in resident and paged scans across three orientations");
}

export async function serveGeometry(page) {
  // Intercept module imports locally so the file-based pages work in every engine.
  const modules = ["classic.mjs", "scalar-image.mjs", "nifti-volume.mjs", "voxel-geometry.mjs",
    "sampling.mjs", "nifti-affine.mjs", "affine.mjs"];
  await page.route("https://geometry.test/geometry/**", route => {
    const name = new URL(route.request().url()).pathname.slice("/geometry/".length);
    if (!modules.includes(name)) return route.abort();
    return route.fulfill({
      path: fileURLToPath(new URL("../build/geometry/" + name, import.meta.url)),
      contentType: "text/javascript",
      headers: { "Access-Control-Allow-Origin": "*" }
    });
  });
}

export async function verifyNavigation(page) {
  const result = await page.evaluate(inspect, cases.map(([, input]) => input));
  cases.forEach(([name, , stored, mm, value], n) => {
    const actual = result.navigation[n];
    const signal = Array.from({ length: 8 }, (_, t) => value + 4 * (t - 3));
    assert.deepEqual(actual.nearestStoredVoxel, stored, name);
    assert.deepEqual(actual.worldMM, mm, name);
    assert.deepEqual(actual.timing, { stepSeconds: 1.25, offsetSeconds: -0.25 }, name);
    assert.deepEqual(actual.legacyWorld, mm, name);
    assert.deepEqual(actual.voxel, { i: stored[2], j: stored[1], k: stored[0] }, name);
    assert.deepEqual(actual.signal, signal, name);
    assert.deepEqual(actual.legacySignal, signal, name);
    assert.equal(actual.worldValue, value, name);
    assert.equal(actual.cursor, value, name);
  });
  assert.deepEqual(result.invalidFrames, Array(4).fill("RangeError"));
  assert.deepEqual(result.display, ["sform", "qform", "sform"]);
  assert.deepEqual(result.tied, [[9, 23, 42], null, ["ambiguous-orientation"], 321]);
  const [ambiguous, value, world] = result.tiedPanel;
  assert.equal(ambiguous, true);
  assert.equal(value, 321);
  assert.ok(Math.hypot(world.x - 9, world.y - 23, world.z - 42) < 1e-5);
  assert.equal(result.outside, null);
  assert.equal(result.conflict, true);
  assert.deepEqual(result.unknown, ["qform", { x: 12, y: 26, z: 18 }, ["qform", [12, 26, 18], 321]]);
  assert.deepEqual(result.unknownQ, ["spacing", [null, null, 321]]);
  assert.deepEqual(result.both, ["sform", [12, 26, 42], 321]);
  for (const [entry, expected] of [[result.metres, [12000, 26000, 42000]], [result.microns, [0.012, 0.026, 0.018]]]) {
    assert.equal(entry.rawX, 10);
    assert.equal(entry.sample, 321);
    for (const xyz of [entry.world, entry.classic]) {
      assert.ok(xyz.every((v, i) => Math.abs(v - expected[i]) < 1e-12));
    }
  }
  assert.deepEqual(result.spacing.classic, [2000, 6000, 12000]);
  assert.deepEqual(result.uncalibrated.classic, [12, 26, 42]);
  assert.equal(result.spacing.world, null);
  assert.equal(result.uncalibrated.world, null);
  assert.deepEqual(result.rotatedScaled, ["qform", [8, 14, 18], 635]);
  for (const key of ["explicit", "qform", "fallback"]) {
    assert.deepEqual(result[key], ["qform", [12, 26, 18], 321], key);
  }
  assert.deepEqual(result.requiredInvalid, [null, null, 321]);
  assert.deepEqual(result.missing, [null, null, 321]);
  assert.deepEqual(result.badUnits, ["sform", null, 321]);
  console.log("NIfTI-1 navigation and form selection passed");
}
