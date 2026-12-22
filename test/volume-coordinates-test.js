(function() {
  "use strict";

  var loaders = BrainBrowser.VolumeViewer.volume_loaders;

  // Check the public cursor and sampling paths as well as both transforms.
  function checkPoint(assert, volume, ijk, mm, value) {
    var voxel = { i: ijk[0], j: ijk[1], k: ijk[2] };
    var world = { x: mm[0], y: mm[1], z: mm[2] };
    assert.deepEqual(volume.voxelToWorld.apply(volume, ijk), world, "known world point");
    assert.deepEqual(volume.worldToVoxel.apply(volume, mm), voxel, "indices in header order");
    volume.setWorldCoords.apply(volume, mm);
    assert.deepEqual(volume.getVoxelCoords(), voxel, "cursor indices");
    assert.deepEqual(volume.getWorldCoords(), world, "cursor world point");
    assert.strictEqual(volume.getIntensityValue(), value, "sample at cursor");
  }

  function minc(order, value, callback) {
    var header = {
      order: ["time"].concat(order),
      time: { space_length: 2, start: 0, step: 1 },
      xspace: { space_length: 5, start: 10, step: -2 },
      yspace: { space_length: 6, start: 20, step: 3 },
      zspace: { space_length: 7, start: 30, step: 4 }
    };
    // Place a single landmark at XYZ (1, 2, 3) in the second frame.
    var point = { xspace: 1, yspace: 2, zspace: 3 };
    var data = new Uint8Array(2 * 5 * 6 * 7);
    var offset = 1;
    order.forEach(function(axis) {
      offset = offset * header[axis].space_length + point[axis];
    });
    data[offset] = value;
    loaders.minc({ header_source: JSON.stringify(header), raw_data_source: data.buffer }, function(volume) {
      volume.current_time = 1;
      callback(volume);
    });
  }

  QUnit.module("Shared volume coordinates");
  QUnit.test("Volume errors omit malformed header text, magic bytes and PNG sources", function(assert) {
    var reports = [];
    var off = BrainBrowser.events.addEventListener("error", function(event) { reports.push(event.message); });
    var OriginalImage = window.Image;
    var image;
    window.Image = function() { image = this; };
    try {
      function mincHeader(text) {
        loaders.minc({ header_source: text, raw_data_source: new ArrayBuffer(1) });
      }
      assert.throws(function() { mincHeader("private header"); }, /^Error: Invalid MINC header JSON\.$/);
      assert.throws(function() {
        mincHeader(JSON.stringify({ order: ["zspace", "yspace", "xspace"], xspace: {}, yspace: {},
          zspace: {}, datatype: "private type" }));
      }, /^Error: Unsupported MINC data type\.$/);
      var raw = new Uint8Array(348);
      raw.set([80, 82, 73, 86], 344);
      assert.throws(function() { loaders.nifti1({ nii_source: raw.buffer }); }, /^Error: Invalid NIfTI-1 magic number\.$/);
      loaders.png({ url: "private.png?token=secret" });
      image.onerror();
      loaders.png({ file: { files: [new File([], "private.png")] } });
      image.onerror();
      assert.deepEqual(reports, ["Invalid MINC header JSON.", "Unsupported MINC data type.",
        "Invalid NIfTI-1 magic number.", "Unable to decode PNG image.", "Unable to decode PNG image."]);
    } finally {
      window.Image = OriginalImage;
      off();
    }
  });

  ["xyz", "xzy", "yxz", "yzx", "zxy", "zyx"].forEach(function(names) {
    QUnit.test("MINC " + names, function(assert) {
      assert.expect(5);
      var done = assert.async();
      var order = names.split("").map(function(name) { return name + "space"; });
      var indices = names.split("").map(function(name) { return "xyz".indexOf(name) + 1; });
      minc(order, 91, function(volume) {
        checkPoint(assert, volume, indices, [8, 26, 42], 91);
        done();
      });
    });
  });

  QUnit.test("MINC nonorthogonal axes with negative steps and ZXY storage", function(assert) {
    assert.expect(5);
    var header = {
      order: ["zspace", "xspace", "yspace"],
      xspace: { space_length: 6, start: 10, step: -2 },
      yspace: { space_length: 7, start: -5, step: 5, direction_cosines: [0.6, 0.8, 0] },
      zspace: { space_length: 5, start: 15, step: -5, direction_cosines: [0, 0.6, 0.8] }
    };
    // At ZXY (1,3,2) the axis distances are X=4, Y=5, Z=10.
    // Their world vectors are (4,0,0), (3,4,0) and (0,6,8).
    var samples = new Uint8Array(5 * 6 * 7);
    samples[(1 * 6 + 3) * 7 + 2] = 93;
    loaders.minc({ header_source: JSON.stringify(header), raw_data_source: samples.buffer }, function(volume) {
      checkPoint(assert, volume, [1, 3, 2], [7, 10, 8], 93);
    });
  });

  QUnit.test("native zoom preserves the last pixel at fractional MINC spacing", function(assert) {
    var header = {
      order: ["zspace", "yspace", "xspace"],
      xspace: { space_length: 5, start: 0, step: -0.72 },
      yspace: { space_length: 1, start: 0, step: 0.72 },
      zspace: { space_length: 1, start: 0, step: 1 }
    };
    var row = new Uint8Array([91, 53, 17, 4, 1]);
    loaders.minc({ header_source: JSON.stringify(header), raw_data_source: row.buffer }, function(volume) {
      volume.color_map = { mapColors: mapRed };
      var image = volume.getSliceImage(volume.slice("zspace", 0), 1 / 0.72);
      assert.strictEqual(image.width, 5);
      assert.strictEqual(image.data[4 * 4], 91, "last column preserves the reflected edge");
    });
  });

  QUnit.test("MINC rejects unusable physical coordinates before reporting a loaded volume", function(assert) {
    assert.expect(5);
    function load(yspace) {
      var header = {
        order: ["zspace", "yspace", "xspace"],
        xspace: { space_length: 1, start: 0, step: 1 },
        yspace: yspace,
        zspace: { space_length: 1, start: 0, step: 1 }
      };
      loaders.minc({ header_source: JSON.stringify(header), raw_data_source: new ArrayBuffer(1) });
    }
    assert.throws(function() {
      load({ space_length: 1, start: 0, step: 1, direction_cosines: [1, 0, 0] });
    }, RangeError, "collinear directions");
    assert.throws(function() {
      load({ space_length: 1, start: 0, step: 1, direction_cosines: [1, 1e-15, 0] });
    }, RangeError, "ill-conditioned directions");
    assert.throws(function() {
      load({ space_length: 1, start: 0, step: 0 });
    }, RangeError, "zero step");
    assert.throws(function() {
      load({ space_length: 1, start: 0, step: "NaN" });
    }, RangeError, "nonfinite step");
    assert.throws(function() {
      load({ space_length: 1, start: "Infinity", step: 1 });
    }, RangeError, "nonfinite start");
  });

  QUnit.test("MINC preferred zoom fits the full Z extent", function(assert) {
    assert.expect(1);
    minc(["zspace", "yspace", "xspace"], 91, function(volume) {
      // The 28 mm through-plane extent limits the 140 pixel panel height.
      assert.strictEqual(volume.getPreferredZoom(280, 140), 5, "7 slices at 4 mm each");
    });
  });

  QUnit.test("MINC requires all samples of the final frame", function(assert) {
    assert.expect(2);
    var header = JSON.stringify({
      datatype: "int16",
      order: ["time", "zspace", "yspace", "xspace"],
      time: { space_length: 2, start: 0, step: 1 },
      xspace: { space_length: 2, start: 0, step: 1 },
      yspace: { space_length: 2, start: 0, step: 1 },
      zspace: { space_length: 3, start: 0, step: 1 }
    });
    var samples = new Int16Array(24);
    samples[23] = -79;
    assert.throws(function() {
      loaders.minc({ header_source: header, raw_data_source: samples.buffer.slice(0, -2) });
    }, RangeError, "one full int16 sample missing");
    loaders.minc({ header_source: header, raw_data_source: samples.buffer }, function(volume) {
      assert.strictEqual(volume.getIntensityValue(2, 1, 1, 1), -79, "last sample of second frame");
    });
  });

  QUnit.test("Reflected cursor and slice agree at both X edges", function(assert) {
    assert.expect(6);
    var done = assert.async();
    var header = {
      order: ["zspace", "yspace", "xspace"],
      xspace: { space_length: 3, start: 10, step: -2 },
      yspace: { space_length: 1, start: 0, step: 1 },
      zspace: { space_length: 1, start: 0, step: 1 }
    };
    loaders.minc({
      header_source: JSON.stringify(header),
      raw_data_source: new Uint8Array([42, 7, 91]).buffer
    }, function(volume) {
      [0, 2].forEach(function(x) {
        volume.setWorldCoords(10 - 2 * x, 0, 0);
        assert.strictEqual(volume.position.xspace, 2 - x, "display position");
        assert.strictEqual(volume.slice("xspace").data[0], x === 0 ? 42 : 91, "rendered slice");
        assert.strictEqual(volume.getIntensityValue(), volume.slice("xspace").data[0], "cursor value");
      });
      done();
    });
  });

  QUnit.test("Overlay samples two different MINC axis orders at one world point", function(assert) {
    assert.expect(5);
    var done = assert.async();
    minc(["zspace", "xspace", "yspace"], 90, function(first) {
      minc(["yspace", "zspace", "xspace"], 110, function(second) {
        loaders.overlay({ volumes: [first, second] }, function(volume) {
          volume.current_time = 1;
          checkPoint(assert, volume, [136, 154, 170], [8, 26, 42], 100);
          done();
        });
      });
    });
  });

  QUnit.test("flipping a non-square raster preserves channel order and the source", function(assert) {
    var flip = BrainBrowser.VolumeViewer.utils.flipArray;
    var pixels = new Uint8Array([1, 11, 2, 12, 3, 13, 4, 14, 5, 15, 6, 16]);
    var copy = flip(pixels, 6, 2);
    assert.notStrictEqual(copy.buffer, pixels.buffer);
    assert.deepEqual(Array.from(flip(pixels, 3, 2, { flipx: true, block_size: 2 })),
      [3, 13, 2, 12, 1, 11, 6, 16, 5, 15, 4, 14]);
    assert.deepEqual(Array.from(flip(pixels, 3, 2, { flipy: true, block_size: 2 })),
      [4, 14, 5, 15, 6, 16, 1, 11, 2, 12, 3, 13]);
    assert.deepEqual(pixels, copy);
  });

  QUnit.test("Keyboard edges and synced static and dynamic volumes", function(assert) {
    assert.expect(7);
    var done = assert.async();
    var canvas = document.createElement("canvas");
    function press(which, backwards) {
      var key = document.createEvent("Event");
      key.initEvent("keydown", true, true);
      Object.defineProperty(key, "which", { value: which });
      key.shiftKey = !!backwards;
      canvas.dispatchEvent(key);
    }
    minc(["zspace", "yspace", "xspace"], 91, function(volume) {
      BrainBrowser.VolumeViewer.start(document.createElement("div"), function(viewer) {
        var still = { header: {}, current_time: 0 };
        var shorter = { header: { time: { space_length: 1 } }, current_time: 0 };
        var redraws = 0;
        volume.display = [];
        volume.position.xspace = 4;
        volume.position.yspace = 5;
        volume.position.zspace = 0;
        viewer.dom_element.appendChild(canvas);
        viewer.active_panel = { canvas: canvas, volume: volume, slice: volume.slice("zspace") };
        [39, 38, 39, 38].forEach(function(key) { press(key); });
        assert.deepEqual([volume.position.xspace, volume.position.yspace], [4, 5], "right and up stop on the last pixel");
        press(37);
        press(40);
        assert.deepEqual(volume.getWorldCoords(), { x: 8, y: 32, z: 30 }, "left follows reflected X, down follows Y");
        for (var i = 0; i < 5; i++) { press(37); press(40); }
        assert.deepEqual(volume.getWorldCoords(), { x: 2, y: 20, z: 30 }, "left and down stop on the first pixel");
        viewer.synced = true;
        viewer.volumes = [volume, still, shorter];
        viewer.redrawVolumes = function() { redraws++; };
        press(32, true);
        assert.strictEqual(volume.current_time, 0, "step backward");
        press(32);
        assert.strictEqual(volume.current_time, 1, "step forward");
        assert.deepEqual([still.current_time, shorter.current_time], [0, 0], "static and shorter layers stay at zero");
        assert.strictEqual(redraws, 2, "both steps redraw without errors");
        viewer.active_panel = null;
        viewer.volumes = [];
        viewer.dispose();
        done();
      });
    });
  });

  function mapRed(values, options) {
    for (var index = 0; index < values.length; index++) {
      options.destination[4 * index] = values[index];
    }
  }

  QUnit.test("Overlay applies each weight once and rounds after blending", function(assert) {
    assert.expect(2);
    minc(["zspace", "xspace", "yspace"], 41, function(first) {
      minc(["yspace", "zspace", "xspace"], 81, function(second) {
        first.color_map = second.color_map = { mapColors: mapRed };
        loaders.overlay({ volumes: [first, second] }, function(overlay) {
          overlay.size = 64;
          overlay.setWorldCoords(8, 26, 42);
          var slice = overlay.slice("zspace");
          var pixel = 4 * (6 * 64 + 40); // Landmark at (8, 26) mm.
          assert.strictEqual(overlay.getSliceImage(slice).data[pixel], 61, "20.5 + 40.5");
          overlay.blend_ratios = [0.25, 0.75];
          assert.strictEqual(overlay.getSliceImage(slice).data[pixel], 71, "10.25 + 60.75");
        });
      });
    });
  });

  QUnit.test("Overlay pixels use the sampled frame and nearest voxel bounds", function(assert) {
    assert.expect(6);
    var done = assert.async();
    var header = {
      order: ["time", "zspace", "yspace", "xspace"],
      time: { space_length: 2, start: 0, step: 1 },
      xspace: { space_length: 2, start: 0, step: 1 },
      yspace: { space_length: 2, start: 0, step: 1 },
      zspace: { space_length: 1, start: 0, step: 1 }
    };
    var data = new Uint8Array([10, 11, 12, 13, 20, 21, 22, 23]);
    loaders.minc({ header_source: JSON.stringify(header), raw_data_source: data.buffer }, function(layer) {
      layer.color_map = { mapColors: mapRed };
      loaders.overlay({ volumes: [layer] }, function(overlay) {
        overlay.size = 4;
        overlay.setWorldCoords(0, 0, 0);
        layer.current_time = 1;
        assert.strictEqual(overlay.getIntensityValue(), 20, "follow layer playback by default");
        var first = overlay.slice("zspace", 128, 0);
        assert.strictEqual(overlay.getSliceImage(first, 2).data[4 * (4 * 8 + 4)], 10, "explicit zero overrides playback");
        overlay.current_time = 1;
        layer.current_time = 0;
        var pixels = overlay.getSliceImage(overlay.slice("zspace"), 2).data;
        // Row 4 crosses y=0. Columns 3, 4, 6 and 7 sample x=-0.5, 0, 1 and 1.5.
        function red(column) { return pixels[4 * (4 * 8 + column)]; }
        assert.strictEqual(red(3), 20, "nearest low edge rounds to voxel zero");
        assert.strictEqual(red(4), overlay.getIntensityValue(), "pixel and probe agree");
        assert.strictEqual(red(6), 21, "last voxel in the requested frame");
        assert.strictEqual(red(7), 0, "outside the image cannot wrap to the next row");
        done();
      });
    });
  });

  function overlayRow(overlay, slice) {
    var pixels = overlay.getSliceImage(slice, 2).data;
    return Array.from({ length: 8 }, function(_, x) { return pixels[4 * (4 * 8 + x)]; });
  }

  QUnit.test("Overlay samples each world position and keeps the requested plane", function(assert) {
    assert.expect(7);
    // Two 2 mm X samples at -1 and +1. Each bright band spans four
    // half-millimetre pixels. The first pixel is exactly on the low edge.
    var header = {
      order: ["zspace", "yspace", "xspace"],
      xspace: { space_length: 2, start: -1, step: 2 },
      yspace: { space_length: 2, start: 0, step: 1 },
      zspace: { space_length: 2, start: 0, step: 1 }
    };
    var data = new Uint8Array([10, 11, 12, 13, 20, 21, 22, 23]);
    loaders.minc({ header_source: JSON.stringify(header), raw_data_source: data.buffer }, function(layer) {
      layer.color_map = { mapColors: mapRed };
      loaders.overlay({ volumes: [layer] }, function(overlay) {
        overlay.size = 4;
        overlay.setWorldCoords(0, 0, 0);
        var first = overlay.slice("zspace");
        var second = overlay.slice("zspace", 129);
        assert.deepEqual(overlayRow(overlay, first), [10, 10, 10, 10, 11, 11, 11, 11], "no early rounding");
        assert.deepEqual(overlayRow(overlay, second), [20, 20, 20, 20, 21, 21, 21, 21], "explicit Z plane");
        assert.strictEqual(overlayRow(overlay, second)[6], overlay.getIntensityValue(129, 128, 129), "X=1 mm");
        assert.strictEqual(overlayRow(overlay, overlay.slice("xspace", 127))[4], 10, "X plane at -1 mm");
        assert.strictEqual(overlayRow(overlay, overlay.slice("yspace", 129))[4], 13, "Y plane at 1 mm");
        assert.deepEqual(overlay.getWorldCoords(), { x: 0, y: 0, z: 0 }, "cursor stays put");
        overlay.setWorldCoords(0, 0, 1);
        assert.deepEqual(overlayRow(overlay, first), [10, 10, 10, 10, 11, 11, 11, 11], "retained plane");
      });
    });
  });

  QUnit.test("Overlay preserves native order and reflected half-voxel boundaries", function(assert) {
    assert.expect(2);
    // Stored (i,j,k) maps to (1 - 2j, i, k). At X = 0 choose j = 1;
    // X = -2 is just outside the image, while X = 1.5 still samples j = 0.
    var rows = [[0, -2, 0, 1], [1, 0, 0, 0], [0, 0, 1, 0]];
    var bytes = niftiFixture([2, 2, 2], [1, 2, 1], 1, rows, function(i, j, k) {
      return 10 + i + 2 * j + 4 * k;
    });
    loaders.nifti1({ nii_source: bytes }, function(layer) {
      layer.color_map = { mapColors: mapRed };
      loaders.overlay({ volumes: [layer] }, function(overlay) {
        overlay.size = 4;
        overlay.setWorldCoords(0, 0, 0);
        assert.deepEqual(overlayRow(overlay, overlay.slice("zspace", 129)), [0, 16, 16, 16, 16, 14, 14, 14]);
        assert.deepEqual(Array.from(overlay.slice("xspace", 127).slices[0].data), [16, 17, 12, 13]);
      });
    });
  });

  QUnit.test("MGH preserves a single slice and subsequent frames in either byte order", function(assert) {
    assert.expect(16);
    [true, false].forEach(function(little) {
      var bytes = new ArrayBuffer(284 + 2 * 3 * 1 * 2 * 4);
      var view = new DataView(bytes);
      [1, 2, 3, 1, 2, 1].forEach(function(value, i) { view.setInt32(4 * i, value, little); });
      view.setInt16(28, 1, little);
      [2, 4, 6, 1, 0, 0, 0, 1, 0, 0, 0, 1, 10, 20, 30].forEach(function(value, i) {
        view.setFloat32(30 + i * 4, value, little);
      });
      view.setInt32(284 + 11 * 4, -12345678, little);
      loaders.mgh({ source: bytes }, function(volume) {
        volume.current_time = 1;
        checkPoint(assert, volume, [1, 2, 0], [10, 22, 27], -12345678);
        volume.color_map = { mapColors: function() {} };
        var panel = volume.getSliceImage(volume.slice("xspace"), 0.125);
        assert.deepEqual([panel.width, panel.height], [1, 1], "subpixel extents remain drawable");
      });
      assert.strictEqual(view.getInt32(284 + 11 * 4, little), -12345678, "borrowed bytes unchanged");
      view.setInt32(16, 0, little);
      loaders.mgh({ source: bytes }, function(volume) {
        assert.strictEqual(volume.data.length, 6, "classic zero frame field denotes one volume");
      });
    });
  });

  QUnit.test("Classic scalar loaders agree for files, URLs and cancelled reads", async function(assert) {
    assert.expect(12);
    var nii = niftiFixture([2, 1, 1], [1, 1, 1], 1,
      [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0]], function(i) { return 17 - 38 * i; });
    var mgh = new DataView(new ArrayBuffer(288));
    [1, 2, 1, 1, 1, 4].forEach(function(n, i) { mgh.setInt32(4 * i, n); });
    mgh.setInt16(284, 17);
    mgh.setInt16(286, -21);
    async function verify(loader, prefix, bytes) {
      var url = URL.createObjectURL(new Blob([bytes]));
      var compressed = pako.gzip(new Uint8Array(bytes));
      var zipped = URL.createObjectURL(new Blob([compressed]));
      var file = new File([compressed], "test.gz");
      var controller = new AbortController();
      function read(kind, input) {
        var options = { signal: controller.signal, maxDecodedBytes: bytes.byteLength };
        options[prefix + kind] = input;
        return new Promise(function(resolve) { loader(options, resolve); });
      }
      try {
        var local = await read("file", { files: [file] });
        var remote = await read("url", url);
        assert.deepEqual(Array.from(local.data), [17, -21], "gzip FileReader");
        assert.deepEqual(Array.from(remote.data), [17, -21], "XHR");
        var remoteZip = await read("url", zipped);
        assert.deepEqual(Array.from(remoteZip.data), [17, -21], "gzip XHR");
        var error = await new Promise(function(resolve) {
          var limited = { maxDecodedBytes: bytes.byteLength - 1, onError: resolve };
          limited[prefix + "url"] = zipped;
          loader(limited, function() { resolve(null); });
        });
        assert.ok(error instanceof Error, "gzip XHR enforces decoded byte limit");
        controller.abort();
        var cancelled = { signal: controller.signal };
        cancelled[prefix + "source"] = bytes;
        var called = false;
        loader(cancelled, function() { called = true; });
        assert.notOk(called, "an aborted signal also suppresses a direct read");
        var limited = { maxDecodedBytes: bytes.byteLength - 1 };
        limited[prefix + "source"] = bytes;
        assert.throws(function() { loader(limited); }, RangeError, "direct reads respect the byte limit");
      } finally {
        URL.revokeObjectURL(url);
        URL.revokeObjectURL(zipped);
      }
    }
    await verify(loaders.nifti1, "nii_", nii);
    await verify(loaders.mgh, "", mgh.buffer);
  });

  QUnit.test("MGH fastest dimension first, YZX", function(assert) {
    assert.expect(5);
    var done = assert.async();
    var bytes = new ArrayBuffer(284 + 4 * 6 * 8);
    var header = new DataView(bytes);
    // Big-endian version, sizes, one frame and unsigned byte samples.
    [1, 4, 6, 8, 1, 0].forEach(function(value, index) {
      header.setInt32(index * 4, value);
    });
    header.setInt16(28, 1);
    // Unit spacing, file axes Y, Z, X and centre at world origin.
    [1, 1, 1, 0, 1, 0, 0, 0, 1, 1, 0, 0].forEach(function(value, index) {
      header.setFloat32(30 + index * 4, value);
    });
    header.setUint8(284 + 1 + 4 * (3 + 6 * 6), 77);
    loaders.mgh({ source: bytes }, function(volume) {
      checkPoint(assert, volume, [1, 3, 6], [2, -1, 0], 77);
      done();
    });
  });

  QUnit.test("MGH anisotropic YZX spacing and repeatable signed reads", function(assert) {
    assert.expect(13);
    var payload_end = 284 + 2 * 4 * 6 * 8;
    var bytes = new ArrayBuffer(payload_end + 16);
    var view = new DataView(bytes);
    [1, 4, 6, 8, 1, 4, 0].forEach(function(value, index) {
      view.setInt32(4 * index, value);
    });
    view.setInt16(28, 1);
    // Stored axes are +Y, +Z, +X with 2, 3, 4 mm steps. Scanner RAS
    // (10,20,30) is at (2,3,4). A displacement of (-1,1,2) adds (8,-2,3).
    [2, 3, 4, 0, 1, 0, 0, 0, 1, 1, 0, 0, 10, 20, 30].forEach(function(value, index) {
      view.setFloat32(30 + 4 * index, value);
    });
    var landmark = 284 + 2 * (1 + 4 * (4 + 6 * 6));
    view.setInt16(landmark, -1234);
    view.setFloat32(payload_end, 2000);
    [1, 2].forEach(function(pass) {
      loaders.mgh({ source: bytes }, function(volume) {
        checkPoint(assert, volume, [1, 4, 6], [18, 18, 33], -1234);
        assert.strictEqual(view.getInt16(landmark), -1234, "caller bytes unchanged on pass " + pass);
      });
    });
    assert.throws(function() {
      loaders.mgh({ source: bytes.slice(0, payload_end - 1) });
    }, RangeError, "reject a partial final sample");
  });

  QUnit.test("MGH oblique scanner coordinates with unequal axis spacing", function(assert) {
    assert.expect(5);
    var bytes = new ArrayBuffer(284 + 4 * 6 * 8);
    var view = new DataView(bytes);
    [1, 4, 6, 8, 1, 0, 0].forEach(function(value, index) {
      view.setInt32(4 * index, value);
    });
    view.setInt16(28, 1);
    [2, 3, 4, 0.8, 0.6, 0, -0.6, 0.8, 0, 0, 0, 1, 10, 20, 30].forEach(function(value, index) {
      view.setFloat32(30 + 4 * index, value);
    });
    // Relative to the centre (2,3,4), the landmark has displacement
    // (2,6,8) mm before rotation, or (-2,6,8) mm in scanner coordinates.
    view.setUint8(284 + 3 + 4 * (5 + 6 * 6), 91);
    loaders.mgh({ source: bytes }, function(volume) {
      var world = volume.voxelToWorld(3, 5, 6);
      assert.ok(Math.abs(volume.header.xspace.step - 2) < 1e-6, "2 mm X step");
      assert.ok(Math.abs(volume.header.yspace.step - 3) < 1e-6, "3 mm Y step");
      assert.ok(Math.abs(world.x - 8) < 1e-5 && Math.abs(world.y - 26) < 1e-5 &&
        Math.abs(world.z - 38) < 1e-5, "known scanner RAS position");
      volume.setWorldCoords(8, 26, 38);
      assert.deepEqual(volume.getVoxelCoords(), { i: 3, j: 5, k: 6 }, "known stored landmark");
      assert.strictEqual(volume.getIntensityValue(), 91, "sample at patient point");
    });
  });

  QUnit.test("Oblique NIfTI and MGH preserve one landmark when two columns favour Z", function(assert) {
    assert.expect(9);
    // Orthonormal directions with denominator 31. The second and third
    // both point mostly along Z. Ignoring spacing would swap Y and Z.
    var directions = [-27, 14, 6, -6, -21, 22, 14, 18, 21].map(function(x) { return x / 31; });
    var rows = [[-54, -30, 14, 452], [28, -105, 18, 807], [12, 110, 21, 492]].map(function(row) {
      return row.map(function(x) { return x / 31; });
    });
    var nii = niftiFixture([4, 6, 8], [2, 5, 1], 2, rows, function(i, j, k, t) {
      return t * 1000 + k * 100 + j * 10 + i;
    });
    var mgh = new DataView(new ArrayBuffer(284 + 2 * 4 * 6 * 8 * 2));
    [1, 4, 6, 8, 2, 4].forEach(function(n, i) { mgh.setInt32(i * 4, n); });
    mgh.setInt16(28, 1);
    [2, 5, 1].concat(directions, [10, 20, 30]).forEach(function(n, i) {
      mgh.setFloat32(30 + 4 * i, n);
    });
    mgh.setInt16(284 + 2 * (3 + 4 * (5 + 6 * (6 + 8))), 1653);

    function verify(volume, ijk) {
      // Stored (3,5,6) is (2,10,2) mm beyond the centre before rotation.
      // Rotating adds (-86,-146,274)/31 to scanner RAS (10,20,30).
      var world = volume.voxelToWorld.apply(volume, ijk);
      assert.ok(Math.abs(world.x - 224/31) < 1e-5 && Math.abs(world.y - 474/31) < 1e-5 &&
        Math.abs(world.z - 1204/31) < 1e-5, "known scanner coordinates");
      assert.strictEqual(volume.header.yspace.space_length, 6, "normalized axes determine the panel");
      volume.setWorldCoords(224/31, 474/31, 1204/31);
      assert.deepEqual(volume.getVoxelCoords(), { i: ijk[0], j: ijk[1], k: ijk[2] }, "cursor order");
      volume.current_time = 1;
      assert.strictEqual(volume.getIntensityValue(), 1653, "second frame at scanner landmark");
    }
    loaders.nifti1({ nii_source: nii }, function(volume) {
      assert.strictEqual(volume.header.nifti.displayTransform, "sform", "keep the scanner transform");
      verify(volume, [6, 5, 3]);
    });
    loaders.mgh({ source: mgh.buffer }, function(volume) { verify(volume, [3, 5, 6]); });
  });

  QUnit.test("PNG centred image with a single Z slice", function(assert) {
    assert.expect(5);
    var done = assert.async();
    var canvas = document.createElement("canvas");
    canvas.width = 5;
    canvas.height = 3;
    var context = canvas.getContext("2d");
    context.fillRect(0, 0, 5, 3);
    context.fillStyle = "#808080";
    context.fillRect(3, 0, 1, 1);
    loaders.png({ source: canvas.toDataURL("image/png"), step: { x: 2, y: 3 } }, function(volume) {
      checkPoint(assert, volume, [0, 2, 3], [2, 3, 0], 128);
      done();
    });
  });

  QUnit.test("PNG preserves sparse landmarks and grayscale transparency", function(assert) {
    assert.expect(4);
    var canvas = document.createElement("canvas");
    canvas.width = 101;
    canvas.height = 1;
    var context = canvas.getContext("2d");
    context.fillRect(0, 0, 101, 1);
    context.fillStyle = "#ff0000";
    context.fillRect(100, 0, 1, 1);
    function checkPixel(pixel, message) {
      loaders.png({ source: canvas }, function(volume) {
        assert.strictEqual(volume.header.datatype, "rgb8", message);
        var bytes = new Uint8Array(volume.data.buffer, 400, 4);
        assert.deepEqual(Array.prototype.slice.call(bytes), pixel, message);
      });
    }
    checkPixel([255, 0, 0, 255], "one red marker among 100 gray pixels");
    context.clearRect(100, 0, 1, 1);
    checkPixel([0, 0, 0, 0], "one transparent pixel among 100 opaque pixels");
  });
}());
