(function() {
  "use strict";

  QUnit.config.testTimeout = 3000;
  var axes = ["xspace", "yspace", "zspace"];
  var sizes = [5, 7, 4];
  var spacing = [2, 3, 4];
  var origin = [10, 20, 30];

  // Decimal digits encode frame, k, j, i.
  function phantom(rows) {
    return niftiFixture(sizes, spacing, 4, rows, function(i, j, k, t) {
      return 1000 * t + 100 * k + 10 * j + i;
    });
  }

  function loadTest(name, rows, assertions, check) {
    QUnit.test(name, function(assert) {
      assert.expect(assertions);
      var done = assert.async();
      BrainBrowser.VolumeViewer.volume_loaders.nifti1({ nii_source: phantom(rows) }, function(volume) {
        check(assert, volume);
        done();
      });
    });
  }

  function checkPoint(assert, volume, indices, expected, first) {
    var label = "header indices " + indices.join(",");
    var world = volume.voxelToWorld.apply(volume, indices);
    var values = [0, 1, 2, 3].map(function(frame) {
      return volume.getIntensityValue(indices[0], indices[1], indices[2], frame);
    });
    var back = volume.worldToVoxel(expected[0], expected[1], expected[2]);
    assert.deepEqual([back.i, back.j, back.k], indices, label + " from known mm");
    // These integer, axis-aligned transforms have exact voxel-centre coordinates.
    assert.deepEqual([world.x, world.y, world.z], expected, label + " in mm");
    assert.deepEqual(values, [first, first + 1000, first + 2000, first + 3000], label + " signal");
  }

  // Hand-calculated examples for XYZ (1,2,3). The second point explicitly
  // accounts for reversed axes. The legacy API itself expects header order.
  QUnit.module("Legacy XYZ and manually mapped RAS");
  function baseline(name, rows, mapped, legacy_mm, legacy_value, ras_mm, ras_value) {
    loadTest(name, rows, 6, function(assert, volume) {
      function ordered(xyz) {
        return volume.header.order.map(function(axis) {
          return xyz[axes.indexOf(axis)];
        });
      }
      checkPoint(assert, volume, ordered([1, 2, 3]), legacy_mm, legacy_value);
      checkPoint(assert, volume, ordered(mapped), ras_mm, ras_value);
    });
  }

  var z = [0, 0, 4, 30];
  baseline("positive", [[2, 0, 0, 10], [0, 3, 0, 20], z],
    [1, 2, 3], [12, 26, 42], 321, [12, 26, 42], 321);
  baseline("reflected", [[-2, 0, 0, 10], [0, 3, 0, 20], z],
    [3, 2, 3], [8, 26, 42], 321, [4, 26, 42], 323);
  baseline("permuted", [[0, -3, 0, 10], [2, 0, 0, 20], z],
    [5, 2, 3], [7, 24, 42], 312, [-5, 24, 42], 352);

  QUnit.test("Oblique half voxels and their immediate neighbours", function(assert) {
    assert.expect(22);
    [[0, 0], [-80, 84]].forEach(function(origin) {
      var tx = origin[0], ty = origin[1];
      // The columns (9,4)/8 and (-4,9)/8 are exactly representable.
      var rows = [[1.125, -0.5, 0, tx], [0.5, 1.125, 0, ty], [0, 0, 1, 0]];
      var bytes = niftiFixture([16, 16, 2], [1, 1, 1], 1, rows, function(i, j, k) {
        return 1 + i + 16 * j + 256 * k;
      });
      BrainBrowser.VolumeViewer.volume_loaders.nifti1({ nii_source: bytes }, function(volume) {
        var x = tx - 5.1875, y = ty + 13.1875;
        assert.deepEqual(volume.voxelToWorld(0.25, 11.5, 0.5), { x: x, y: y, z: 0.25 });
        // Move one representable number either side of the landmark.
        var dx = Math.pow(2, tx ? -46 : -50), dy = Math.pow(2, ty ? -46 : -49);
        [-dx, 0, dx].forEach(function(u) {
          [-dy, 0, dy].forEach(function(v) {
            assert.deepEqual(volume.worldToVoxel(x + u, y + v, 0.25), {
              i: 0, j: 9 * v - 4 * u < 0 ? 11 : 12, k: 9 * u + 4 * v < 0 ? 0 : 1
            }, "sign of the displacement along each column");
          });
        });
        if (!tx) {
          volume.setWorldCoords(-0.8125, 0.3125, 0.25);
          assert.strictEqual(volume.getIntensityValue(), 17, "lower edge included");
          volume.setWorldCoords(-0.8125000000000001, 0.3125, 0.25);
          assert.strictEqual(volume.getIntensityValue(), 0, "just outside");
        }
      });
    });
  });

  // Rotate the 2 and 3 mm axes with cos = 0.8 and sin = 0.6. Stored
  // (3,4,2) is (6,12,8) mm before rotation and translation.
  loadTest("Oblique sform with unequal axis spacing",
    [[1.6, -1.8, 0, 10], [1.2, 2.4, 0, 20], z], 5, function(assert, volume) {
      var world = volume.voxelToWorld(2, 4, 3);
      assert.ok(Math.abs(volume.header.xspace.step - 2) < 1e-6, "2 mm X step");
      assert.ok(Math.abs(volume.header.yspace.step - 3) < 1e-6, "3 mm Y step");
      assert.ok(Math.abs(world.x - 7.6) < 1e-5 && Math.abs(world.y - 33.2) < 1e-5 &&
        Math.abs(world.z - 38) < 1e-5, "known world position from float32 sform");
      volume.setWorldCoords(7.6, 33.2, 38);
      assert.deepEqual(volume.getVoxelCoords(), { i: 2, j: 4, k: 3 }, "stored point in header order");
      volume.current_time = 2;
      assert.strictEqual(volume.getIntensityValue(), 2243, "frame 2 landmark");
    });

  loadTest("Sheared sform with a reflected X axis",
    [[-2, 1, 0, 10], [0, 3, 1, 20], z], 4, function(assert, volume) {
      // World coordinates are (10 - 2i + j, 20 + 3j + k, 30 + 4k).
      // Stored (3,4,2) therefore lies at (8,34,38) mm.
      var world = volume.voxelToWorld(2, 4, 3);
      assert.ok(Math.abs(world.x - 8) < 1e-5 && Math.abs(world.y - 34) < 1e-5 &&
        Math.abs(world.z - 38) < 1e-5, "known world landmark");
      volume.setWorldCoords(8, 34, 38);
      assert.deepEqual(volume.getVoxelCoords(), { i: 2, j: 4, k: 3 }, "stored point in header order");
      volume.current_time = 2;
      assert.strictEqual(volume.getIntensityValue(), 2243, "frame 2 landmark");
      assert.deepEqual(volume.worldToVoxel(10, 20, 30), { i: 0, j: 0, k: 0 }, "origin");
    });

  QUnit.module("Signed axis permutations");
  // order maps each world axis to its stored axis. Compute the oracle from
  // the fixture definition without reading geometry from the loaded image.
  function orientation(order, mask) {
    var scales = order.map(function(axis, r) {
      return spacing[axis] * ((mask & (1 << r)) ? -1 : 1);
    });
    var rows = order.map(function(axis, r) {
      var row = [0, 0, 0, origin[r]];
      row[axis] = scales[r];
      return row;
    });
    var header_order = [2, 1, 0].map(function(axis) {
      return axes[order.indexOf(axis)];
    });
    loadTest("XYZ from " + order.join("") + ", scales " + scales.join(","), rows, 29, function(assert, volume) {
      assert.deepEqual(volume.header.order, header_order, "slowest to fastest");
      assert.strictEqual(volume.header.time.space_length, 4, "frame count");
      var points = [[1, 2, 2]];
      for (var corner = 0; corner < 8; corner++) {
        points.push([corner & 1 ? sizes[0] - 1 : 0, corner & 2 ? sizes[1] - 1 : 0,
          corner & 4 ? sizes[2] - 1 : 0]);
      }
      points.forEach(function(point) {
        var world = order.map(function(axis, r) {
          return origin[r] + scales[r] * point[axis];
        });
        checkPoint(assert, volume, [point[2], point[1], point[0]], world,
          point[0] + 10 * point[1] + 100 * point[2]);
      });
    });
  }

  [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]].forEach(function(order) {
    for (var mask = 0; mask < 8; mask++) {
      orientation(order, mask);
    }
  });

  QUnit.module("NIfTI-1 scalar storage");

  // Two X samples in each of two frames, with an extension before the data.
  function scalarFile(little, datatype, bits, padding) {
    var bytes = new ArrayBuffer(368 + 4 * bits / 8 + padding);
    var view = new DataView(bytes);
    view.setInt32(0, 348, little);
    [4, 2, 1, 1, 2, 1, 1, 1].forEach(function(n, i) {
      view.setInt16(40 + 2 * i, n, little);
      view.setFloat32(76 + 4 * i, 1, little);
    });
    view.setInt16(70, datatype, little);
    view.setInt16(72, bits, little);
    view.setFloat32(108, 368, little);
    view.setFloat32(112, 1, little);
    view.setUint8(123, 10);
    view.setInt16(252, 1, little);
    new Uint8Array(bytes, 344, 5).set([110, 43, 49, 0, 1]);
    view.setInt32(352, 16, little);
    view.setInt32(356, 6, little);
    return view;
  }

  function decode(bytes) {
    var result;
    BrainBrowser.VolumeViewer.volume_loaders.nifti1({ nii_source: bytes }, function(volume) {
      result = volume;
    });
    return result;
  }

  QUnit.test("Repeated big-endian reads preserve every caller byte", function(assert) {
    assert.expect(4);
    var view = scalarFile(false, 4, 16, 0);
    var values = [-257, 4, 513, 32000];
    values.forEach(function(value, i) {
      view.setInt16(368 + 2 * i, value, false);
    });
    var original = Array.prototype.slice.call(new Uint8Array(view.buffer));
    [1, 2].forEach(function(pass) {
      var volume = decode(view.buffer);
      assert.deepEqual(Array.prototype.slice.call(volume.data), values, "signed samples, pass " + pass);
      assert.deepEqual(Array.prototype.slice.call(new Uint8Array(view.buffer)), original, "unaltered, pass " + pass);
    });
  });

  QUnit.test("Identity scaling preserves doubles and unsigned integers", function(assert) {
    assert.expect(3);
    var precise = 1 + Math.pow(2, -40);
    var doubles = scalarFile(true, 64, 64, 0);
    var unsigned = scalarFile(true, 768, 32, 0);
    doubles.setFloat64(368 + 3 * 8, precise, true);
    unsigned.setUint32(368, 4294967295, true);
    var volume = decode(doubles.buffer);
    assert.strictEqual(volume.getIntensityValue(0, 0, 1, 1), precise, "double in last frame");
    assert.strictEqual(volume.intensity_max, precise, "range preserves precision");
    assert.strictEqual(decode(unsigned.buffer).data[0], 4294967295, "uint32 maximum");
  });

  QUnit.test("Scaling preserves distinct samples, slice values and finite range", function(assert) {
    assert.expect(10);
    [true, false].forEach(function(little) {
      var unsigned = scalarFile(little, 768, 32, 0);
      var doubles = scalarFile(little, 64, 64, 0);
      unsigned.setFloat32(112, -0.5, little);
      unsigned.setUint32(368, 4294967295, little);
      unsigned.setUint32(372, 4294967294, little);
      var volume = decode(unsigned.buffer);
      assert.strictEqual(volume.intensity_min, -2147483647.5, "scaled uint32 minimum");
      assert.strictEqual(volume.getIntensityValue(0, 0, 1, 0), -2147483647, "neighbour");
      assert.deepEqual(Array.from(volume.slice("zspace", 0, 0).data), [-2147483647.5, -2147483647],
        "adjacent values remain distinguishable");

      doubles.setFloat32(112, 2, little);
      doubles.setFloat64(384, 1 + Math.pow(2, -40), little);
      doubles.setFloat64(392, 1e40, little);
      volume = decode(doubles.buffer);
      assert.strictEqual(volume.getIntensityValue(0, 0, 0, 1), 2 + Math.pow(2, -39), "scaled double");
      assert.strictEqual(volume.intensity_max, 2e40, "finite value outside float32 range");
    });
  });

  QUnit.test("Active scaling requires finite fields and keeps exact float32 samples compact", function(assert) {
    assert.expect(6);
    var view = scalarFile(true, 4, 16, 0);
    view.setInt16(368, 7, true);
    view.setFloat32(112, 0.5, true);
    view.setFloat32(116, 1, true);
    var volume = decode(view.buffer);
    assert.ok(volume.data instanceof Float32Array, "exact results need only four bytes each");
    assert.strictEqual(volume.data[0], 4.5, "scaled sample");
    view.setFloat32(116, NaN, true);
    assert.throws(function() { decode(view.buffer); }, RangeError, "invalid active intercept");
    view.setFloat32(112, 0, true);
    assert.strictEqual(decode(view.buffer).data[0], 7, "zero slope disables the intercept");
    view.setFloat32(116, 0, true);
    [NaN, Infinity].forEach(function(slope) {
      view.setFloat32(112, slope, true);
      assert.throws(function() { decode(view.buffer); }, RangeError, "invalid slope");
    });
  });

  QUnit.test("Reject invalid qforms without granting display spacing a physical transform", function(assert) {
    assert.expect(12);
    [[-2, 0], [2, 0], [1, 2], [1, NaN], [1, Infinity]].forEach(function(pair) {
      var view = scalarFile(true, 4, 16, 0);
      view.setFloat32(76, pair[0], true);
      view.setFloat32(256, pair[1], true);
      var nifti = decode(view.buffer).header.nifti;
      assert.strictEqual(nifti.qform.matrix, undefined, "no qform matrix for " + pair);
      assert.strictEqual(nifti.displayTransform, "spacing", "display fallback for " + pair);
    });
    var view = scalarFile(false, 4, 16, 0);
    view.setFloat32(76, 0, false);
    view.setFloat32(256, 1 + Math.pow(2, -23), false);
    var valid = decode(view.buffer).header.nifti;
    assert.strictEqual(valid.displayTransform, "qform", "tolerate float32 error at a half-turn");
    assert.strictEqual(valid.qform.matrix[2][2], -1, "zero qfac acts as positive");
  });

  QUnit.test("Only declared samples contribute to data, scaling and range", function(assert) {
    assert.expect(6);
    [2, 3].forEach(function(padding) {
      var view = scalarFile(true, 4, 16, padding);
      view.setFloat32(112, 2, true);
      view.setFloat32(116, -7, true);
      view.setInt16(374, 10, true);
      view.setInt16(376, 999, true);
      var volume = decode(view.buffer);
      assert.strictEqual(volume.data.length, 4, "ignore " + padding + " trailing bytes");
      assert.strictEqual(volume.intensity_min, -7, "scaled minimum");
      assert.strictEqual(volume.intensity_max, 13, "scaled maximum excludes trailing sample");
    });
  });

  QUnit.test("Only rank four uses the frame count", function(assert) {
    assert.expect(3);
    var view = scalarFile(true, 4, 16, 0);
    view.setInt16(40, 3, true);
    assert.strictEqual(decode(view.buffer).data.length, 2, "ignore unused dim[4] in rank three");
    view.setInt16(40, 4, true);
    [0, -1].forEach(function(frames) {
      view.setInt16(48, frames, true);
      assert.throws(function() { decode(view.buffer); }, RangeError, "invalid frame count " + frames);
    });
  });

  QUnit.test("Reject offsets inside headers, inside extensions or between aligned payloads", function(assert) {
    [true, false].forEach(function(little) {
      var view = scalarFile(little, 4, 16, 16);
      view.setUint8(348, 1);
      [0, 350, 352, 366, 370].forEach(function(offset) {
        view.setFloat32(108, offset, little);
        assert.throws(function() { decode(view.buffer); }, RangeError, "offset " + offset);
      });
      view.setFloat32(108, 368, little);
      view.setInt16(368, -71, little);
      assert.strictEqual(decode(view.buffer).data[0], -71);
    });
  });

  QUnit.test("Reject incomplete frames and inconsistent voxel widths", function(assert) {
    assert.expect(3);
    var bytes = scalarFile(true, 4, 16, 0).buffer;
    assert.throws(function() { decode(bytes.slice(0, -1)); }, RangeError, "partial voxel");
    assert.throws(function() { decode(bytes.slice(0, -2)); }, RangeError, "missing last voxel");
    assert.throws(function() { decode(scalarFile(false, 4, 32, 0).buffer); }, RangeError, "bitpix mismatch");
  });
}());
