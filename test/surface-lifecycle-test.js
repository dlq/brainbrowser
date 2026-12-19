// SPDX-License-Identifier: AGPL-3.0-or-later
const surfaceFixtures = (function() {
  "use strict";
  var surface = BrainBrowser.SurfaceViewer;
  var THREE = surface.THREE;
  const viewers = [], requests = [], workers = [], revoked = [], frames = [];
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
    var fixture = document.getElementById("qunit-fixture");
    var element = fixture.appendChild(document.createElement("div"));
    var viewer = surface.start(element, callback || function() {}, options || { inline_workers: false });
    viewers.push(viewer);
    return viewer;
  }

  function respond(request, data) {
    request.readyState = 4;
    request.status = 200;
    request.response = data || "fixture";
    if (request.onreadystatechange) request.onreadystatechange();
    request.dispatchEvent(new Event("loadend"));
  }

  QUnit.module("Surface lifetime", {
    beforeEach: function() {
      viewers.length = requests.length = workers.length = revoked.length = frames.length = 0;
      BrainBrowser.config.set("worker_dir", "local/workers/");
      BrainBrowser.WEBGL_UINT_INDEX_ENABLED = false;
      THREE.WebGLRenderer = function() {
        this.domElement = document.createElement("canvas");
        this.setSize = this.render = this.setClearColor = function() {};
      };
      window.requestAnimationFrame = function(callback) {
        var id = frames.length;
        frames[id] = function(time) {
          delete frames[id];
          callback(time);
        };
        return id;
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
    afterEach: function() {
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

  function loadMesh(viewer, name, data) {
    BrainBrowser.WEBGL_UINT_INDEX_ENABLED = true;
    viewer.loadModelFromURL("scan.obj", { name: name });
    respond(requests.at(-1));
    workers.at(-1).onmessage({ data });
  }

  function loadSurface(viewer, name, x, split) {
    loadMesh(viewer, name, {
      split: split,
      vertices: new Float32Array([x - 4, 0, 0, x - 2, 0, 0, x - 4, 1, 0,
        x + 2, 0, 0, x + 4, 0, 0, x + 4, 1, 0]),
      shapes: split ? [{ indices: new Uint32Array([0, 1, 2]) }, { indices: new Uint32Array([3, 4, 5]) }] :
        [{ indices: new Uint32Array([0, 1, 2, 3, 4, 5]) }]
    });
  }

  function loadSharedGroups(v) {
    BrainBrowser.WEBGL_UINT_INDEX_ENABLED = true;
    v.loadModelFromURL("groups.obj", { recenter: true });
    respond(requests[0]);
    var source = Float32Array.of(1,0,0, 3,0,0, 1,2,0, 1,-4,0, 9,0,0);
    var ids = Uint32Array.of(0,1,2, 0,3,4);
    var groups = [{ name: "a", indices: ids.subarray(0, 3) }, { name: "b", indices: ids.subarray(3) }];
    workers[0].onmessage({ data: { vertices: source, shapes: groups } });
    groups[0].centroid = { x: 2, y: 1, z: 0 };
    groups[1].centroid = { x: 5, y: -2, z: 0 };
    groups[0].unindexed = { position: source.slice(0, 9), color: new Float32Array(12) };
    groups[1].unindexed = { position: Float32Array.of(1,0,0, 1,-4,0, 9,0,0),
      color: Float32Array.of(1,1,0,1, 0,1,1,1, 1,0,1,1) };
    workers[1].onmessage({ data: Object.assign(workers[1].message, { deindexed: true }) });
    return groups;
  }

  function coloredModel(viewer, name, value) {
    loadMesh(viewer, name, {
      vertices: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
      shapes: [{ name: "cortex", indices: new Uint32Array([0, 1, 2]) }]
    });
    viewer.model_data.get(name).intensity_data.push({ values: new Float32Array(3).fill(value) });
    viewer.color_map = { mapColors: function(values) { return new Float32Array(12).fill(values[0]); } };
    return viewer.model.children[viewer.model.children.length - 1].geometry.attributes.color.array;
  }

  function nextTurn() {
    return new Promise(function(resolve) { setTimeout(resolve, 0); });
  }

  function intensity(viewer, options) {
    var count = viewer.model_data.get(options && options.model_name).vertices.length / 3;
    viewer.loadIntensityDataFromURL("overlay.txt", options);
    respond(requests.at(-1));
    var reply = workers.at(-1).onmessage;
    return function(value, colors) {
      reply({ data: { min: 0, max: 1, values: new Float32Array(count).fill(value), colors: colors } });
    };
  }

  function labelTable(viewer, name) {
    viewer.loadIntensityDataFromURL("patch.label.gii", { format: "gifti", model_name: name });
    respond(requests.at(-1));
    var reply = workers.at(-1).onmessage;
    return function(color) {
      reply({ data: { is_label: true, values: new Int32Array(6).fill(7), min: 7, max: 7,
        colors: "0 0 0 1 1\n7 " + color + "\n42 0 0 0 1" } });
    };
  }

  return { surface, THREE, requests, workers, revoked, frames, mount, respond,
    loadSurface, loadSharedGroups, coloredModel, nextTurn, intensity, labelTable };
})();
