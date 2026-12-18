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

  QUnit.test("a failed start reports once, releases its signal and allows an immediate retry", function(assert) {
    var XHR = window.XMLHttpRequest, Reader = window.FileReader;
    var reports = [], aborts = 0, replies = [], fail;
    var off = BrainBrowser.events.addEventListener("error", function(event) { reports.push(event.message); });
    var input = { files: [new File(["text"], "private.nii")] };
    function Transport() {
      var target = new EventTarget();
      target.open = function() {};
      target.abort = function() { aborts++; };
      target.send = target.readAsArrayBuffer = function() {
        if (fail) throw new Error("private path or token");
        target.status = 200;
        target.readyState = 4;
        target.response = "text";
        target.result = new TextEncoder().encode("text").buffer;
        if (target.onload) target.onload();
        else target.onreadystatechange();
        target.dispatchEvent(new Event("loadend"));
      };
      return target;
    }
    try {
      window.XMLHttpRequest = window.FileReader = Transport;
      [loader.loadFromURL, loader.loadFromFile].forEach(function(load) {
        var controller = new AbortController();
        var options = { signal: controller.signal, onError: function(error) {
          replies.push(error.message);
          if (fail) {
            fail = false;
            retry();
          }
        } };
        function retry() {
          load(load === loader.loadFromURL ? "scan?private" : input, function(result) {
            replies.push(result);
            controller.abort();
          }, options);
        }
        fail = true;
        retry();
      });
      assert.deepEqual(reports, ["Unable to load URL.", "Unable to read file."]);
      assert.deepEqual(replies, [reports[0], "text", reports[1], "text"]);
      assert.strictEqual(aborts, 0, "a completed read is no longer attached to the signal");
    } finally {
      window.XMLHttpRequest = XHR;
      window.FileReader = Reader;
      off();
    }
  });

  QUnit.test("reader errors settle once even if an earlier load handler is queued", function(assert) {
    var Reader = window.FileReader;
    var replies = [];
    var reader;
    window.FileReader = function() {
      reader = this;
      this.result = new ArrayBuffer(1);
      this.readAsArrayBuffer = function() {};
    };
    try {
      loader.loadFromFile({ files: [new File([], "test")] }, function() {
        replies.push("late");
      }, { onError: function(error) { replies.push(error.message); } });
      var stale = reader.onload;
      var fail = reader.onerror;
      fail();
      stale();
      fail();
      assert.deepEqual(replies, ["Unable to read file."]);
      assert.strictEqual(reader.onerror, null);
      assert.strictEqual(reader.onload, null);
    } finally {
      window.FileReader = Reader;
    }
  });

  QUnit.test("raw and compressed file reads enforce the same decoded byte limits", async function(assert) {
    var bytes = new Uint8Array([1, 2]);
    for (var data of [bytes, pako.gzip(bytes)]) {
      var input = { files: [new File([data], "test")] };
      for (var limit of [NaN, Infinity, "2", 2.5, 1, 2]) {
        var result = await new Promise(function(resolve) {
          loader.loadFromFile(input, resolve, { maxDecodedBytes: limit, result_type: "arraybuffer", onError: resolve });
        });
        if (limit === 2) assert.strictEqual(result.byteLength, 2);
        else assert.ok(result instanceof RangeError, "reject invalid or exceeded limit " + limit);
      }
    }
  });

  QUnit.test("replacing a load from a global error listener suppresses later reports", function(assert) {
    var Reader = window.FileReader, XHR = window.XMLHttpRequest;
    var controller;
    var reports = [];
    function stale() { reports.push("stale"); }
    function options() {
      controller = new AbortController();
      return { signal: controller.signal, onError: stale, maxDecodedBytes: 0 };
    }
    var off = BrainBrowser.events.addEventListener("error", function() {
      reports.push("error");
      controller.abort();
    });
    document.addEventListener("failedToLoad", stale);
    try {
      window.FileReader = function() {
        this.result = new ArrayBuffer(1);
        this.readAsArrayBuffer = function(file) {
          if (file.size) this.onload();
          else this.onerror();
        };
      };
      window.XMLHttpRequest = function() {
        this.open = function() {};
        this.send = function() {
          this.status = 200;
          this.readyState = 4;
          this.onreadystatechange();
        };
      };
      loader.loadFromFile({ files: [new File([], "test")] }, stale, options());
      loader.loadFromFile({ files: [new File(["x"], "test")] }, stale, options());
      loader.loadFromURL("data", function() { throw new Error("decode"); }, options());
      assert.deepEqual(reports, ["error", "error", "error"]);
    } finally {
      window.FileReader = Reader;
      window.XMLHttpRequest = XHR;
      document.removeEventListener("failedToLoad", stale);
      off();
    }
  });

  QUnit.test("cancelling inside a predicate or before a load suppresses delivery", function(assert) {
    var XHR = window.XMLHttpRequest;
    var opens = 0, replies = 0;
    var controller = new AbortController();
    window.XMLHttpRequest = function() {
      var request = new EventTarget();
      request.open = function() { opens++; };
      request.abort = function() {};
      request.send = function() {
        request.readyState = 4;
        request.status = 200;
        request.onreadystatechange();
      };
      return request;
    };
    function stale() { replies++; }
    try {
      var options = { signal: controller.signal, test: function() { controller.abort(); return false; }, onError: stale };
      loader.loadFromURL("data", stale, options);
      loader.loadFromURL("data", stale, options);
      assert.deepEqual([opens, replies], [1, 0]);
    } finally {
      window.XMLHttpRequest = XHR;
    }
  });

  QUnit.test("explicit cancellation cleans up only the superseded request", function(assert) {
    var cleanups = 0;
    var controller = new AbortController();
    var request = {
      signal: controller.signal,
      test: function() { return true; },
      cleanup: function() { cleanups++; }
    };
    assert.strictEqual(loader.checkCancel(request), true);
    controller.abort();
    assert.strictEqual(loader.checkCancel(request), true);
    assert.strictEqual(cleanups, 1);
    assert.strictEqual(loader.checkCancel(function() { return true; }), true);
    assert.strictEqual(loader.checkCancel(function() { return false; }), false);
  });

  QUnit.test("constructor and network failures are sanitized, cancellation during open skips send", function(assert) {
    var Reader = window.FileReader, XHR = window.XMLHttpRequest;
    var controller = new AbortController();
    var messages = [];
    function fail(error) { messages.push(error.message); }
    function stale() { messages.push("stale"); }
    try {
      window.FileReader = function() { throw new Error("private path"); };
      loader.loadFromFile({ files: [new File([], "test")] }, stale, { onError: fail });
      window.XMLHttpRequest = function() {
        this.open = function() { controller.abort(); };
        this.send = stale;
      };
      loader.loadFromURL("data", stale, { signal: controller.signal, onError: fail });
      window.XMLHttpRequest = function() {
        this.open = function() {};
        this.send = function() {
          this.status = 0;
          this.readyState = 4;
          this.onreadystatechange();
        };
      };
      loader.loadFromURL("data", stale, { onError: fail });
      assert.deepEqual(messages, ["Unable to read file.", "Unable to load URL."]);
      assert.throws(function() { loader.loadFromURL("data", stale); }, /^Error: Unable to load URL\.$/);
    } finally {
      window.FileReader = Reader;
      window.XMLHttpRequest = XHR;
    }
  });

  QUnit.test("a cancelled decoder cannot report another error during replacement", function(assert) {
    var Reader = window.FileReader;
    var controller = new AbortController();
    var messages = [];
    var off = BrainBrowser.events.addEventListener("error", function(event) { messages.push(event.message); });
    try {
      window.FileReader = function() {
        this.result = new ArrayBuffer(1);
        this.readAsArrayBuffer = function() { this.onload(); };
      };
      var input = { files: [new File(["x"], "test")] };
      loader.loadFromFile(input, function() {
        controller.abort();
        throw new Error("private decoder error");
      }, { signal: controller.signal });
      assert.deepEqual(messages, []);
      loader.loadFromFile(input, function() { assert.ok(false); }, { maxDecodedBytes: 0 });
      assert.deepEqual(messages, ["File exceeds byte limit"]);
    } finally {
      off();
      window.FileReader = Reader;
    }
  });
})();
