// SPDX-License-Identifier: AGPL-3.0-or-later
(function() {
  "use strict";

  const { mount, pressRight, scan, redChannel, loadVolume, nextTask } = volumeFixtures;

  QUnit.test("wheel zoom preserves a reflected sample and releases the canvas on disposal", async function(assert) {
    var viewer = mount();
    try {
      var volume = await loadVolume(viewer, scan(true));
      var panel = volume.display.getPanel("zspace");
      var zoom = panel.zoom;
      volume.setWorldCoords(16, 21, 33);
      function wheel(delta) {
        return !panel.canvas.dispatchEvent(new WheelEvent("wheel", { deltaY: delta, cancelable: true }));
      }
      assert.notOk(wheel(0), "no vertical movement leaves scrolling to the host");
      assert.ok(wheel(-100));
      await nextTask();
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
      var volume = await loadVolume(v, scan(false));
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
        await nextTask();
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
      await nextTask();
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
      await nextTask();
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
      var volume = await loadVolume(viewer, description);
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
})();
