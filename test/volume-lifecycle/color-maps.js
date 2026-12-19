// SPDX-License-Identifier: AGPL-3.0-or-later
(function() {
  "use strict";

  const { fixture, mount, scan, nextTask } = volumeFixtures;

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
      await nextTask();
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
})();
