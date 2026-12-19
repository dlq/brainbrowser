// SPDX-License-Identifier: AGPL-3.0-or-later
(function() {
  "use strict";

  const { loaders, fixture, mount, scan } = volumeFixtures;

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

  QUnit.test("a missing MINC dimension order prevents reuse of a cached slice", function(assert) {
    loaders.minc(fixture(), function(volume) {
      var slice = volume.slice("zspace", 1);
      assert.strictEqual(slice.data.length, 16);
      delete volume.header.order;
      assert.strictEqual(volume.slice("zspace", 1), null);
    });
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
})();
