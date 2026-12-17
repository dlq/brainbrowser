// SPDX-License-Identifier: AGPL-3.0-or-later
(function() {
  "use strict";
  var surface = BrainBrowser.SurfaceViewer;
  var THREE = surface.THREE;
  var fixture = document.getElementById("qunit-fixture");
  var viewers, requests, workers, revoked, frames, next_frame;
  var original = {
    Worker: window.Worker,
    XMLHttpRequest: window.XMLHttpRequest,
    WebGLRenderer: THREE.WebGLRenderer,
    requestAnimationFrame: window.requestAnimationFrame,
    cancelAnimationFrame: window.cancelAnimationFrame,
    create: URL.createObjectURL,
    revoke: URL.revokeObjectURL
  };

  // Keep the actual r69 scene graph. Stub only the browser resources so CI
  // exercises pending jobs and cleanup even on machines without a GPU.
  function mount(options, callback) {
    var element = fixture.appendChild(document.createElement("div"));
    var viewer = surface.start(element, callback || function() {}, options || { inline_workers: false });
    viewers.push(viewer);
    return viewer;
  }

  function respond(request) {
    request.readyState = 4;
    request.status = 200;
    request.response = "fixture";
    request.onreadystatechange();
    request.dispatchEvent(new Event("loadend"));
  }

  QUnit.module("Surface lifetime", {
    setup: function() {
      viewers = [];
      requests = [];
      workers = [];
      revoked = [];
      frames = {};
      next_frame = 0;
      BrainBrowser.config.set("worker_dir", "local/workers/");
      BrainBrowser.WEBGL_UINT_INDEX_ENABLED = false;
      THREE.WebGLRenderer = function() {
        this.domElement = document.createElement("canvas");
        this.setSize = this.render = this.setClearColor = function() {};
      };
      window.requestAnimationFrame = function(callback) {
        frames[next_frame] = callback;
        return next_frame++;
      };
      window.cancelAnimationFrame = function(id) { delete frames[id]; };
      window.XMLHttpRequest = function() {
        var xhr = new EventTarget();
        xhr.open = xhr.send = function() {};
        xhr.abort = function() {
          xhr.aborted = true;
          xhr.dispatchEvent(new Event("loadend"));
        };
        requests.push(xhr);
        return xhr;
      };
      window.Worker = function(url) {
        this.url = url;
        this.stops = 0;
        this.terminate = function() { this.stops++; };
        this.postMessage = function(message) { this.message = message; };
        workers.push(this);
      };
    },
    teardown: function() {
      viewers.forEach(function(viewer) { viewer.dispose(); });
      window.Worker = original.Worker;
      window.XMLHttpRequest = original.XMLHttpRequest;
      THREE.WebGLRenderer = original.WebGLRenderer;
      window.requestAnimationFrame = original.requestAnimationFrame;
      window.cancelAnimationFrame = original.cancelAnimationFrame;
      URL.createObjectURL = original.create;
      URL.revokeObjectURL = original.revoke;
    }
  });

  QUnit.test("independent renders, drag cleanup, scene ownership and remount", function() {
    var a = mount(), b = mount();
    a.render();
    a.render();
    b.render();
    QUnit.strictEqual(Object.keys(frames).length, 2, "one loop per mount");
    QUnit.strictEqual(requests.length, 0, "direct worker paths skip setup requests");
    a.triggerEvent("selection");
    QUnit.strictEqual(b.updated, false, "events on A do not redraw B");
    var canvas = a.dom_element.firstChild;
    canvas.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    var released = 0;
    var marker = a.drawDot(0, 0, 0);
    marker.geometry.addEventListener("dispose", function() { released++; });
    marker.material.addEventListener("dispose", function() { released++; });
    var external = new THREE.Mesh(new THREE.Geometry(), new THREE.MeshBasicMaterial());
    external.geometry.addEventListener("dispose", function() { released++; });
    a.model.add(external);
    var late = frames[0];
    a.dispose();
    a.dispose();
    a.render();
    late(17);
    QUnit.strictEqual(released, 2, "only owned geometry and material are disposed");
    QUnit.strictEqual(a.dom_element.children.length, 0, "canvas detached");
    QUnit.strictEqual(Object.keys(frames).length, 1, "late frame cannot restart A");
    QUnit.ok(document.dispatchEvent(new MouseEvent("mousemove", { cancelable: true })), "drag removed");
    canvas.dispatchEvent(new MouseEvent("mousewheel"));
    QUnit.strictEqual(a.zoom, 1, "detached canvas cannot zoom");
    b.dispose();
    var c = surface.start(a.dom_element, function() {}, { inline_workers: false });
    c.render();
    c.dispose();
    QUnit.strictEqual(Object.keys(frames).length, 0, "last remount also stopped");
  });

  QUnit.test("worker setup can be interrupted without losing another viewer's URLs", function() {
    var ready = 0, created = 0;
    URL.createObjectURL = function() { return "blob:owned-" + ++created; };
    URL.revokeObjectURL = function(url) { revoked.push(url); };
    var a = mount({}, function() { ready++; });
    var pending = requests.splice(0);
    respond(pending[0]);
    var b = mount({}, function() { ready++; });
    requests.splice(0).forEach(respond);
    a.dispose();
    QUnit.ok(pending.slice(1).every(function(xhr) { return xhr.aborted && !xhr.onreadystatechange; }));
    QUnit.strictEqual(ready, 1, "only B was delivered");
    QUnit.deepEqual(revoked, ["blob:owned-1"]);
    b.loadModelFromURL("other.obj");
    respond(requests[0]);
    QUnit.strictEqual(workers[0].url, b.worker_urls.mniobj_model);
    b.dispose();
    QUnit.strictEqual(workers[0].stops, 1);
    QUnit.strictEqual(revoked.length, created, "all owned URLs released");
  });

  QUnit.test("cancel model, deindex and intensity jobs, including late replies", function() {
    var v = mount();
    var errors = 0;
    var abort = new AbortController();
    v.addEventListener("error", function() { errors++; });
    v.loadModelFromURL("a.obj", { signal: abort.signal });
    abort.abort();
    QUnit.ok(requests[0].aborted, "host abort reaches XHR");
    v.loadModelFromURL("b.obj");
    respond(requests[1]);
    workers[0].onmessage({ data: { error: true, error_message: "bad model" } });
    QUnit.strictEqual(errors, 1);
    v.loadModelFromURL("c.obj");
    respond(requests[2]);
    workers[1].onmessage({ data: { vertices: new Float32Array(9), shapes: [] } });
    QUnit.strictEqual(workers[2].url, "local/workers/deindex.worker.js");
    var late = workers[2].onmessage;
    v.clearScreen();
    late({ data: {} });
    QUnit.strictEqual(v.model_data.count(), 0, "stale worker cannot display a model");
    v.model_data.add("d.obj", { name: "d.obj" });
    v.loadIntensityDataFromURL("d.txt");
    respond(requests[3]);
    QUnit.strictEqual(workers[3].url, "local/workers/text.intensity.worker.js");
    v.loadModelFromURL("e.obj");
    v.dispose();
    QUnit.ok(requests[4].aborted, "dispose aborts the pending transfer");
    QUnit.ok(workers.every(function(worker) { return worker.stops === 1; }), "every worker terminated once");
    v.loadModelFromURL("f.obj");
    QUnit.strictEqual(requests.length, 5, "disposed viewer cannot load another model");
  });

  QUnit.test("a failed wireframe frees its slot, retry works and clear cancels the queue", function() {
    var v = mount();
    var errors = 0;
    v.addEventListener("error", function() { errors++; });
    for (var i = 0; i < 24; i++) {
      var shape = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial());
      shape.geometry.addAttribute("position", new THREE.BufferAttribute(new Float32Array(9), 3));
      shape.geometry.addAttribute("color", new THREE.BufferAttribute(new Float32Array(12), 4));
      shape.userData.has_wireframe = true;
      shape.name = "shape" + i;
      v.model.add(shape);
    }
    v.setWireframe(true);
    QUnit.strictEqual(workers.length, 20, "active workers bounded");
    workers[0].onerror(new Event("error"));
    QUnit.strictEqual(errors, 1);
    QUnit.strictEqual(workers.length, 21, "next shape starts without polling");
    QUnit.strictEqual(v.model.children[0].userData.creating_wireframe, false);
    v.setWireframe(false);
    workers[1].onmessage({ data: { positions: new Float32Array(6), colors: new Float32Array(8) } });
    QUnit.strictEqual(v.model.children[1].children[0].material.visible, false, "honors the latest toggle");
    v.setWireframe(true, { shape_name: "shape0" });
    QUnit.ok(v.model.children[0].userData.creating_wireframe, "retry queued");
    var shapes = v.model.children.slice();
    v.clearScreen();
    QUnit.strictEqual(workers.length, 22, "no waiting job was started during clear");
    QUnit.ok(workers.every(function(worker) { return worker.stops === 1; }));
    QUnit.ok(shapes.every(function(shape) { return !shape.userData.creating_wireframe; }));
  });
})();
