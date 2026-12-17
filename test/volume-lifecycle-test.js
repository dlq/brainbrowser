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

  function mount(element) {
    element = element || document.getElementById("qunit-fixture").appendChild(document.createElement("div"));
    return VolumeViewer.start(element, function(viewer) {
      viewer.setDefaultPanelSize(32, 32);
      var load = BrainBrowser.loader.loadColorMapFromURL;
      try {
        BrainBrowser.loader.loadColorMapFromURL = function(url, done) {
          done({ mapColors: function() {} });
        };
        viewer.loadDefaultColorMapFromURL("test", "#fff");
      } finally {
        BrainBrowser.loader.loadColorMapFromURL = load;
      }
    });
  }

  function pressRight(target) {
    var key = document.createEvent("Event");
    key.initEvent("keydown", true, true);
    Object.defineProperty(key, "which", { value: 39 });
    target.dispatchEvent(key);
    return key.defaultPrevented;
  }

  QUnit.module("Volume viewer lifecycle");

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

  QUnit.test("disposal inside a volume UI hook stops setup", function(assert) {
    var viewer = mount();
    var host = viewer.dom_element;
    viewer.addEventListener("volumeuiloaded", function() { viewer.dispose(); });
    viewer.loadVolume(fixture());
    assert.strictEqual(host.childNodes.length, 0);
    assert.strictEqual(viewer.volumes.length, 0);
    assert.ok(viewer.disposed);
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
})();
