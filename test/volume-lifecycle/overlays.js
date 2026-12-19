// SPDX-License-Identifier: AGPL-3.0-or-later
(function() {
  "use strict";

  function createOverlay(viewer) {
    return new Promise(function(resolve) { viewer.createOverlay({}, resolve); });
  }

  const { mount, scan, redChannel, temporalScan, loadVolume, nextTask } = volumeFixtures;

  QUnit.test("an overlay waits for initial slices and excludes cancelled scans", async function(assert) {
    var viewer = mount(null, redChannel);
    try {
      var cancel = new AbortController();
      var second = temporalScan(100);
      second.signal = cancel.signal;
      viewer.loadVolume(temporalScan(10));
      viewer.loadVolume(second);
      var blend = createOverlay(viewer);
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
      var native = await loadVolume(viewer, temporalScan(20));
      var overlay = await createOverlay(viewer);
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
      await nextTask();
      verify(1);
      native.current_time = 0;
      viewer.syncPosition(native.display.getPanel("zspace"), native, "zspace");
      await nextTask();
      verify(0);
      overlay.current_time = 1;
      viewer.syncPosition(native.display.getPanel("zspace"), native, "zspace");
      await nextTask();
      verify(1);
      viewer.syncPosition(panel, overlay, "zspace");
      await nextTask();
      var source = native.display.getPanel("zspace");
      assert.strictEqual(source.slice.data[0], 20, "the linked native plane also checks its actual frame");
      native.current_time = 1;
      viewer.syncPosition(panel, overlay, "zspace");
      await nextTask();
      assert.strictEqual(source.slice.data[0], 30);
      var image = panel.slice_image;
      viewer.syncPosition(source, native, "zspace");
      await nextTask();
      assert.strictEqual(panel.slice_image, image, "a matching plane and frame only move the cursor");
    } finally {
      viewer.dispose();
    }
  });

  QUnit.test("a single redraw refreshes only the requested scan and its own overlays", async function(assert) {
    var viewer = mount(null, redChannel);
    try {
      var first = await loadVolume(viewer, temporalScan(20));
      var second = await loadVolume(viewer, temporalScan(80));
      var linked = await loadVolume(viewer, { type: "overlay", views: ["zspace"], volumes: [first] });
      var other = await loadVolume(viewer, { type: "overlay", views: ["zspace"], volumes: [second] });
      var updates = [];
      viewer.addEventListener("sliceupdate", function(event) {
        updates.push(viewer.volumes.indexOf(event.volume));
      });
      viewer.redrawVolume(99);
      await nextTask();
      assert.deepEqual(updates, [], "an unknown ID cannot trigger a full redraw");

      first.current_time = 1;
      viewer.redrawVolume(0);
      await nextTask();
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
      await nextTask();
      assert.strictEqual(viewer.dom_element.childElementCount, 0, "no display after the only layer was discarded");
      viewer.clearVolumes();

      cancel = new AbortController();
      var loaded = loadVolume(viewer, temporalScan(30));
      viewer.createOverlay({ signal: cancel.signal }, stale);
      cancel.abort();
      await loaded;
      await nextTask();
      assert.strictEqual(viewer.dom_element.childElementCount, 1, "cancelling a blend leaves its source intact");

      viewer.loadVolume(temporalScan(40));
      viewer.createOverlay({}, stale);
      viewer.clearVolumes();
      await nextTask();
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
      var overlay = await createOverlay(viewer);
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
      var another = await createOverlay(viewer);
      assert.deepEqual(another.blend_ratios, [1], "derived overlays are never counted as additional scans");
    } finally {
      viewer.dispose();
    }
  });
})();
