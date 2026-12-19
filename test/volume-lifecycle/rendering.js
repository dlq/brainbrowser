// SPDX-License-Identifier: AGPL-3.0-or-later
(function() {
  "use strict";

  const { VolumeViewer, fixture, mount, pressRight, scan, redChannel, loadVolume, nextTask } = volumeFixtures;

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
      var volume = await loadVolume(viewer, scan(false));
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
      var volume = await loadVolume(viewer, scan(false));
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
      var linked = await loadVolume(viewer, scan(false));
      linked.position.zspace = 1;
      viewer.syncPosition(linked.display.getPanel("zspace"), linked, "zspace");
      await nextTask();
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
})();
