// SPDX-License-Identifier: AGPL-3.0-or-later
(function() {
  "use strict";
  var loader = BrainBrowser.loader;

  QUnit.test("gzip and zlib headers, subviews, exact byte ceilings and corrupt tails", function(assert) {
    var raw = new Uint8Array(131089);
    raw[65536] = 35;
    [pako.gzip, pako.deflate].forEach(function(encode) {
      var compressed = encode(raw);
      var bytes = new Uint8Array(compressed.length + 7);
      bytes.set(compressed, 4);
      var output = loader.inflate(bytes.subarray(4, 4 + compressed.length), raw.length);
      assert.strictEqual(output[65536], 35);
      assert.strictEqual(output.buffer.byteLength, raw.length);
      assert.throws(function() { loader.inflate(compressed, raw.length - 1); }, RangeError);
      assert.throws(function() { loader.inflate(compressed.subarray(0, compressed.length - 1)); });
      compressed[compressed.length - 2] ^= 1;
      assert.throws(function() { loader.inflate(compressed); });
    });
  });

  QUnit.test("FileReader returns raw text and compressed bytes, rejects invalid gzip", function(assert) {
    assert.expect(4);
    var done = assert.async();
    var bytes = new TextEncoder().encode("alpha");
    var compressed = pako.gzip(bytes);
    function input(data) { return { files: [new File([data], "test")] }; }
    loader.loadFromFile(input(bytes), function(text) {
      assert.strictEqual(text, "alpha");
      loader.loadFromFile(input(compressed), function(buffer, name) {
        assert.strictEqual(name, "test");
        assert.strictEqual(new TextDecoder().decode(buffer), "alpha");
        compressed[compressed.length - 1] ^= 1;
        loader.loadFromFile(input(compressed), function() {
          assert.ok(false, "corrupt stream accepted");
          done();
        }, { onError: function(error) {
          assert.ok(error instanceof Error);
          done();
        } });
      }, { result_type: "arraybuffer", maxDecodedBytes: 5 });
    });
  });

  QUnit.test("abort reaches active requests and prevents queued loads", function(assert) {
    var xhr = window.XMLHttpRequest;
    var reader = window.FileReader;
    var starts = 0, stops = 0, callbacks = 0;
    function Pending() {
      var target = new EventTarget();
      target.open = function() {};
      target.send = target.readAsArrayBuffer = function() { starts++; };
      target.abort = function() {
        stops++;
        target.readyState = 4;
        if (target.onreadystatechange) target.onreadystatechange();
        target.dispatchEvent(new Event("loadend"));
      };
      return target;
    }
    try {
      window.XMLHttpRequest = window.FileReader = Pending;
      var controller = new AbortController();
      var options = { signal: controller.signal };
      function late() { callbacks++; }
      function load() {
        loader.loadColorMapFromURL("colors", late, options);
        loader.loadColorMapFromFile({ files: [new File([], "colors")] }, late, options);
      }
      load();
      controller.abort();
      load();
      assert.deepEqual([starts, stops, callbacks], [2, 2, 0]);
    } finally {
      window.XMLHttpRequest = xhr;
      window.FileReader = reader;
    }
  });
})();
