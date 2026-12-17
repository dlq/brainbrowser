// SPDX-License-Identifier: AGPL-3.0-or-later
(function() {
  "use strict";
  var loader = BrainBrowser.loader;

  QUnit.test("URL labels exclude credentials and failure reports exclude response contents", function(assert) {
    var XHR = window.XMLHttpRequest;
    var url = "volumes/scan.nii?file_name=private-name&signature=private/token#private-fragment";
    var request;
    var reports = [];
    function record(event) { reports.push(event.detail.message); }
    var off = BrainBrowser.events.addEventListener("error", function(event) { reports.push(event.message); });
    document.addEventListener("failedToLoad", record);
    window.XMLHttpRequest = function() {
      request = this;
      this.open = function(method, target) { assert.strictEqual(target, url); };
      this.send = function() {};
      this.readyState = 4;
      this.statusText = "private status";
      this.response = "private response";
    };
    try {
      loader.loadFromURL(url, function(data, name) {
        assert.strictEqual(data, "private response");
        assert.strictEqual(name, "scan.nii");
      });
      request.status = 200;
      request.onreadystatechange();
      assert.deepEqual(reports, []);

      loader.loadFromURL(url, function() { assert.ok(false, "Failed request was delivered"); });
      request.status = 403;
      assert.throws(function() { request.onreadystatechange(); }, /^Error: Unable to load URL \(HTTP 403\)\.$/);
      assert.deepEqual(reports, ["Unable to load URL (HTTP 403)."]);

      reports.length = 0;
      loader.loadFromURL(url, function() { throw new Error("private parser details"); });
      request.status = 200;
      assert.throws(function() { request.onreadystatechange(); }, /^Error: Unable to process downloaded data\.$/);
      assert.deepEqual(reports, ["Unable to process downloaded data.", "Unable to process downloaded data."],
        "Both the BrainBrowser event and the host failedToLoad event use safe messages");

      reports.length = 0;
      var failures = [];
      [403, 200].forEach(function(status) {
        loader.loadFromURL(url, function() { throw new Error("private decoder details"); },
          { onError: function(error) { failures.push(error.message); } });
        request.status = status;
        request.onreadystatechange();
      });
      assert.deepEqual(failures, ["Unable to load URL (HTTP 403).", "Unable to process downloaded data."]);
      assert.deepEqual(reports, [failures[0], failures[1], failures[1]], "handling preserves both event channels");

      reports.length = 0;
      window.XMLHttpRequest = function() {
        this.open = function() { throw new Error(url); };
      };
      assert.throws(function() { loader.loadFromURL(url, function() {}); }, /^Error: Unable to open URL\.$/);
      assert.deepEqual(reports, ["Unable to open URL."]);
    } finally {
      window.XMLHttpRequest = XHR;
      document.removeEventListener("failedToLoad", record);
      off();
    }
  });

  QUnit.test("A local read failure keeps platform error details out of the event and callback", function(assert) {
    var Reader = window.FileReader;
    var reports = [];
    var off = BrainBrowser.events.addEventListener("error", function(event) { reports.push(event.message); });
    window.FileReader = function() {
      this.error = new Error("private file path");
      this.readAsArrayBuffer = function() { this.onerror(); };
    };
    try {
      loader.loadFromFile({ files: [new File([], "private.nii")] }, function() {
        assert.ok(false, "Failed file was delivered");
      }, { onError: function(error) { reports.push(error.message); } });
      assert.deepEqual(reports, ["Unable to read file.", "Unable to read file."]);
    } finally {
      window.FileReader = Reader;
      off();
    }
  });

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
