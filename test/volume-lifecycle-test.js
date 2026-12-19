// SPDX-License-Identifier: AGPL-3.0-or-later
(function() {
  "use strict";

  var VolumeViewer = BrainBrowser.VolumeViewer;
  var loaders = VolumeViewer.volume_loaders;

  function fixture() {
    var axis = { space_length: 4, start: 0, step: 1 };
    return {
      type: "minc",
      header_source: JSON.stringify({
        order: ["zspace", "yspace", "xspace"], xspace: axis, yspace: axis, zspace: axis
      }),
      raw_data_source: new Uint8Array(64).buffer,
      views: ["zspace"]
    };
  }

  function mount(element, mapColors) {
    element = element || document.getElementById("qunit-fixture").appendChild(document.createElement("div"));
    return VolumeViewer.start(element, function(viewer) {
      viewer.setDefaultPanelSize(32, 32);
      var load = BrainBrowser.loader.loadColorMapFromURL;
      try {
        BrainBrowser.loader.loadColorMapFromURL = function(url, done) {
          done({ mapColors: mapColors || function() {} });
        };
        viewer.loadDefaultColorMapFromURL("test", "#fff");
      } finally {
        BrainBrowser.loader.loadColorMapFromURL = load;
      }
    });
  }

  function press(target, code) {
    var key = document.createEvent("Event");
    key.initEvent("keydown", true, true);
    Object.defineProperty(key, "which", { value: code });
    target.dispatchEvent(key);
    return key.defaultPrevented;
  }

  function pressRight(target) {
    return press(target, 39);
  }

  QUnit.module("Volume viewer lifecycle");

  // Values are 50z + 10y + x in storage order. The second scan reverses
  // X and starts one slice higher, so synchronization must repaint Z too.
  function scan(reflected) {
    var data = new Uint8Array(5 * 3 * 4);
    for (var i = 0; i < data.length; i++) {
      data[i] = 50 * Math.floor(i / 15) + 10 * (Math.floor(i / 5) % 3) + i % 5;
    }
    return {
      type: "minc", views: ["zspace"], raw_data_source: data.buffer,
      header_source: JSON.stringify({
        order: ["zspace", "yspace", "xspace"],
        xspace: { space_length: 5, start: reflected ? 18 : 10, step: reflected ? -2 : 2 },
        yspace: { space_length: 3, start: 20, step: 1 },
        zspace: { space_length: 4, start: reflected ? 31 : 30, step: 1 }
      })
    };
  }

  QUnit.test("wheel zoom preserves a reflected sample and releases the canvas on disposal", async function(assert) {
    var viewer = mount();
    try {
      var volume = await new Promise(function(resolve) { viewer.loadVolume(scan(true), resolve); });
      var panel = volume.display.getPanel("zspace");
      var zoom = panel.zoom;
      volume.setWorldCoords(16, 21, 33);
      function wheel(delta) {
        return !panel.canvas.dispatchEvent(new WheelEvent("wheel", { deltaY: delta, cancelable: true }));
      }
      assert.notOk(wheel(0), "no vertical movement leaves scrolling to the host");
      assert.ok(wheel(-100));
      await new Promise(function(resolve) { setTimeout(resolve, 0); });
      assert.strictEqual(panel.zoom, zoom * 1.05);
      assert.strictEqual(panel.slice_image.width, 33, "32 pixels at 105 percent, rounded down");
      assert.strictEqual(volume.getIntensityValue(), 111);
      assert.ok(wheel(100));
      assert.ok(Math.abs(panel.zoom - zoom) < 1e-10);
      viewer.dispose();
      assert.notOk(wheel(-100));
    } finally {
      viewer.dispose();
    }
  });

  QUnit.test("a reduced slice keeps the cursor on the selected raster pixel", async function(assert) {
    var v = mount();
    try {
      v.setDefaultPanelSize(3, 4);
      var volume = await new Promise(function(resolve) { v.loadVolume(scan(false), resolve); });
      var panel = volume.display.getPanel("zspace");
      assert.strictEqual(panel.slice_image.width, 3);
      // The three columns display source indices 0, 1 and 3 of a five-voxel row.
      [0, 1, 3].forEach(function(index, column) {
        panel.updateVolumePosition(column + 0.5, 1.5);
        assert.strictEqual(volume.position.xspace, index);
        assert.strictEqual(panel.getCursorPosition().x, column + 0.5);
      });
    } finally {
      v.dispose();
    }
  });

  function redChannel(data, options) {
    data.forEach(function(value, i) {
      options.destination[i * 4] = value;
      options.destination[i * 4 + 3] = 255;
    });
  }

  function temporalScan(first) {
    var scan = fixture();
    var header = JSON.parse(scan.header_source);
    header.order.unshift("time");
    header.time = { space_length: 2, start: 0, step: 1 };
    scan.header_source = JSON.stringify(header);
    scan.raw_data_source = new Uint8Array(128).fill(first).fill(first + 10, 64).buffer;
    return scan;
  }

  QUnit.test("an overlay waits for initial slices and excludes cancelled scans", async function(assert) {
    var viewer = mount(null, redChannel);
    try {
      var cancel = new AbortController();
      var second = temporalScan(100);
      second.signal = cancel.signal;
      viewer.loadVolume(temporalScan(10));
      viewer.loadVolume(second);
      var blend = new Promise(function(resolve) { viewer.createOverlay({}, resolve); });
      viewer.loadVolume(temporalScan(200));
      cancel.abort();
      var overlay = await blend;
      assert.strictEqual(viewer.volumes[2], overlay, "the overlay keeps its original slot");
      assert.strictEqual(viewer.volumes[3].getIntensityValue(), 200, "later scans stay separate");
      assert.strictEqual(overlay.volumes.length, 1);
      assert.strictEqual(overlay.volumes[0], viewer.volumes[0]);
      assert.deepEqual(overlay.blend_ratios, [1]);
      assert.strictEqual(overlay.getIntensityValue(), 10, "the cancelled scan contributes no signal");
      var panel = overlay.display.getPanel("zspace");
      assert.strictEqual(panel.slice_image.data[4 * (16 * 32 + 16)], 10);

      panel.updateSlice(function() { assert.ok(false, "retired panel callback"); });
      var fresh = await new Promise(function(resolve) {
        viewer.loadVolumes({ volumes: [temporalScan(40)], complete: function() { resolve(viewer.volumes[0]); } });
      });
      viewer.syncPosition(panel, overlay, "zspace");
      assert.deepEqual(fresh.getWorldCoords(), { x: 2, y: 2, z: 2 }, "late sync cannot move a replacement");
    } finally {
      viewer.dispose();
    }
  });

  QUnit.test("linked overlays follow native frames on redraw and same-plane synchronization", async function(assert) {
    var viewer = mount(null, redChannel);
    try {
      var native = await new Promise(function(resolve) { viewer.loadVolume(temporalScan(20), resolve); });
      var overlay = await new Promise(function(resolve) { viewer.createOverlay({}, resolve); });
      var panel = overlay.display.getPanel("zspace");
      native.setWorldCoords(0, 0, 0);
      function verify(frame) {
        assert.deepEqual(panel.slice.frames, [frame]);
        assert.strictEqual(panel.slice_image.data[4 * (16 * 32 + 16)], 20 + 10 * frame);
        assert.strictEqual(overlay.getIntensityValue(), 20 + 10 * frame);
      }
      verify(0);
      native.current_time = 1;
      viewer.redrawVolume(0);
      await new Promise(function(resolve) { setTimeout(resolve, 0); });
      verify(1);
      native.current_time = 0;
      viewer.syncPosition(native.display.getPanel("zspace"), native, "zspace");
      await new Promise(function(resolve) { setTimeout(resolve, 0); });
      verify(0);
      overlay.current_time = 1;
      viewer.syncPosition(native.display.getPanel("zspace"), native, "zspace");
      await new Promise(function(resolve) { setTimeout(resolve, 0); });
      verify(1);
      viewer.syncPosition(panel, overlay, "zspace");
      await new Promise(function(resolve) { setTimeout(resolve, 0); });
      var source = native.display.getPanel("zspace");
      assert.strictEqual(source.slice.data[0], 20, "the linked native plane also checks its actual frame");
      native.current_time = 1;
      viewer.syncPosition(panel, overlay, "zspace");
      await new Promise(function(resolve) { setTimeout(resolve, 0); });
      assert.strictEqual(source.slice.data[0], 30);
      var image = panel.slice_image;
      viewer.syncPosition(source, native, "zspace");
      await new Promise(function(resolve) { setTimeout(resolve, 0); });
      assert.strictEqual(panel.slice_image, image, "a matching plane and frame only move the cursor");
    } finally {
      viewer.dispose();
    }
  });

  QUnit.test("a single redraw refreshes only the requested scan and its own overlays", async function(assert) {
    var viewer = mount(null, redChannel);
    function load(description) {
      return new Promise(function(resolve) { viewer.loadVolume(description, resolve); });
    }
    try {
      var first = await load(temporalScan(20));
      var second = await load(temporalScan(80));
      var linked = await load({ type: "overlay", views: ["zspace"], volumes: [first] });
      var other = await load({ type: "overlay", views: ["zspace"], volumes: [second] });
      var updates = [];
      viewer.addEventListener("sliceupdate", function(event) {
        updates.push(viewer.volumes.indexOf(event.volume));
      });
      viewer.redrawVolume(99);
      await new Promise(function(resolve) { setTimeout(resolve, 0); });
      assert.deepEqual(updates, [], "an unknown ID cannot trigger a full redraw");

      first.current_time = 1;
      viewer.redrawVolume(0);
      await new Promise(function(resolve) { setTimeout(resolve, 0); });
      assert.deepEqual(updates.sort(), [0, 2], "one update for each affected panel");
      var center = 4 * (16 * 32 + 16);
      assert.strictEqual(linked.display.getPanel("zspace").slice_image.data[center], 30);
      assert.strictEqual(other.display.getPanel("zspace").slice_image.data[center], 80);
    } finally {
      viewer.dispose();
    }
  });

  QUnit.test("an interrupted overlay cannot publish an empty or retired display", async function(assert) {
    var viewer = mount(null, redChannel);
    try {
      var published = 0;
      function stale() { published++; }
      var cancel = new AbortController();
      var scan = temporalScan(10);
      scan.signal = cancel.signal;
      viewer.loadVolume(scan);
      viewer.createOverlay({}, stale);
      cancel.abort();
      await new Promise(function(resolve) { setTimeout(resolve, 0); });
      assert.strictEqual(viewer.dom_element.childElementCount, 0, "no display after the only layer was discarded");
      viewer.clearVolumes();

      cancel = new AbortController();
      var loaded = new Promise(function(resolve) { viewer.loadVolume(temporalScan(30), resolve); });
      viewer.createOverlay({ signal: cancel.signal }, stale);
      cancel.abort();
      await loaded;
      await new Promise(function(resolve) { setTimeout(resolve, 0); });
      assert.strictEqual(viewer.dom_element.childElementCount, 1, "cancelling a blend leaves its source intact");

      viewer.loadVolume(temporalScan(40));
      viewer.createOverlay({}, stale);
      viewer.clearVolumes();
      await new Promise(function(resolve) { setTimeout(resolve, 0); });
      assert.strictEqual(viewer.dom_element.childElementCount, 0, "batch replacement cancels a waiting blend");
      assert.strictEqual(published, 0);
    } finally {
      viewer.dispose();
    }
  });

  QUnit.test("overlay picks use the displayed raster and only live scan layers", async function(assert) {
    var viewer = mount(null, redChannel);
    try {
      viewer.setDefaultPanelSize(256, 256);
      var cancel = new AbortController();
      var first = scan(true);
      first.signal = cancel.signal;
      viewer.loadVolume(first);
      var second = scan(false);
      var header = JSON.parse(second.header_source);
      header.yspace.direction_cosines = [0.6, 0.8, 0];
      second.header_source = JSON.stringify(header);
      var native = await new Promise(function(resolve) {
        viewer.loadVolume(second, resolve);
        cancel.abort();
      });
      assert.strictEqual(viewer.volumes[1], native, "surviving scan keeps its original index");
      var overlay = await new Promise(function(resolve) { viewer.createOverlay({}, resolve); });
      assert.deepEqual(overlay.blend_ratios, [1], "a cancelled slot has no share of the signal");
      var panel = overlay.display.getPanel("zspace");
      overlay.setWorldCoords(0, 0, 32);
      await new Promise(function(resolve) { panel.updateSlice(resolve); });
      viewer.draw();
      // World (24,17,32) maps to storage (0.625,1.25,2), nearest (1,1,2).
      assert.strictEqual(panel.context.getImageData(152, 111, 1, 1).data[0], 111);
      panel.updateVolumePosition(152, 111);
      assert.strictEqual(overlay.getIntensityValue(), 111, "readout agrees with paint after cancellation");
      panel.zoom = 1.05;
      panel.updateSlice();
      assert.deepEqual(panel.getCursorPosition(), { x: 152, y: 111 }, "cursor waits for the new raster");
      panel.updateVolumePosition(152, 111);
      assert.deepEqual(overlay.getWorldCoords(), { x: 24, y: 17, z: 32 }, "queued zoom has not been painted");
      assert.strictEqual(overlay.getIntensityValue(), 111);
      viewer.syncPosition(panel, overlay, "zspace");
      assert.strictEqual(native.getIntensityValue(), 111, "linked scan agrees with the visible sample");
      viewer.setDefaultPanelSize(32, 32);
      var another = await new Promise(function(resolve) { viewer.createOverlay({}, resolve); });
      assert.deepEqual(another.blend_ratios, [1], "derived overlays are never counted as additional scans");
    } finally {
      viewer.dispose();
    }
  });

  QUnit.test("a pinch survives focus moving to another panel and ends on cancel or blur", function(assert) {
    var viewer = mount();
    function touch(panel, type, xs, touchesOnly) {
      var box = panel.canvas.getBoundingClientRect();
      var event = new Event(type, { bubbles: true, cancelable: true });
      event.touches = xs.map(function(x) {
        return { clientX: box.left + x, clientY: box.top + 10 };
      });
      if (!touchesOnly) event.targetTouches = event.touches;
      panel.canvas.dispatchEvent(event);
      return event.defaultPrevented;
    }
    try {
      viewer.loadVolume(fixture());
      viewer.loadVolume(fixture());
      var first = viewer.volumes[0].display.getPanel("zspace");
      var second = viewer.volumes[1].display.getPanel("zspace");
      var zoom = first.zoom;
      touch(first, "touchstart", [5, 15]);
      touch(second, "touchstart", [12]);
      assert.strictEqual(viewer.active_panel, second, "keyboard focus follows the latest contact");
      assert.ok(touch(first, "touchmove", [5, 20]));
      assert.strictEqual(first.zoom, zoom * 1.05, "the first pinch keeps its baseline");
      touch(second, "touchcancel", []);
      assert.notOk(touch(second, "touchmove", [13]), "cancellation releases the second drag");
      assert.ok(touch(first, "touchmove", [5, 25]), "cancellation only affects its own panel");
      window.dispatchEvent(new Event("blur"));
      assert.notOk(touch(first, "touchmove", [5, 30]), "window blur ends even an unfocused pinch");
      touch(first, "touchstart", [5, 15]);
      first.canvas.blur();
      assert.notOk(touch(first, "touchmove", [5, 20]), "leaving the panels ends the pinch");
      first.canvas.addEventListener("focus", function() { second.canvas.focus(); }, { once: true });
      touch(first, "touchstart", [5]);
      assert.strictEqual(viewer.active_panel, second);
      assert.notOk(touch(first, "touchmove", [8]), "a host redirecting focus prevents a new drag");
      touch(first, "touchend", []);
      var x = first.image_center.x;
      touch(first, "touchstart", [5, 10, 15], true);
      assert.ok(touch(first, "touchmove", [8, 13, 18], true));
      assert.strictEqual(first.image_center.x, x + 3, "three fingers pan even without targetTouches");
      touch(first, "touchend", [], true);
      touch(first, "touchstart", [5, 15]);
      viewer.dispose();
      assert.notOk(touch(first, "touchmove", [5, 20]), "detached panels release the gesture");
    } finally {
      viewer.dispose();
    }
  });

  QUnit.test("a host redirecting focus during a mouse press keeps the drag and shortcuts inactive", function(assert) {
    var viewer = mount();
    try {
      viewer.loadVolume(fixture());
      var panel = viewer.volumes[0].display.getPanel("zspace");
      var canvas = panel.canvas;
      var input = viewer.dom_element.appendChild(document.createElement("input"));
      var point = panel.volume.getWorldCoords();
      var box = canvas.getBoundingClientRect();
      canvas.addEventListener("focus", function() { input.focus(); }, { once: true });
      canvas.dispatchEvent(new MouseEvent("mousedown", {
        bubbles: true, cancelable: true, ctrlKey: true, clientX: box.left + 4, clientY: box.top + 4
      }));
      assert.strictEqual(document.activeElement, input);
      assert.strictEqual(viewer.active_panel, null);
      assert.notOk(panel.mouse.left, "the rejected press releases the tracked button without a mouseup");
      assert.ok(canvas.dispatchEvent(new MouseEvent("mousemove", { bubbles: true, cancelable: true })),
        "no document drag handler consumes the next move");
      assert.notOk(pressRight(canvas), "the canvas does not own shortcuts");
      assert.deepEqual(panel.volume.getWorldCoords(), point, "the rejected press leaves the voxel alone");
      canvas.focus();
      press(canvas, 17);
      assert.strictEqual(panel.anchor, null, "refocusing cannot revive the rejected measurement");
      assert.ok(pressRight(canvas), "a fresh focus restores keyboard navigation");
    } finally {
      viewer.dispose();
    }
  });

  QUnit.test("an interrupted mouse drag cannot move linked voxels or restart a measurement", function(assert) {
    var viewer = mount();
    try {
      viewer.setDefaultPanelSize(80, 48);
      viewer.loadVolume(scan(false));
      viewer.loadVolume(scan(true));
      viewer.synced = true;
      var panel = viewer.volumes[0].display.getPanel("zspace");
      var canvas = panel.canvas;
      function mouse(type, x) {
        var box = canvas.getBoundingClientRect();
        return !canvas.dispatchEvent(new MouseEvent(type, {
          bubbles: true, cancelable: true, clientX: Math.ceil(box.left + x), clientY: Math.ceil(box.top + 24)
        }));
      }
      ["blur", "visibilitychange", "mouseup"].forEach(function(type) {
        mouse("mousedown", 24);
        press(canvas, 17);
        assert.ok(panel.anchor, "Ctrl starts measuring during the active drag");
        (type === "blur" ? window : document).dispatchEvent(new Event(type));
        assert.notOk(mouse("mousemove", 72), type + " ends the drag");
        assert.ok(pressRight(canvas), "the focused panel still handles keys");
        viewer.volumes.forEach(function(volume) {
          assert.deepEqual(volume.getWorldCoords(), { x: 14, y: 21, z: 32 }, "only the arrow moves the cursor");
        });
        press(canvas, 17);
        assert.strictEqual(panel.anchor, null, "Ctrl alone cannot measure after " + type);
      });
    } finally {
      viewer.dispose();
    }
  });

  QUnit.test("replacing a focused panel revokes shortcuts on the retired canvas", async function(assert) {
    var viewer = mount();
    try {
      await new Promise(function(resolve) {
        viewer.loadVolumes({ volumes: [temporalScan(10), temporalScan(100)], complete: resolve });
      });
      viewer.synced = true;
      var volume = viewer.volumes[0];
      var old = volume.display.getPanel("zspace");
      var peer = viewer.volumes[1].display.getPanel("zspace");
      old.canvas.focus();
      volume.display.setPanel("zspace", VolumeViewer.createPanel({
        volume: volume, axis: "zspace", canvas: document.createElement("canvas")
      }));
      assert.strictEqual(viewer.active_panel, null, "the host may retire a panel before removing its canvas");
      assert.notOk(press(old.canvas, 32), "Space on a retired canvas belongs to the host");
      assert.strictEqual(peer.volume.current_time, 0, "the linked image did not advance");
      peer.canvas.focus();
      assert.ok(press(peer.canvas, 32));
      assert.strictEqual(volume.current_time, 1, "a live panel still advances both images");
    } finally {
      viewer.dispose();
    }
  });

  QUnit.test("linked panels select the painted voxel through pan, resize and touch", async function(assert) {
    var v = mount(null, redChannel);
    try {
      v.setDefaultPanelSize(80, 48);
      await new Promise(function(resolve) {
        v.loadVolumes({ volumes: [scan(false), scan(true)], complete: resolve });
      });
      v.synced = true;
      var panels = v.volumes.map(function(volume) { return volume.display.getPanel("zspace"); });
      var cursors = [];
      panels.forEach(function(panel, i) {
        panel.addEventListener("cursorupdate", function(event) { cursors[i] = event.cursor; });
      });
      var canvas = panels[0].canvas;
      canvas.style.width = "40px";
      canvas.style.height = "24px";
      function point(x, y) {
        var box = canvas.getBoundingClientRect();
        return { clientX: box.left + x, clientY: box.top + y };
      }
      function mouse(type, x, y, shift) {
        // Firefox can round a fractional canvas top to the preceding
        // row in MouseEvent. Send the first integer inside this CSS pixel.
        var p = point(x, y);
        canvas.dispatchEvent(new MouseEvent(type, {
          clientX: Math.ceil(p.clientX), clientY: Math.ceil(p.clientY), bubbles: true, shiftKey: shift
        }));
      }
      function touch(type, points, other) {
        var event = new Event(type, { bubbles: true, cancelable: true });
        event.targetTouches = points;
        event.touches = other ? [other].concat(points) : points;
        canvas.dispatchEvent(event);
      }
      function pixels(x, y) {
        v.draw();
        return panels.map(function(panel) { return panel.context.getImageData(x, y, 1, 1).data[0]; });
      }
      async function check(x, y) {
        await new Promise(function(resolve) { setTimeout(resolve, 0); });
        assert.deepEqual(pixels(x, y), [111, 63], "painted samples at " + x + ", " + y);
        panels.forEach(function(panel, i) {
          assert.deepEqual(panel.volume.getWorldCoords(), { x: 12, y: 21, z: 32 }, "same physical point");
          assert.deepEqual(cursors[i], { x: x, y: y }, "cursor event on voxel center");
        });
      }
      assert.deepEqual(pixels(30, 26), [111, 113], "before synchronization");
      mouse("mousedown", 15, 13, false); // Last quarter of voxel 1, with no preceding mousemove.
      mouse("mouseup", 15, 13, false);
      await check(24, 24);
      mouse("mousedown", 9, 9, true);
      mouse("mousemove", 12, 11, true);
      mouse("mouseup", 12, 11, true);
      await check(30, 28);
      v.setPanelSize(160, 96, { scale_image: true });
      await check(48, 48);
      assert.strictEqual(panels[0].zoom, 16);
      touch("touchstart", [point(10, 10), point(20, 10)]);
      touch("touchmove", [point(10, 10), point(22, 10)]);
      assert.strictEqual(panels[0].zoom, 16.8, "first pinch movement counts");
      touch("touchmove", [point(10, 11), point(22, 11)]);
      touch("touchcancel", []);
      assert.deepEqual(panels.map(function(panel) { return panel.zoom; }), [16.8, 16.8]);
      await check(47, 48.5);
      v.resetDisplays();
      await check(48, 48);
      assert.strictEqual(panels[0].slice_image.width, 160);
      v.setPanelSize(0, 0, { scale_image: true });
      v.setPanelSize(160, 96, { scale_image: true });
      await check(48, 48);

      // Overlay row 107 samples world Y = 128 - 107, unlike a stored row.
      v.setDefaultPanelSize(256, 256);
      var overlay = await new Promise(function(resolve) {
        v.loadVolume({ type: "overlay", views: ["zspace", "xspace"], volumes: v.volumes.slice() }, resolve);
      });
      var panel = overlay.display.getPanel("zspace");
      canvas = panel.canvas;
      overlay.setWorldCoords(0, 0, 32);
      await new Promise(function(resolve) { panel.updateSlice(resolve); });
      v.draw();
      assert.strictEqual(panel.context.getImageData(140, 107, 1, 1).data[0], 87, "mean of 111 and 63");
      var other = point(40, 20);
      touch("touchstart", [point(140, 107)], other);
      touch("touchend", [], other);
      assert.strictEqual(panel.touches.length, 0, "a finger on another panel is not tracked");
      assert.deepEqual(overlay.getWorldCoords(), { x: 12, y: 21, z: 32 }, "overlay touch selects world point");
      assert.strictEqual(overlay.getIntensityValue(), 87, "overlay intensity matches the touched pixel");
      assert.deepEqual(panel.getCursorPosition(), { x: 140, y: 107 });
      await check(48, 48);

      // At 1.05x a 269-pixel raster starts at (-6, -6). Rounding world
      // X = 13.5 / 1.05 to 13 before sampling would pick 112 instead of 111.
      overlay.blend_ratios = [1, 0];
      overlay.setWorldCoords(0, 0, 32);
      panel.zoom = 1.05;
      await new Promise(function(resolve) { panel.updateSlice(resolve); });
      v.draw();
      assert.strictEqual(panel.context.getImageData(142, 106, 1, 1).data[0], 111);
      mouse("mousedown", 142, 106);
      mouse("mouseup", 142, 106);
      await new Promise(function(resolve) { setTimeout(resolve, 0); });
      var selected = { x: 13.5 / 1.05, y: 22.5 / 1.05, z: 32 };
      assert.deepEqual(overlay.getWorldCoords(), selected, "no intermediate rounding on a virtual plane");
      assert.deepEqual(overlay.getVoxelCoords(), { i: 141, j: 149, k: 160 });
      assert.deepEqual(panel.getCursorPosition(), { x: 142, y: 106 });
      assert.strictEqual(overlay.getIntensityValue(), 111);
      assert.strictEqual(v.volumes[0].getIntensityValue(), 111, "linked native sample");
      assert.strictEqual(overlay.display.getPanel("xspace").slice.position, selected.x);
      var measured;
      panel.context.fillText = function(label) { measured = label; };
      touch("touchstart", [point(142, 106)]);
      document.dispatchEvent(new Event("touchend", { bubbles: true }));
      touch("touchmove", [point(143, 106)], other);
      v.draw();
      assert.strictEqual(measured, "0.95", "one pixel at 1.05x preserves fractional overlay positions");
      touch("touchend", []);
      touch("touchstart", [point(142, 106)]);
      touch("touchend", []);
      assert.ok(pressRight(canvas));
      assert.deepEqual(overlay.getWorldCoords(), { x: 14, y: selected.y, z: 32 }, "arrow changes only X");
      assert.strictEqual(overlay.getIntensityValue(), 112);
      overlay.position.xspace = 141;
      assert.strictEqual(overlay.getIntensityValue(), 112, "returning to the same integer does not revive the old point");
      overlay.setWorldCoords("14", "21", "32.4");
      assert.deepEqual(overlay.getVoxelCoords(), { i: 142, j: 149, k: 160 }, "numeric input from host fields");
      await new Promise(function(resolve) { panel.updateSlice(resolve); });
      assert.strictEqual(panel.slice.position, 32.4);
      v.syncPosition(panels[0], v.volumes[0], "zspace");
      await new Promise(function(resolve) { setTimeout(resolve, 0); });
      assert.strictEqual(panel.slice.position, 32, "sync refreshes a plane even within the same virtual voxel");
    } finally {
      v.dispose();
    }
  });

  QUnit.test("distance uses the picked world points across zoom, pan and shear", async function(assert) {
    var viewer = mount();
    try {
      viewer.setDefaultPanelSize(80, 48);
      var description = scan(true);
      var header = JSON.parse(description.header_source);
      header.yspace.direction_cosines = [0.6, 0.8, 0];
      description.header_source = JSON.stringify(header);
      var volume = await new Promise(function(resolve) { viewer.loadVolume(description, resolve); });
      var panel = volume.display.getPanel("zspace");
      var canvas = panel.canvas, context = panel.context, label, anchor;
      context.fillText = function(text, x, y, maxWidth) {
        var width = Math.min(context.measureText(text).width, maxWidth || Infinity);
        var left = context.textAlign === "right" ? x - width : x;
        assert.ok(left >= 0 && left + width <= canvas.width, "label fits horizontally");
        assert.ok(y >= 0 && y <= canvas.height, "label fits vertically");
        label = text;
      };
      context.arc = function(x, y) { anchor = [x, y]; };
      function mouse(type, x, y, ctrl) {
        var box = canvas.getBoundingClientRect();
        canvas.dispatchEvent(new MouseEvent(type, {
          clientX: box.left + x, clientY: box.top + y, bubbles: true, ctrlKey: ctrl
        }));
        viewer.draw();
      }
      mouse("mousedown", 1, 35, true); // off centre, but still in the first displayed voxel
      assert.strictEqual(label, "0.00");
      assert.deepEqual(anchor, [8, 32], "start at the picked voxel centre");
      mouse("mousemove", 79, 13);
      // Four reflected columns and two rows give (8 + 2 * 0.6, 2 * 0.8, 0).
      assert.strictEqual(label, "9.34", "distance follows the sheared RAS transform");
      panel.zoom *= 2;
      panel.translateImage(1, -2);
      await new Promise(function(resolve) { panel.updateSlice(resolve); });
      viewer.draw();
      assert.strictEqual(label, "9.34", "moving the image does not change the measurement");
      assert.deepEqual(anchor, [-23, 38], "anchor follows the same sample");
      mouse("mouseup", 79, 13);
      assert.strictEqual(panel.anchor, null);
      function control(type) {
        var event = new Event(type, { bubbles: true });
        Object.defineProperty(event, "which", { value: 17 });
        canvas.dispatchEvent(event);
        viewer.draw();
      }
      mouse("mousedown", 35, 20);
      control("keydown");
      assert.strictEqual(label, "0.00", "pressing Ctrl during a drag starts at the current selection");
      mouse("mousemove", 68, 20);
      assert.strictEqual(label, "2.00");
      control("keyup");
      assert.strictEqual(panel.anchor, null);
      mouse("mouseup", 68, 20);
    } finally {
      viewer.dispose();
    }
  });

  QUnit.test("only a focused canvas owns shortcuts, including after remount", function(assert) {
    var a = mount();
    var b = mount();
    var host = a.dom_element;
    var input = host.appendChild(document.createElement("input"));
    a.loadVolume(fixture());
    b.loadVolume(fixture());
    var first = host.querySelector("canvas");
    var second = b.dom_element.querySelector("canvas");
    first.focus();
    assert.ok(pressRight(first));
    assert.strictEqual(a.volumes[0].position.xspace, 3);
    assert.strictEqual(b.volumes[0].position.xspace, 2);
    second.focus();
    assert.ok(pressRight(second));
    assert.strictEqual(b.volumes[0].position.xspace, 3);
    input.focus();
    assert.ok(!pressRight(input), "leave the host input alone");
    assert.ok(!pressRight(second), "an unfocused canvas has no keyboard ownership");
    a.dispose();
    a.dispose();
    assert.strictEqual(host.childNodes.length, 1, "removed only viewer containers");
    assert.strictEqual(host.firstChild, input);
    assert.strictEqual(a.dom_element, null);
    a.loadVolume(fixture());
    assert.strictEqual(a.volumes.length, 0);
    var replacement = mount(host);
    replacement.loadVolume(fixture());
    var third = host.querySelector("canvas");
    third.focus();
    assert.ok(pressRight(third));
    assert.strictEqual(replacement.volumes[0].position.xspace, 3);
    replacement.dispose();
    b.dispose();
  });

  QUnit.test("one scheduled frame, even on repeated render or a throwing mount", function(assert) {
    var request = window.requestAnimationFrame;
    var cancel = window.cancelAnimationFrame;
    var frames = [];
    var cancelled = [];
    var draws = 0;
    try {
      window.requestAnimationFrame = function(callback) { return frames.push(callback) - 1; };
      window.cancelAnimationFrame = function(id) { cancelled.push(id); };
      var viewer = mount();
      viewer.draw = function() { draws++; };
      viewer.render();
      viewer.render();
      assert.strictEqual(frames.length, 1);
      assert.strictEqual(draws, 1);
      viewer.dispose();
      viewer.dispose();
      viewer.render();
      frames[0]();
      assert.deepEqual(cancelled, [0], "zero is a valid handle");
      assert.strictEqual(frames.length, 1, "no rescheduling after disposal");
      assert.strictEqual(draws, 1, "late frame does no work");
      assert.throws(function() {
        VolumeViewer.start(document.createElement("div"), function(failed) {
          failed.render();
          throw new Error("setup interrupted");
        });
      }, /setup interrupted/);
      assert.deepEqual(cancelled, [0, 1]);

      var interrupted = mount();
      interrupted.draw = function() { draws++; };
      interrupted.addEventListener("rendering", function() { interrupted.dispose(); });
      interrupted.render();
      assert.deepEqual(cancelled, [0, 1, 2], "disposal in the rendering event cancels the queued frame");
      frames[2]();
      assert.strictEqual(draws, 1, "neither the initial draw nor a late frame runs after disposal");
      assert.strictEqual(frames.length, 3, "no new frame was scheduled");
    } finally {
      window.requestAnimationFrame = request;
      window.cancelAnimationFrame = cancel;
    }
  });

  QUnit.test("clear and disposal release panel timers and live drag handlers", function(assert) {
    var done = assert.async();
    var viewer = mount();
    var calls = 0;
    var document_handlers = [];
    var add = document.addEventListener;
    var remove = document.removeEventListener;
    function count() { calls++; }

    document.addEventListener = function(type, fn) {
      if (/^(mouse|touch)/.test(type)) document_handlers.push(fn);
      return add.apply(this, arguments);
    };
    document.removeEventListener = function(type, fn) {
      var index = document_handlers.indexOf(fn);
      if (index >= 0) document_handlers.splice(index, 1);
      return remove.apply(this, arguments);
    };
    try {
      viewer.addEventListener("sliceupdate", count);
      for (var cycle = 0; cycle < 3; cycle++) {
        viewer.loadVolume(fixture(), count);
        var volume = viewer.volumes[0];
        var panel = volume.display.getPanel("zspace");
        var canvas = panel.canvas;
        panel.updateSlice(count);
        canvas.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
        assert.ok(document_handlers.length >= 3, "tracking pointer and drag");
        if (cycle === 2) viewer.dispose();
        else viewer.clearVolumes();
        assert.strictEqual(document_handlers.length, 0, "document handlers released");
        assert.strictEqual(viewer.active_panel, null);
        assert.strictEqual(panel.directPropagationTargets().length, 0);
        assert.strictEqual(volume.directPropagationTargets().length, 0);
        panel.updateSlice(count);
        canvas.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
        assert.strictEqual(document_handlers.length, 0, "detached canvas cannot start a drag");
      }
    } finally {
      document.addEventListener = add;
      document.removeEventListener = remove;
    }

    setTimeout(function() {
      assert.strictEqual(calls, 0, "no delayed callbacks or propagated slices");
      done();
    }, 20);
  });

  QUnit.test("replacement aborts a pending batch and ignores a non-cooperative loader", function(assert) {
    var done = assert.async();
    var viewer = mount();
    var pending = [];
    var completed = [];
    loaders.deferred = function(options, callback) {
      pending.push({ signal: options.signal, finish: function() { loaders.minc(fixture(), callback); } });
    };
    var description = { type: "deferred", views: ["zspace"] };
    try {
      viewer.loadVolumes({ volumes: [description], complete: function() { completed.push("old"); } });
      viewer.loadVolumes({ volumes: [description], complete: function() { completed.push("new"); } });
      viewer.loadVolume(description);
      pending[2].finish();
      var last = viewer.volumes[1];
      pending[1].finish();
      var first = viewer.volumes[0];
      pending[0].finish();
      assert.strictEqual(viewer.volumes[0], first, "late reply did not replace the first volume");
      assert.strictEqual(viewer.volumes[1], last, "append reserved a distinct slot");
      assert.strictEqual(viewer.dom_element.childNodes.length, 2, "no duplicate containers");
      assert.strictEqual(viewer.dom_element.firstChild, viewer.containers[0]);
      assert.strictEqual(description.signal, undefined, "input description is reusable");
      assert.ok(pending[0].signal.aborted, "transport was signalled");
      assert.ok(!pending[1].signal.aborted);
      viewer.loadVolume(description);
    } finally {
      delete loaders.deferred;
    }

    setTimeout(function() {
      assert.deepEqual(completed, ["new"]);
      viewer.dispose();
      assert.ok(pending[3].signal.aborted);
      pending[3].finish();
      assert.strictEqual(viewer.volumes.length, 0);
      done();
    }, 20);
  });

  QUnit.test("color maps respect replacement, clear and disposal", function(assert) {
    var load = BrainBrowser.loader.loadColorMapFromURL;
    var pending = [];
    var calls = 0;
    var viewer = mount();
    viewer.loadVolume(fixture());
    function count() { calls++; }
    try {
      BrainBrowser.loader.loadColorMapFromURL = function(url, callback, options) {
        pending.push({ signal: options.signal, finish: callback });
      };
      viewer.loadVolumeColorMapFromURL(0, "old", "#000", count);
      viewer.loadVolumeColorMapFromURL(0, "new", "#fff", count);
      var current = {};
      pending[1].finish(current);
      pending[0].finish({});
      assert.ok(pending[0].signal.aborted);
      assert.strictEqual(viewer.volumes[0].color_map, current);
      viewer.loadVolumeColorMapFromURL(0, "stale", "#333", count);
      viewer.loadDefaultColorMapFromURL("default", "#444", count);
      viewer.clearVolumes();
      viewer.loadVolume(fixture());
      pending[2].finish({});
      assert.ok(pending[2].signal.aborted, "volume-specific map cancelled");
      assert.ok(!pending[3].signal.aborted, "default belongs to the viewer");
      viewer.dispose();
      assert.ok(pending[3].signal.aborted);
      pending[3].finish({});
      assert.strictEqual(calls, 1);
    } finally {
      BrainBrowser.loader.loadColorMapFromURL = load;
      viewer.dispose();
    }
  });

  QUnit.test("a late default colour map fills unmapped scans and display controls affect every plane", async function(assert) {
    var viewer = mount();
    try {
      var source = scan(false);
      source.views = ["zspace", "xspace"];
      await new Promise(function(resolve) { viewer.loadVolumes({ volumes: [source, scan(true)], complete: resolve }); });
      var first = viewer.volumes[0], second = viewer.volumes[1];
      var custom = second.color_map;
      viewer.setVolumeColorMap(0, null);
      var red = await new Promise(function(resolve) {
        var file = new File(["0 0 0\n1 0 0"], "red.map");
        viewer.loadDefaultColorMapFromFile({ files: [file] }, "#fff", resolve);
      });
      assert.strictEqual(first.color_map, red);
      assert.strictEqual(second.color_map, custom);
      first.display.setContrast(0.5);
      first.display.setBrightness(0.25);
      first.display.refreshPanels();
      await new Promise(function(resolve) { setTimeout(resolve, 0); });
      first.display.forEach(function(panel) {
        // Each top-left sample is above half the data range, selecting red.
        assert.deepEqual(Array.from(panel.slice_image.data.slice(0, 4)), [191, 64, 64, 255], panel.axis);
      });
      assert.strictEqual(first.getIntensityValue(), 112, "display adjustments preserve the measurement");
    } finally {
      viewer.dispose();
    }
  });

  QUnit.test("a malformed local colour table cannot replace a usable map", async function(assert) {
    assert.timeout(5000);
    ["-1", "3.5", "1073741823"].forEach(function(label) {
      assert.throws(function() {
        BrainBrowser.createColorMap("0 0 0\n" + label + " 1 0 0 1");
      }, /colour map label/i);
    });
    var viewer = mount(), reports = [], calls = [];
    function input(data) { return { files: [new File([data], "private.map")] }; }
    function rejectMap(load) {
      return new Promise(function(resolve) {
        var off = BrainBrowser.events.addEventListener("error", function(event) {
          reports.push(event.message);
          off();
          resolve();
        });
        load(function() {
          calls.push("invalid");
          off();
          resolve();
        });
      });
    }
    try {
      var valid = "# Red map\n0 0 0\n1 0 0 1 # brightest";
      var map = await new Promise(function(resolve) {
        viewer.loadDefaultColorMapFromFile(input(valid), "#123", resolve);
      });
      assert.deepEqual(map.colors, [0, 0, 0, 1, 1, 0, 0, 1]);
      await rejectMap(function(done) { viewer.loadDefaultColorMapFromFile(input(""), "#444", done); });
      viewer.loadVolume(fixture());
      var volume = viewer.volumes[0];
      assert.strictEqual(volume.color_map, map, "failed default leaves previous map in place");
      await rejectMap(function(done) {
        viewer.loadVolumeColorMapFromFile(0, input("0 0 0\nprivate invalid row"), "#555", done);
      });
      assert.strictEqual(volume.color_map, map, "failed custom map leaves previous map in place");
      assert.deepEqual(calls, [], "no success callback on failed decode");
      assert.deepEqual(reports, ["Unable to process file data.", "Unable to process file data."]);
      var replacement = await new Promise(function(resolve) {
        viewer.loadVolumeColorMapFromFile(0, input("3 0 1 0 1 Green"), "#abc", function(target, chosen) {
          assert.strictEqual(target, volume);
          resolve(chosen);
        });
      });
      assert.strictEqual(volume.color_map, replacement);
      assert.strictEqual(replacement.cursor_color, "#abc");
      assert.deepEqual(replacement.colors.slice(12), [0, 1, 0, 1], "sparse map loads after retry");
    } finally {
      viewer.dispose();
    }
  });

  QUnit.test("disposal inside a volume UI hook stops setup", function(assert) {
    var viewer = mount();
    var host = viewer.dom_element;
    viewer.addEventListener("volumeuiloaded", function() { viewer.dispose(); });
    viewer.loadVolume(fixture());
    assert.strictEqual(host.childNodes.length, 0);
    assert.strictEqual(viewer.volumes.length, 0);
    assert.ok(viewer.disposed);
  });

  QUnit.test("abort handlers and failed reads cannot overwrite a newer color map", function(assert) {
    var viewer = mount();
    viewer.loadVolume(fixture());
    var load = BrainBrowser.loader.loadColorMapFromURL;
    var replies = {}, fail;
    function select(name) { viewer.loadVolumeColorMapFromURL(0, name, "#fff"); }
    try {
      BrainBrowser.loader.loadColorMapFromURL = function(name, reply, options) {
        replies[name] = reply;
        if (name === "delayed") fail = options.onError;
        if (name === "old") options.signal.addEventListener("abort", function() { select("new"); });
        if (name === "bad") throw new Error("map interrupted");
      };
      select("old");
      select("interrupted");
      assert.strictEqual(replies.interrupted, undefined, "superseded read never started");
      var chosen = {};
      replies.new(chosen);
      assert.strictEqual(viewer.volumes[0].color_map, chosen);
      assert.throws(function() { select("bad"); }, /map interrupted/);
      replies.bad({});
      assert.strictEqual(viewer.volumes[0].color_map, chosen, "failed read cannot commit later");
      select("delayed");
      fail(new Error("map unavailable"));
      replies.delayed({});
      assert.strictEqual(viewer.volumes[0].color_map, chosen, "ignore replies after asynchronous failure");
    } finally {
      BrainBrowser.loader.loadColorMapFromURL = load;
      viewer.dispose();
    }
  });

  QUnit.test("a failed synchronous decode does not consume a volume slot", function(assert) {
    var viewer = mount();
    var short = fixture();
    short.raw_data_source = new ArrayBuffer(63);
    assert.throws(function() { viewer.loadVolume(short); }, RangeError);
    viewer.loadVolume(fixture());
    assert.strictEqual(viewer.volumes.length, 1);
    assert.strictEqual(viewer.containers[0].parentNode, viewer.dom_element);
    viewer.dispose();
  });

  QUnit.test("MINC JSON requires distinct axes and complete dimension values", function(assert) {
    function invalid(edit) {
      var input = fixture();
      var header = JSON.parse(input.header_source);
      edit(header);
      input.header_source = JSON.stringify(header);
      assert.throws(function() { loaders.minc(input); }, RangeError);
    }
    invalid(function(h) { h.order[1] = "xspace"; });
    invalid(function(h) { h.order.unshift("time"); });
    invalid(function(h) { h.order.unshift("other"); });
    invalid(function(h) { delete h.yspace; });
    ["4px", "", 1.5, 0, -1, true].forEach(function(size) {
      invalid(function(h) { h.yspace.space_length = size; });
    });
    invalid(function(h) { h.time = { space_length: "2?" }; });
    invalid(function(h) { h.time = { space_length: 1, step: "2s" }; });
    invalid(function(h) { h.xspace.step = "2mm"; });
    invalid(function(h) { h.zspace.direction_cosines = [0, 0, "1?"]; });
    invalid(function(h) { h.zspace.direction_cosines = [0, 1]; });
  });

  QUnit.test("a short MINC data file releases the slot before the second frame is retried", async function(assert) {
    var viewer = mount();
    var header = JSON.parse(fixture().header_source);
    header.order.unshift("time");
    header.time = { space_length: "2", start: 0 }; // Older functional examples omit the time step.
    header.xspace.step = "-2.5e-1";
    var data = new Uint8Array(128);
    data[127] = 91;
    var failures = [];
    function file(value) { return { files: [new File([value], "private")] }; }
    var pair = { type: "minc", views: ["zspace"], header_file: file(JSON.stringify(header)),
      raw_data_file: file(data.subarray(0, 127)) };
    try {
      var volume = await new Promise(function(resolve, reject) {
        pair.onError = function(error) {
          failures.push(error.message);
          assert.strictEqual(viewer.dom_element.childElementCount, 0);
          pair.raw_data_file = file(data);
          pair.onError = reject;
          viewer.loadVolume(pair, resolve);
        };
        viewer.loadVolume(pair, reject);
      });
      assert.deepEqual(failures, ["Unable to process file data."]);
      assert.strictEqual(viewer.volumes[0], volume);
      assert.strictEqual(volume.header.xspace.step, -0.25);
      assert.strictEqual(volume.getIntensityValue(3, 3, 3, 1), 91);
    } finally {
      viewer.dispose();
    }
  });

  QUnit.test("decode failure frees the slot before retry and closes both reply paths", function(assert) {
    var viewer = mount();
    var fail, reply, errors = [];
    loaders.delayed = function(options, done) { fail = options.onError; reply = done; };
    try {
      var description = { type: "delayed", onError: function(error) {
        errors.push(error.message);
        viewer.loadVolume(fixture());
      } };
      viewer.loadVolume(description);
      fail(new Error("read failed"));
      var replacement = viewer.volumes[0];
      assert.ok(replacement, "retry got slot zero");
      fail(new Error("duplicate"));
      loaders.minc(fixture(), reply);
      assert.strictEqual(viewer.volumes[0], replacement);
      viewer.loadVolume(description);
      viewer.clearVolumes();
      fail(new Error("superseded"));
      assert.deepEqual(errors, ["read failed"]);
      assert.strictEqual(viewer.volumes.length, 0);
    } finally {
      delete loaders.delayed;
      viewer.dispose();
    }
  });

  QUnit.test("aborting a local PNG releases its object URL and permits a clean retry", async function(assert) {
    var canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    var context = canvas.getContext("2d");
    context.fillStyle = "#474747";
    context.fillRect(0, 0, 1, 1);
    var blob = await new Promise(function(resolve) { canvas.toBlob(resolve); });
    var file = { files: [new File([blob], "slice.png", { type: "image/png" })] };
    var viewer = mount(), controller = new AbortController(), stale = 0, revoked = [];
    var revoke = URL.revokeObjectURL, Image = window.Image, pending;
    URL.revokeObjectURL = function(url) { revoked.push(url); revoke.call(URL, url); };
    var off = BrainBrowser.events.addEventListener("error", function() { stale++; });
    try {
      function unexpected() { stale++; }
      // Pause the first decode before any transport. Retry with a real image.
      window.Image = function() {
        pending = this;
        this.removeAttribute = function(key) { delete this[key]; };
      };
      viewer.loadVolume({ type: "png", file: file, signal: controller.signal, onError: unexpected }, unexpected);
      window.Image = Image;
      var url = pending.src, lateError = pending.onerror, lateLoad = pending.onload;
      controller.abort();
      lateLoad();
      lateError();
      assert.deepEqual(revoked, [url], "cancelled decode releases immediately");
      assert.deepEqual([pending.src, pending.onload, pending.onerror], [undefined, null, null]);
      var volume = await new Promise(function(resolve, reject) {
        viewer.loadVolume({ type: "png", file: file, onError: reject }, resolve);
      });
      assert.strictEqual(viewer.volumes[0], volume);
      assert.strictEqual(volume.getIntensityValue(), 71);
      assert.strictEqual(stale, 0);
      assert.strictEqual(new Set(revoked).size, 2, "the retry releases its own URL");
    } finally {
      off();
      window.Image = Image;
      URL.revokeObjectURL = revoke;
      viewer.dispose();
    }
  });

  QUnit.test("PNG never substitutes layout dimensions for undecoded pixels", async function(assert) {
    var viewer = mount(), image = new Image(12, 15);
    assert.throws(function() { loaders.png({ source: image }); }, /not ready/);
    var canvas = document.createElement("canvas");
    canvas.width = 2;
    canvas.height = 1;
    var context = canvas.getContext("2d");
    context.fillStyle = "#404040";
    context.fillRect(0, 0, 2, 1);
    var url = URL.createObjectURL(await new Promise(function(resolve) { canvas.toBlob(resolve); }));
    var errors = [];
    try {
      image.src = url;
      viewer.loadVolume({ type: "png", source: image, onError: function(error) { errors.push(error.message); } });
      assert.deepEqual(errors, ["Unable to decode PNG image."]);
      assert.strictEqual(viewer.volumes.length, 0, "no transparent placeholder");
      await image.decode();
      var volume = await new Promise(function(resolve, reject) {
        viewer.loadVolume({ type: "png", source: image, onError: reject }, resolve);
      });
      assert.strictEqual(viewer.volumes[0], volume);
      assert.deepEqual(Array.from(volume.data), [64, 64]);
    } finally {
      URL.revokeObjectURL(url);
      viewer.dispose();
    }
  });

  QUnit.test("cancelling while reading PNG metadata suppresses both success and failure", function(assert) {
    var source = document.createElement("canvas");
    source.width = source.height = 1;
    var calls = 0;
    function unexpected() { calls++; }
    var off = BrainBrowser.events.addEventListener("error", unexpected);
    try {
      [false, true].forEach(function(fail) {
        var controller = new AbortController();
        loaders.png({
          source: source,
          signal: controller.signal,
          get step() {
            controller.abort();
            if (fail) throw new Error("metadata unavailable");
            return { x: 2 };
          },
          onError: unexpected
        }, unexpected);
        assert.ok(controller.signal.aborted);
      });
      assert.strictEqual(calls, 0);
    } finally {
      off();
    }
  });

  QUnit.test("a replacement from a PNG error listener suppresses the failed reader's callback", async function(assert) {
    var viewer = mount(), controller = new AbortController(), stale = 0;
    var off;
    function unexpected() { stale++; }
    try {
      var replacement = await new Promise(function(resolve, reject) {
        off = BrainBrowser.events.addEventListener("error", function(event) {
          off();
          assert.strictEqual(event.message, "Unable to decode PNG image.");
          controller.abort();
          var retry = scan(false);
          retry.onError = reject;
          viewer.loadVolume(retry, resolve);
        });
        loaders.png({ file: { files: [new File(["incomplete"], "private.png")] },
          signal: controller.signal, onError: unexpected }, unexpected);
      });
      assert.strictEqual(stale, 0);
      assert.strictEqual(viewer.volumes[0], replacement);
      assert.strictEqual(replacement.getIntensityValue(2, 1, 1), 111);
    } finally {
      off();
      viewer.dispose();
    }
  });

  QUnit.test("malformed files release slot zero for the next real image", async function(assert) {
    assert.timeout(5000);
    var viewer = mount();
    var errors = [], reports = [];
    var off = BrainBrowser.events.addEventListener("error", function(event) { reports.push(event.message); });
    function invalid(description) {
      return new Promise(function(resolve, reject) {
        description.onError = function(error) { errors.push(error.message); resolve(); };
        viewer.loadVolume(description, reject);
      });
    }
    try {
      var input = { files: [new File([new Uint8Array(348)], "private.nii")] };
      await invalid({ type: "nifti1", nii_file: input });
      await invalid({ type: "png", file: input });
      assert.deepEqual(errors, ["Unable to process file data.", "Unable to decode PNG image."]);
      assert.deepEqual(reports, errors, "one redacted event per failure");
      var volume = await new Promise(function(resolve) {
        viewer.loadVolume({ type: "png", source: document.createElement("canvas") }, resolve);
      });
      assert.strictEqual(viewer.volumes[0], volume);
      assert.strictEqual(viewer.volumes.length, 1);
      assert.strictEqual(viewer.dom_element.querySelectorAll("canvas").length, 1, "PNG defaults to one view");
    } finally {
      off();
      viewer.dispose();
    }
  });

  QUnit.test("invalid panel lists fail before reserving a slot", function(assert) {
    var viewer = mount();
    [[], ["xspace", "xspace"], ["missing"]].forEach(function(views) {
      assert.throws(function() { viewer.loadVolume({ type: "minc", views: views }); }, RangeError);
    });
    viewer.loadVolume(fixture());
    assert.strictEqual(viewer.volumes.length, 1);
    viewer.dispose();
  });

  QUnit.test("cancellation or replacement inside mapColors cannot publish an old panel", function(assert) {
    [false, true].forEach(function(replace) {
      var first = true, events = [];
      var controller = new AbortController();
      var viewer = mount(null, function() {
        if (!first) return;
        first = false;
        if (replace) viewer.loadVolumes({ volumes: [fixture()] });
        else controller.abort();
      });
      var host = viewer.dom_element;
      viewer.addEventListener("volumeuiloaded", function(e) { events.push(e.volume); });
      var description = fixture();
      description.signal = controller.signal;
      viewer.loadVolume(description);
      assert.strictEqual(events.length, replace ? 1 : 0, "only a current panel emits a UI event");
      assert.strictEqual(host.childNodes.length, events.length);
      if (replace) assert.strictEqual(events[0], viewer.volumes[0]);
      viewer.dispose();
      assert.strictEqual(host.childNodes.length, 0, "no orphan element");
    });
  });

  QUnit.test("a replacement started by an abort handler supersedes the interrupted batch", function(assert) {
    var viewer = mount();
    loaders.interrupted = function(options) {
      options.signal.addEventListener("abort", function() {
        viewer.loadVolumes({ volumes: [fixture()] });
      });
    };
    try {
      viewer.loadVolume({ type: "interrupted" });
      viewer.loadVolumes({ volumes: [fixture(), fixture()] });
      assert.strictEqual(viewer.volumes.length, 1, "only the newest batch was installed");
      assert.strictEqual(viewer.dom_element.childNodes.length, 1);
    } finally {
      delete loaders.interrupted;
      viewer.dispose();
    }
  });

  QUnit.test("late and duplicate loader replies cannot overwrite a reserved slot", function(assert) {
    var viewer = mount();
    var late;
    loaders.failing = function(options, reply) {
      late = reply;
      throw new Error("decode failed");
    };
    try {
      assert.throws(function() { viewer.loadVolume({ type: "failing" }); }, /decode failed/);
      viewer.loadVolume(fixture());
      var valid = viewer.volumes[0];
      loaders.minc(fixture(), late);
      assert.strictEqual(viewer.volumes[0], valid, "a retry owns its slot");
      viewer.clearVolumes();
      var reply;
      loaders.failing = function(options, done) { reply = done; };
      viewer.loadVolume({ type: "failing", views: ["zspace"] });
      loaders.minc(fixture(), reply);
      var first = viewer.volumes[0];
      loaders.minc(fixture(), reply);
      assert.strictEqual(viewer.volumes[0], first, "only the first reply was accepted");
      assert.strictEqual(viewer.dom_element.childNodes.length, 1, "no orphan containers");
    } finally {
      delete loaders.failing;
      viewer.dispose();
    }
  });

  QUnit.test("batch and caller cancellation both reach readers without AbortSignal.any", function(assert) {
    var viewer = mount();
    var caller = new AbortController();
    var any = AbortSignal.any;
    var signal;
    loaders.waiting = function(options) { signal = options.signal; };
    try {
      AbortSignal.any = undefined;
      var description = { type: "waiting", signal: caller.signal };
      viewer.loadVolume(description);
      viewer.clearVolumes();
      assert.ok(signal.aborted, "batch replacement stopped the reader");
      assert.notOk(caller.signal.aborted, "host still owns its signal");
      viewer.loadVolume(description);
      assert.notOk(signal.aborted);
      caller.abort();
      assert.ok(signal.aborted, "caller stopped the reader");
    } finally {
      AbortSignal.any = any;
      delete loaders.waiting;
      viewer.dispose();
    }
  });

  QUnit.test("abort during initial panel setup releases the slot before a retry", function(assert) {
    var viewer = mount();
    var controller = new AbortController();
    var description = fixture();
    description.signal = controller.signal;
    var stop = viewer.addEventListener("volumeuiloaded", function() {
      controller.abort();
    });
    viewer.loadVolume(description);
    stop();
    assert.strictEqual(viewer.volumes.length, 0);
    assert.strictEqual(viewer.dom_element.childNodes.length, 0);
    viewer.loadVolume(fixture());
    assert.strictEqual(viewer.volumes.length, 1);
    assert.strictEqual(viewer.dom_element.childNodes.length, 1);
    viewer.dispose();
  });

  QUnit.test("display failures during asynchronous load release the slot before retry", async function(assert) {
    assert.timeout(5000);
    var failures = [], reports = [], loaded = [], draws = 0;
    var viewer = mount(null, function() {
      if (++draws === 1 || draws === 3) throw new Error("private renderer details");
    });
    var off = BrainBrowser.events.addEventListener("error", function(event) { reports.push(event.message); });
    var source = fixture();
    var file = {
      type: "minc", views: ["zspace"],
      header_file: { files: [new File([source.header_source], "private.json")] },
      raw_data_file: { files: [new File([source.raw_data_source], "private.raw")] }
    };
    try {
      // Fail first while installing a file, then when the coalesced initial
      // slice update runs on the second attempt. Only the third may finish.
      viewer.addEventListener("volumeuiloaded", function(event) { event.volume.display.refreshPanels(); });
      viewer.addEventListener("volumeloaded", function(event) { loaded.push(event.volume); });
      var current = await new Promise(function(resolve) {
        function retry(error) {
          failures.push(error.message);
          assert.strictEqual(viewer.volumes.length, 0);
          assert.strictEqual(viewer.dom_element.childNodes.length, 0);
          viewer.loadVolume(Object.assign(fixture(), { onError: retry }), resolve);
        }
        file.onError = retry;
        viewer.loadVolume(file, resolve);
      });
      assert.deepEqual(failures, ["Unable to initialize volume display.", "Unable to initialize volume display."]);
      assert.deepEqual(reports, failures, "each failure reports one safe event");
      assert.strictEqual(loaded.length, 1);
      assert.strictEqual(loaded[0], current);
      assert.strictEqual(viewer.volumes[0], current);
      assert.strictEqual(viewer.dom_element.childNodes.length, 1);
    } finally {
      off();
      viewer.dispose();
    }
  });

  QUnit.test("a listener that clears the display stops painting immediately", function(assert) {
    var viewer = mount();
    try {
      ["cursorupdate", "zoom", "draw"].forEach(function(event) {
        viewer.loadVolume(fixture());
        var panel = viewer.volumes[0].display.getPanel("zspace");
        var cleared = false, retired = [];
        panel.addEventListener(event, function() {
          viewer.clearVolumes();
          cleared = true;
        });
        ["putImageData", "stroke"].forEach(function(method) {
          panel.context[method] = function() { if (cleared) retired.push(method); };
        });
        viewer.draw();
        assert.ok(cleared, event + " removed the panel");
        assert.deepEqual(retired, [], "no painting after " + event + " removed the panel");
      });
    } finally {
      viewer.dispose();
    }
  });

  QUnit.test("a newer slice requested while mapping colours supersedes the old plane", async function(assert) {
    var replace;
    var viewer = mount(null, function() {
      if (replace) replace();
    });
    try {
      var volume = await new Promise(function(resolve) { viewer.loadVolume(scan(false), resolve); });
      var panel = volume.display.getPanel("zspace");
      var events = [];
      panel.addEventListener("sliceupdate", function(event) { events.push(event.slice.data[0]); });
      for (var fail of [false, true]) {
        var results = [];
        events.length = 0;
        await new Promise(function(resolve, reject) {
          replace = function() {
            replace = null;
            volume.position.zspace = 0;
            panel.updateSlice(resolve, reject);
            if (fail) throw new Error("superseded");
          };
          volume.position.zspace = 1;
          panel.updateSlice(function(slice) { results.push(slice.data[0]); }, function() { results.push("failed"); });
        });
        assert.deepEqual(events, [20], "only the final z=0 plane is published");
        assert.deepEqual(results, [20], "the original caller receives the final slice");
      }
    } finally {
      viewer.dispose();
    }
  });

  QUnit.test("a failed slice update hides stale pixels and can be retried", async function(assert) {
    var viewer = mount(null, redChannel);
    try {
      var volume = await new Promise(function(resolve) { viewer.loadVolume(scan(false), resolve); });
      var panel = volume.display.getPanel("zspace");
      var previous = panel.slice, image = panel.slice_image;
      var good = volume.color_map;
      var failure = new Error("render interrupted");
      function pixel() {
        panel.updated = true;
        panel.draw();
        return Array.from(panel.context.getImageData(2, 12, 1, 1).data);
      }
      assert.deepEqual(pixel(), [120, 0, 0, 255], "visible sample on the initial z=2 plane");
      viewer.setVolumeColorMap(0, { mapColors: function() { throw failure; } });
      volume.position.zspace = 1;
      var errors = [];
      await new Promise(function(resolve, reject) {
        panel.updateSlice(reject, function(error) { errors.push(error); });
        panel.updateSlice(reject, function(error) { errors.push(error); resolve(); });
      });
      assert.strictEqual(errors.length, 2);
      assert.ok(errors.every(function(error) { return error === failure; }));
      assert.strictEqual(panel.slice, previous);
      assert.strictEqual(panel.slice_image, image);
      assert.deepEqual(pixel(), [0, 0, 0, 0], "the z=2 sample cannot appear under a z=1 readout");
      var point = volume.getWorldCoords();
      panel.updateVolumePosition(2, 12);
      assert.deepEqual(volume.getWorldCoords(), point, "no selection through a failed panel");
      panel.canvas.focus();
      assert.notOk(pressRight(panel.canvas), "a failed panel leaves arrow keys to the host");
      assert.deepEqual(volume.getWorldCoords(), point, "no keyboard selection through a failed panel");
      panel.startMeasurement();
      assert.strictEqual(panel.anchor, null, "no measurement starts on the blank panel");
      var message = await new Promise(function(resolve) {
        viewer.addEventListener("error", function(event) { resolve(event.message); });
        panel.updateSlice();
      });
      assert.strictEqual(message, "Unable to update volume slice.", "implicit redraw reports a safe error");
      viewer.setVolumeColorMap(0, good);
      var linked = await new Promise(function(resolve) { viewer.loadVolume(scan(false), resolve); });
      linked.position.zspace = 1;
      viewer.syncPosition(linked.display.getPanel("zspace"), linked, "zspace");
      await new Promise(function(resolve) { setTimeout(resolve, 0); });
      assert.notOk(panel.slice_unavailable, "linking the same plane retries a failed redraw");
      assert.strictEqual(panel.slice.data[0], 70, "z=1, y=2, x=0");
      assert.notStrictEqual(panel.slice_image, image);
      assert.deepEqual(pixel(), [70, 0, 0, 255], "only the recovered z=1 plane is visible");
      panel.updateVolumePosition(2, 12);
      assert.strictEqual(volume.getIntensityValue(), 70, "picks work after recovery");
    } finally {
      viewer.dispose();
    }
  });

  QUnit.test("a throwing renderer cannot report failure for a replacement batch", async function(assert) {
    var draws = 0, stale = [], resolve;
    var replacement = new Promise(function(done) { resolve = done; });
    var viewer = mount(null, function() {
      if (++draws !== 2) return;
      viewer.loadVolumes({ volumes: [fixture()], complete: resolve });
      throw new Error("superseded");
    });
    var off = BrainBrowser.events.addEventListener("error", function(event) { stale.push(event.message); });
    try {
      var description = fixture();
      description.onError = function() { stale.push("failed"); };
      viewer.loadVolume(description, function() { stale.push("loaded"); });
      var first = viewer.volumes[0];
      await replacement;
      assert.deepEqual(stale, []);
      assert.notStrictEqual(viewer.volumes[0], first);
      assert.strictEqual(viewer.dom_element.childNodes.length, 1);
    } finally {
      off();
      viewer.dispose();
    }
  });

  QUnit.test("a delayed template failure releases its panel and reservation", function(assert) {
    var viewer = mount();
    var reply, panel;
    var template = document.getElementById("qunit-fixture").appendChild(document.createElement("template"));
    template.id = "failing-template";
    template.innerHTML = '<div class="panels"></div>';
    loaders.delayed = function(options, done) { reply = done; };
    try {
      viewer.loadVolume({
        type: "delayed", views: ["zspace"],
        template: {
          element_id: template.id, viewer_insert_class: "panels",
          complete: function(volume) {
            panel = volume.display.getPanel("zspace");
            throw new Error("template interrupted");
          }
        }
      });
      assert.throws(function() { loaders.minc(fixture(), reply); }, /template interrupted/);
      assert.strictEqual(panel.directPropagationTargets().length, 0);
      assert.strictEqual(viewer.volumes.length, 0);
      viewer.loadVolume(fixture());
      assert.strictEqual(viewer.volumes.length, 1);
      assert.strictEqual(viewer.containers[0], viewer.dom_element.firstChild, "retry uses the first slot");
    } finally {
      delete loaders.delayed;
      viewer.dispose();
    }
  });
})();
