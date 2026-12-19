// SPDX-License-Identifier: AGPL-3.0-or-later
// Exchange only serialized findings. Each installed package must reconstruct
// both grids and validate the original partner against its own registration.
import assert from "node:assert/strict";

const sources = { a: { id: "A", revision: "1" }, b: { id: "B", revision: "2" } };
const view = { mode: "checkerboard", tileSize: 16, flickerSide: "b", boundaries: false };

function fixture({ geometry, version }, { shift, step, constant, translated }) {
  // Only historical dev builds exhibit the two documented rounding errors.
  const dev = Number(/^0\.0\.0-dev\.(\d+)$/.exec(version)?.[1] ?? Infinity);
  function grid(dimensions, spacing, x, y, z) {
    const matrix = [[spacing, 0, 0, x], [0, 1, 0, y], [0, 0, 1, z]];
    const length = dimensions[0] * dimensions[1] * dimensions[2];
    return geometry.createNiftiGeometry({
      type: "nifti", data: Float64Array.from({ length }, (_, i) => constant ? 19 : i),
      header: { nifti: { dimensions, xyztUnits: 2, qform: { code: 0, qfac: 1 }, sform: { code: 1, matrix } } }
    });
  }
  if (translated) {
    // At 100.35 mm, .35 is exactly half of .7. Dev.10 recovered this tie.
    const column = Number(dev >= 10);
    return {
      fine: grid([8, 1, 1], .35, 100, 0, 0), coarse: grid([8, 1, 1], .7, 100, 0, 0),
      anchor: [1, 0, 0], partner: [column, 0, 0], first: 1, second: column
    };
  }
  // A one-row crop maps j=2 to j=3. Dev.40 preserved the X offset
  // immediately below the tie. Linear indices are 1+4*2+16*3 and i+4*3+16*3.
  const column = Number(dev < 40 || step >= .5);
  return {
    fine: grid([4, 4, 4], step, 100, 101, 100), coarse: grid([4, 4, 4], 1, 100 + shift, 100, 100),
    anchor: [1, 2, 3], partner: [column, 3, 3], first: constant ? 19 : 57, second: constant ? 19 : 60 + column
  };
}

function capture(build, settings) {
  const { geometry, version } = build;
  const { from, shift } = settings;
  const to = from === "a" ? "b" : "a";
  const dx = from === "a" ? shift : -shift;
  const registration = shift ? { aToB: [[1, 0, 0, dx], [0, 1, 0, 0], [0, 0, 1, 0]] } : "same-world";
  const expected = { ...sources, registration, commonUnits: false };
  const { fine, coarse, anchor, partner, first, second } = fixture(build, settings);
  const images = { [from]: fine, [to]: coarse };
  const position = { space: "storedVoxel", xyz: anchor };
  const probe = geometry.createComparison(images.a, images.b, { registration })
    .probe({ from, position, frameA: 0, frameB: 0 });
  assert.deepEqual(probe[to].location.nearestStoredVoxel, partner, version);
  assert.equal(probe[to].value, second, version);
  const state = (key, xyz) => geometry.captureViewerState(images[key], {
    source: sources[key], position: { space: "storedVoxel", xyz }
  });
  const pair = geometry.capturePairedFinding(images.a, images.b, {
    [from]: state(from, anchor), [to]: state(to, partner),
    from, registration, commonUnits: false, view, note: "Review registration"
  });
  assert.deepEqual(pair[from].state.storedVoxel, anchor);
  assert.deepEqual(pair[to].state.storedVoxel, partner);
  assert.deepEqual([pair[from].value, pair[to].value], [first, second]);
  const json = JSON.stringify(pair);
  const verify = input => geometry.verifyPairedFinding(images.a, images.b, expected, JSON.parse(input));
  assert.deepEqual(verify(json), pair);
  return { json, column: partner[0], verify };
}

export function verifyPairedRollback(prior, candidate) {
  let accepted = 0, rejected = 0;
  function exchange(settings) {
    const a = capture(prior, settings);
    const b = capture(candidate, settings);
    for (const [sender, receiver] of [[a, b], [b, a]]) {
      if (sender.column === receiver.column) {
        assert.deepEqual(receiver.verify(sender.json), JSON.parse(sender.json));
        accepted++;
      } else {
        // Even equal intensities cannot authorize a different neighbour.
        assert.throws(() => receiver.verify(sender.json), /do not match the registered anchor/);
        rejected++;
      }
    }
  }
  exchange({ from: "a", shift: 0, translated: true });
  for (const from of ["a", "b"]) for (const shift of [0, 30]) {
    for (const step of [.5 - 2 ** -54, .5, .5 + 2 ** -53]) for (const constant of [false, true]) {
      exchange({ from, shift, step, constant });
    }
  }
  console.log("Paired findings in both directions:", accepted, "verified,", rejected, "wrong partners rejected");
}
