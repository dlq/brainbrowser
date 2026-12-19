// SPDX-License-Identifier: AGPL-3.0-or-later
(function() {
  "use strict";
  var surface = BrainBrowser.SurfaceViewer;
  var THREE = surface.THREE;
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

  QUnit.test("independent renders, drag cleanup, scene ownership and remount", function(assert) {
    var a = mount(), b = mount();
    a.render();
    a.render();
    b.render();
    assert.strictEqual(Object.keys(frames).length, 2, "one loop per mount");
    assert.strictEqual(requests.length, 0, "direct worker paths skip setup requests");
    a.triggerEvent("selection");
    assert.strictEqual(b.updated, false, "events on A do not redraw B");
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
    assert.strictEqual(released, 2, "only owned geometry and material are disposed");
    assert.strictEqual(a.dom_element.children.length, 0, "canvas detached");
    assert.strictEqual(Object.keys(frames).length, 1, "late frame cannot restart A");
    assert.ok(document.dispatchEvent(new MouseEvent("mousemove", { cancelable: true })), "drag removed");
    canvas.dispatchEvent(new MouseEvent("mousewheel"));
    assert.strictEqual(a.zoom, 1, "detached canvas cannot zoom");
    b.dispose();
    var c = surface.start(a.dom_element, function() {}, { inline_workers: false });
    c.render();
    c.dispose();
    assert.strictEqual(Object.keys(frames).length, 0, "last remount also stopped");
  });

  QUnit.test("camera and background edits survive rendering and automatic rotation", function(assert) {
    var v = mount(), colors = [];
    v.addEventListener("draw", function(event) {
      event.renderer.setClearColor = function(color, alpha) { colors.push([color, alpha]); };
    });
    v.autorotate = { x: true, y: true, z: true };
    v.render();
    v.setCameraPosition(10, 25, 250);
    v.setClearColor(0x123456);
    v.setClearColor(0, 0);
    v.canvasDataURL();
    frames[0](10);
    frames[1](110);
    assert.deepEqual(v.getCameraPosition().toArray(), [10, 25, 250], "draws respect all three coordinates");
    assert.deepEqual(v.model.rotation.toArray().slice(0, 3), [0.015, 0.015, 0.015]);
    v.dispose();
    v.setClearColor(0xffffff);
    assert.deepEqual(colors, [[0x123456, 1], [0, 0]]);
  });

  QUnit.test("the first drag moves the scene and wheel zoom stops on disposal", function(assert) {
    var v = mount(), related = new THREE.Object3D();
    v.model_data.related_models = [related];
    v.render();
    var canvas = v.dom_element.firstChild;
    function mouse(type, button, x, y) {
      return canvas.dispatchEvent(new MouseEvent(type, {
        bubbles: true, cancelable: true, button: button, clientX: x, clientY: y,
        buttons: type === "mouseup" ? 0 : (button === 2 ? 2 : 1)
      }));
    }
    mouse("mousedown", 0, 10, 10);
    mouse("mousemove", 0, 40, 10);
    mouse("mouseup", 0, 40, 10);
    assert.ok(v.model.rotation.y > 0, "primary drag rotates");
    assert.deepEqual(related.rotation.toArray(), v.model.rotation.toArray());
    assert.notOk(mouse("contextmenu", 2, 10, 10));
    mouse("mousedown", 2, 10, 10);
    mouse("mousemove", 2, 30, 30);
    var camera = v.getCameraPosition();
    assert.ok(camera.x < 0 && camera.y > 0, "secondary drag pans");
    function wheel() {
      return canvas.dispatchEvent(new WheelEvent("wheel", { deltaY: -100, cancelable: true }));
    }
    assert.notOk(wheel(), "zoom consumes the wheel event");
    assert.strictEqual(v.zoom, 1.05);
    v.dispose();
    assert.ok(wheel(), "a detached canvas leaves scrolling to the host");
    assert.strictEqual(v.zoom, 1.05);
  });

  QUnit.test("a missed mouseup, focus loss or model replacement ends a drag", function(assert) {
    var v = mount();
    v.render();
    loadSurface(v, "scan", 0, false);
    var canvas = v.dom_element.firstChild;
    function start() {
      canvas.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, buttons: 1, clientX: 10 }));
    }
    function move(buttons) {
      return document.dispatchEvent(new MouseEvent("mousemove", { cancelable: true, buttons: buttons, clientX: 40 }));
    }
    start();
    assert.ok(move(0), "a pointer returning without buttons leaves the page alone");
    assert.ok(move(1), "a new drag elsewhere cannot restart the old one");
    start();
    window.dispatchEvent(new Event("blur"));
    assert.ok(move(1), "no movement after focus loss");
    start();
    canvas.dispatchEvent(new Event("pointercancel", { bubbles: true }));
    assert.ok(move(1), "a cancelled pointer releases the drag");
    start();
    document.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, buttons: 1 }));
    assert.ok(move(1), "a new press in another control takes over after a missed release");
    start();
    loadSurface(v, "scan", 25, false);
    assert.ok(move(1), "replacement ends the old mesh drag");
    canvas.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 1, buttons: 4, clientX: 10 }));
    assert.notOk(move(4), "middle-button panning consumes the drag");
    assert.ok(v.getCameraPosition().x < 0);
    assert.ok(move(1), "holding only the primary button ends the pan");
    assert.ok(move(4), "a missed release cannot resume the pan");
    assert.strictEqual(v.model.rotation.y, 0);
    start();
    assert.notOk(move(1), "a fresh drag still works outside the canvas");
    assert.ok(v.model.rotation.y > 0);
  });

  function sendTouch(canvas, type, xs, other) {
    var event = new Event(type, { bubbles: true, cancelable: true });
    // Exercise older hosts that provide only touches for a single canvas.
    event.touches = xs.map(function(x) { return { pageX: x, pageY: 10 }; });
    if (other) {
      event.targetTouches = event.touches;
      event.touches = [other].concat(event.targetTouches);
    }
    return canvas.dispatchEvent(event);
  }

  QUnit.test("a collapsed pinch recovers and a late release after blur cannot restart rotation", function(assert) {
    var v = mount();
    v.render();
    var touch = sendTouch.bind(null, v.dom_element.firstChild);
    touch("touchstart", [10, 30]);
    touch("touchmove", [20, 20]);
    assert.strictEqual(v.zoom, 1, "coincident contacts cannot zero the zoom");
    touch("touchmove", [20, 30]);
    assert.strictEqual(v.zoom, 1, "the first measurable distance becomes the new baseline");
    touch("touchmove", [20, 40]);
    assert.strictEqual(v.zoom, 2);
    window.dispatchEvent(new Event("blur"));
    touch("touchend", [40]);
    assert.ok(touch("touchmove", [60]), "the remaining contact leaves scrolling to the page");
    assert.strictEqual(v.model.rotation.y, 0);
  });

  QUnit.test("one, two and three fingers rotate, zoom and pan until cancellation or disposal", function(assert) {
    var v = mount();
    v.render();
    var canvas = v.dom_element.firstChild;
    var touch = sendTouch.bind(null, canvas);
    touch("touchstart", [10]);
    touch("touchmove", [40]);
    touch("touchend", []);
    assert.ok(v.model.rotation.y > 0);
    touch("touchstart", [10, 210]);
    assert.notOk(touch("touchmove", [10, 230]), "pinching prevents page scrolling");
    assert.ok(v.zoom > 1, "first pinch movement counts");
    touch("touchmove", [10, 60]);
    assert.ok(v.zoom > 0 && v.zoom < 1, "a large inward pinch cannot invert zoom");
    touch("touchcancel", []);
    assert.ok(touch("touchmove", [10, 45]), "cancelled gestures release the page");
    touch("touchstart", [10, 30, 50]);
    touch("touchmove", [30, 50, 70]);
    assert.ok(v.getCameraPosition().x < 0);
    touch("touchend", [30, 70]);
    touch("touchmove", [30, 110]);
    assert.strictEqual(v.zoom, 0.5, "the remaining pair pinches from its current distance");
    var angle = v.model.rotation.y;
    touch("touchend", [110]);
    touch("touchmove", [125]);
    assert.ok(Math.abs(v.model.rotation.y - angle - 0.1) < 1e-6, "the surviving finger rotates without a jump");
    v.dispose();
    assert.ok(touch("touchmove", [150]), "detached canvas releases the gesture");
    assert.ok(document.dispatchEvent(new Event("touchmove", { cancelable: true })));
  });

  QUnit.test("touches starting on another canvas cannot move or end a local gesture", function(assert) {
    var a = mount(), b = mount();
    a.render();
    b.render();
    var first = sendTouch.bind(null, a.dom_element.firstChild);
    var second = sendTouch.bind(null, b.dom_element.firstChild);
    var other = { pageX: 10, pageY: 10 };
    first("touchstart", [10]);
    second("touchstart", [80], other);
    second("touchmove", [100], other);
    assert.strictEqual(b.touches.length, 1, "the host only sees its own contact");
    assert.ok(b.model.rotation.y > 0, "only the local touch rotates");
    assert.strictEqual(b.zoom, 1);
    second("touchend", [], other);
    assert.strictEqual(b.touches.length, 0, "a foreign finger cannot leave a stale contact");
    assert.notOk(first("touchmove", [30]), "the first gesture is still active");
    assert.ok(a.model.rotation.y > 0);
    first("touchstart", [30, 60]);
    a.clearScreen();
    assert.ok(first("touchmove", [30, 90]), "clear cancels the pinch");
    assert.strictEqual(a.zoom, 1);
  });

  QUnit.test("replacing a note releases only the previous marker at that model and vertex", function(assert) {
    var viewer = mount();
    var notes = viewer.annotations;
    notes.setMarkerOnColor(0x123456);
    notes.setMarkerOffColor(0);
    var left = { model_name: "left" }, right = { model_name: "right" };
    viewer.model_data.add("left", { vertices: new Float32Array([1, 2, 3]) });
    viewer.model_data.add("right", { vertices: new Float32Array([4, 5, 6]) });
    var released = [];
    function add(options, value) {
      notes.add(0, value, options);
      var marker = notes.get(0, options).marker;
      marker.geometry.addEventListener("dispose", function() { released.push(value + " geometry"); });
      marker.material.addEventListener("dispose", function() { released.push(value + " material"); });
      return marker;
    }
    var original = add(left, "old");
    var other = add(right, "other");
    assert.strictEqual(original.material.color.getHex(), 0);
    assert.strictEqual(other.material.color.getHex(), 0x123456);
    var replacement = add(left, "new");
    assert.strictEqual(viewer.model.children.length, 2);
    assert.strictEqual(original.parent, undefined);
    assert.deepEqual(released, ["old geometry", "old material"]);
    assert.strictEqual(notes.remove(0, left).data, "new");
    assert.strictEqual(notes.remove(0, left), null);
    assert.strictEqual(replacement.parent, undefined);
    assert.strictEqual(notes.get(0, right).marker, other);
    var remaining = [];
    notes.forEach(function(note) { remaining.push(note.data); });
    assert.deepEqual(remaining, ["other"]);
    notes.reset();
    notes.reset();
    assert.strictEqual(viewer.model.children.length, 0);
    viewer.dispose();
    assert.deepEqual(released, ["old geometry", "old material", "new geometry", "new material",
      "other geometry", "other material"], "each geometry and material released once");
  });

  QUnit.test("extension checks survive a refused context and recover on retry", function(assert) {
    var enabled = BrainBrowser.WEBGL_ENABLED;
    var getContext = HTMLCanvasElement.prototype.getContext;
    var check = BrainBrowser.utils.webglExtensionAvailable;
    try {
      BrainBrowser.WEBGL_ENABLED = false;
      assert.false(check("test"));
      assert.ok(BrainBrowser.utils.webGLErrorMessage().textContent.includes("WebGL"));
      BrainBrowser.WEBGL_ENABLED = true;
      HTMLCanvasElement.prototype.getContext = function() { return null; };
      assert.false(check("test"));
      HTMLCanvasElement.prototype.getContext = function() { throw new Error("disabled"); };
      assert.false(check("test"));
      HTMLCanvasElement.prototype.getContext = function() {
        return { getExtension: function(name) { return name === "test" ? {} : null; } };
      };
      assert.true(check("test"));
      assert.false(check("unknown"));
    } finally {
      HTMLCanvasElement.prototype.getContext = getContext;
      BrainBrowser.WEBGL_ENABLED = enabled;
    }
  });

  QUnit.test("direct worker paths remain usable when blob URL creation fails", function(assert) {
    var ready = 0;
    BrainBrowser.config.set("worker_dir", "/assets/workers");
    URL.createObjectURL = function() { throw new Error("unavailable"); };
    var v = mount({}, function() { ready++; });
    requests.splice(0).forEach(respond);
    assert.strictEqual(ready, 1);
    var expected = new URL("/assets/workers/", document.baseURI).href;
    assert.strictEqual(BrainBrowser.utils.getWorkerImportURL(), expected);
    assert.strictEqual(v.worker_import_url, expected);
    v.loadModelFromURL("triangle.obj");
    respond(requests[0]);
    assert.strictEqual(workers[0].url, "/assets/workers/mniobj.worker.js");
    v.dispose();
    assert.strictEqual(workers[0].stops, 1);
  });

  QUnit.test("worker setup can be interrupted without losing another viewer's URLs", function(assert) {
    var ready = 0, created = 0;
    URL.createObjectURL = function() { return "blob:owned-" + ++created; };
    URL.revokeObjectURL = function(url) { revoked.push(url); };
    var a = mount({}, function() { ready++; });
    var pending = requests.splice(0);
    respond(pending[0]);
    var b = mount({}, function() { ready++; });
    requests.splice(0).forEach(respond);
    a.dispose();
    assert.ok(pending.slice(1).every(function(xhr) { return xhr.aborted && !xhr.onreadystatechange; }));
    assert.strictEqual(ready, 1, "only B was delivered");
    assert.deepEqual(revoked, ["blob:owned-1"]);
    b.loadModelFromURL("other.obj");
    respond(requests[0]);
    assert.strictEqual(workers[0].url, b.worker_urls.mniobj_model);
    b.dispose();
    assert.strictEqual(workers[0].stops, 1);
    assert.strictEqual(revoked.length, created, "all owned URLs released");
  });

  QUnit.test("cancel model, deindex and intensity jobs, including late replies", function(assert) {
    var v = mount();
    var errors = 0;
    var abort = new AbortController();
    v.addEventListener("error", function() { errors++; });
    v.loadModelFromURL("a.obj", { signal: abort.signal });
    abort.abort();
    assert.ok(requests[0].aborted, "host abort reaches XHR");
    v.loadModelFromURL("b.obj");
    respond(requests[1]);
    workers[0].onmessage({ data: { error: true, error_message: "bad model" } });
    assert.strictEqual(errors, 1);
    v.loadModelFromURL("c.obj");
    respond(requests[2]);
    workers[1].onmessage({ data: { vertices: new Float32Array(9), shapes: [{ indices: Uint32Array.of(0,1,2) }] } });
    assert.strictEqual(workers[2].url, "local/workers/deindex.worker.js");
    var late = workers[2].onmessage;
    v.clearScreen();
    late({ data: {} });
    assert.strictEqual(v.model_data.count(), 0, "stale worker cannot display a model");
    v.model_data.add("d.obj", { name: "d.obj" });
    v.loadIntensityDataFromURL("d.txt");
    respond(requests[3]);
    assert.strictEqual(workers[3].url, "local/workers/text.intensity.worker.js");
    v.loadModelFromURL("e.obj");
    v.dispose();
    assert.ok(requests[4].aborted, "dispose aborts the pending transfer");
    assert.ok(workers.every(function(worker) { return worker.stops === 1; }), "every worker terminated once");
    v.loadModelFromURL("f.obj");
    assert.strictEqual(requests.length, 5, "disposed viewer cannot load another model");
  });

  QUnit.test("explicit model names separate surfaces served from the same path", function(assert) {
    var v = mount();
    BrainBrowser.WEBGL_UINT_INDEX_ENABLED = true;
    ["baseline", "followup"].forEach(function(name, i) {
      v.loadModelFromURL("/scan.obj?private=" + i, { name: name });
      respond(requests[i]);
      workers[i].onmessage({ data: {
        name: "scan",
        vertices: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
        shapes: [{ indices: new Uint32Array([0, 1, 2]) }]
      } });
      assert.strictEqual(v.model_data.get(name).name, name);
      assert.strictEqual(v.model.children[i].name, name + "_1");
      assert.strictEqual(v.model.children[i].userData.model_name, name);
    });
    assert.strictEqual(v.model_data.count(), 2);
  });

  QUnit.test("indexed shape colours use corner order or a full vertex palette", function(assert) {
    var v = mount();
    var rgba = [1,0,0,1, 0,1,0,0.5, 0,0,1,0.25, 1,1,0,1];
    BrainBrowser.WEBGL_UINT_INDEX_ENABLED = true;
    [3, 4].forEach(function(count, i) {
      v.loadModelFromURL("patch.json", { name: "patch" + i, format: "json" });
      respond(requests[i]);
      workers[i].onmessage({ data: {
        vertices: new Float32Array([0,0,0, 1,0,0, 0,1,0, 1,1,0].slice(0, count * 3)),
        colors: new Float32Array(count * 4).fill(0.5),
        shapes: [{ indices: new Uint32Array([2,0,1]), color: new Float32Array(rgba.slice(0, count * 4)) }]
      } });
      var actual = v.model.children[i].geometry.attributes.color.array;
      assert.deepEqual(Array.from(actual.slice(0, 12)), count === 3 ?
        [0,1,0,0.5, 0,0,1,0.25, 1,0,0,1] : rgba.slice(0, 12));
      if (count === 4) assert.deepEqual(Array.from(actual.slice(12)), [0.5,0.5,0.5,0.5], "unused vertex keeps its model colour");
    });
  });

  QUnit.test("a seam within one shape keeps each corner's colour and source ID", function(assert) {
    var v = mount();
    BrainBrowser.WEBGL_UINT_INDEX_ENABLED = true;
    v.loadModelFromURL("seam.json", { format: "json" });
    respond(requests[0]);
    var red = [1,0,0,1], blue = [0,0,1,1];
    var shape = { indices: Uint32Array.of(0,1,2, 0,2,3),
      color: new Float32Array([red,red,red, blue,blue,blue].flat()) };
    workers[0].onmessage({ data: {
      vertices: Float32Array.of(0,0,0, 1,0,0, 1,1,0, 0,1,0), shapes: [shape]
    } });
    assert.strictEqual(workers[1].url, "local/workers/deindex.worker.js");
    shape.unindexed = {
      position: Float32Array.of(0,0,0, 1,0,0, 1,1,0, 0,0,0, 1,1,0, 0,1,0),
      color: shape.color.slice()
    };
    workers[1].onmessage({ data: Object.assign(workers[1].message, { deindexed: true }) });
    var mesh = v.model.children[0];
    assert.deepEqual(mesh.geometry.attributes.color.array, shape.color);
    assert.deepEqual(mesh.userData.original_data.indices, shape.indices);
  });

  QUnit.test("Wavefront hard edges retain the file IDs through expansion and recolouring", async function(assert) {
    var v = mount();
    BrainBrowser.WEBGL_UINT_INDEX_ENABLED = true;
    var normals = Float32Array.of(1,0,0, 0,0,1, 1,0,0, 1,0,0);
    var corners = Float32Array.of(0,0,1, 0,0,1, 0,0,1, 1,0,0, 1,0,0, 1,0,0);
    var shape = { indices: Uint32Array.of(0,1,2, 0,2,3), cornerNormals: corners };
    v.loadModelFromURL("seam.obj", { format: "wavefrontobj" });
    respond(requests[0]);
    workers[0].onmessage({ data: {
      vertices: Float32Array.of(0,0,0, 1,0,0, 1,1,0, 0,1,0), normals: normals, shapes: [shape]
    } });
    assert.strictEqual(workers[1].url, "local/workers/deindex.worker.js");
    shape.unindexed = {
      position: Float32Array.of(0,0,0, 1,0,0, 1,1,0, 0,0,0, 1,1,0, 0,1,0),
      normal: corners, color: new Float32Array(24)
    };
    workers[1].onmessage({ data: Object.assign(workers[1].message, { deindexed: true }) });
    var hit = v.pickByVertex(3);
    assert.deepEqual(hit.point.toArray(), [0,1,0]);
    assert.strictEqual(v.pickByVertex(5), null, "a corner number is not a new file vertex");
    var attributes = hit.object.geometry.attributes;
    assert.deepEqual(attributes.normal.array, corners);
    v.color_map = BrainBrowser.createColorMap("1 0 0\n0 1 0");
    v.loadIntensityDataFromURL("values.txt");
    respond(requests[1]);
    workers[2].onmessage({ data: { values: Float32Array.of(0,0,1,0), min: 0, max: 1 } });
    await nextTurn();
    assert.deepEqual([0,1,2,3,4,5].map(function(i) { return attributes.color.array[i * 4 + 1]; }),
      [0,0,1,0,1,0], "both copies of vertex 2 receive the same colour");
    assert.deepEqual(attributes.normal.array, corners);
  });

  function loadSurface(viewer, name, x, split) {
    BrainBrowser.WEBGL_UINT_INDEX_ENABLED = true;
    viewer.loadModelFromURL("scan.obj", { name: name });
    respond(requests[requests.length - 1]);
    workers[workers.length - 1].onmessage({ data: {
      split: split,
      vertices: new Float32Array([x - 4, 0, 0, x - 2, 0, 0, x - 4, 1, 0,
        x + 2, 0, 0, x + 4, 0, 0, x + 4, 1, 0]),
      shapes: split ? [{ indices: new Uint32Array([0, 1, 2]) }, { indices: new Uint32Array([3, 4, 5]) }] :
        [{ indices: new Uint32Array([0, 1, 2, 3, 4, 5]) }]
    } });
  }

  QUnit.test("picks follow a replacement and its annotation before the next frame", function(assert) {
    var v = mount();
    v.dom_element.style.width = v.dom_element.style.height = "256px";
    // The renderer stub does not update matrices like r69 does on the first draw.
    v.addEventListener("draw", function(event) {
      event.camera.updateMatrixWorld();
      event.scene.updateMatrixWorld();
    });
    v.render();
    function pick(x, y) {
      // Default 30 degree field of view, looking down -Z from 500.
      var scale = 128 / (500 * Math.tan(Math.PI / 12));
      return v.pick(128 + x * scale, 128 - y * scale);
    }
    loadSurface(v, "scan", -50, true);
    frames[0](10);
    assert.strictEqual(pick(-53.75, 0.2).index, 0);
    loadSurface(v, "scan", 50, true);
    assert.strictEqual(pick(-53.75, 0.2), null);
    var hit = pick(46.25, 0.2);
    assert.strictEqual(hit && hit.object, v.pickByVertex(0).object, "new left hemisphere");
    assert.strictEqual(hit && hit.index, 0);
    v.annotations.add(0, "replacement");
    v.separateHalves(10);
    hit = pick(36, 0);
    assert.strictEqual(hit && hit.object, v.annotations.get(0).marker);
    assert.deepEqual(hit && hit.point.toArray(), [46, 0, 0], "annotation retains its source coordinates");
    v.zoom = 2;
    assert.strictEqual(pick(72, 0).object, hit.object, "pending zoom");
    v.setCameraPosition(10, 0, 500);
    assert.strictEqual(pick(26, 0).object, hit.object, "pending camera move");
    v.dispose();
    assert.strictEqual(pick(36, 0), null);
  });

  QUnit.test("an invalid model reply keeps the displayed surface, overlays and annotations intact", function(assert) {
    var v = mount();
    loadSurface(v, "scan", 10, false);
    var old = v.model_data.get("scan"), shown = v.model.children[0];
    v.annotations.add(0, "first");
    var note = v.annotations.get(0);
    v.loadIntensityDataFromURL("pending.txt");
    var overlay = requests[requests.length - 1], errors = [], displays = 0;
    v.addEventListener("error", function(event) { errors.push(event.message); });
    v.addEventListener("displaymodel", function() { displays++; });
    function reply(changes) {
      v.loadModelFromURL("private.obj", { name: "scan", complete: function() { displays++; } });
      respond(requests[requests.length - 1]);
      workers[workers.length - 1].onmessage({ data: Object.assign({
        vertices: Float32Array.of(0,0,0, 1,0,0, 0,1,0),
        shapes: [{ indices: Uint32Array.of(0,1,2) }]
      }, changes) });
    }
    var invalid = [
      { normals: new Float32Array(6) },
      { shapes: [{ indices: [0,1,2], cornerNormals: new Float32Array(3) }] },
      { shapes: [{ indices: [0,1,2], cornerNormals: new Float32Array(9).fill(NaN) }] },
      { shapes: [] },
      { shapes: [null] },
      { shapes: [{ indices: [] }] },
      { vertices: new Float32Array(8) },
      { vertices: [1e100,0,0, 1,0,0, 0,1,0] },
      { shapes: [{ indices: Uint32Array.of(0,1,2) }, { indices: Uint32Array.of(0,1,3) }] },
      { shapes: [{ indices: [0,1,1.5] }] },
      { shapes: [{ indices: [0,1] }] },
      { type: "line", shapes: [{ indices: [0,1,2] }] },
      { vertices: Float32Array.of(0,0,0, 1,0,0, 0,NaN,0) },
      { colors: new Float32Array(8) },
      { shapes: [{ indices: [0,1,2], color: [1,0] }] }
    ];
    invalid.forEach(reply);
    assert.strictEqual(errors.length, invalid.length, "one error per rejected model");
    assert.ok(errors.every(function(message) { return !message.includes("private"); }));
    assert.strictEqual(displays, 0);
    assert.strictEqual(v.model_data.get("scan"), old);
    assert.strictEqual(v.model.children[0], shown);
    assert.strictEqual(v.annotations.get(0), note);
    assert.notOk(overlay.aborted);
    var normals = Float32Array.of(0,0,1, 0,0,1, 0,0,1);
    var solid = [1,0,0,1];
    reply({ normals: normals, colors: solid, shapes: [{ indices: [] }, { indices: [0,1,2] }] });
    assert.strictEqual(v.model.children.length, 1, "the empty default group adds no shape");
    assert.deepEqual(v.model_data.get("scan").size, { x: 1, y: 1, z: 0 });
    assert.deepEqual(Array.from(v.model.children[0].geometry.attributes.color.array), [solid,solid,solid].flat());
    assert.deepEqual(v.model.children[0].geometry.attributes.normal.array, normals);
    assert.strictEqual(displays, 2, "valid retry displayed and completed once");
    assert.ok(overlay.aborted);
    assert.strictEqual(note.marker, null);
  });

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

  QUnit.test("recentered groups preserve shared vertices in both local frames", function(assert) {
    var v = mount();
    var groups = loadSharedGroups(v);
    assert.strictEqual(workers[1].url, "local/workers/deindex.worker.js");
    assert.notStrictEqual(groups[0].indices.buffer, groups[1].indices.buffer, "the worker can transfer both groups back");
    assert.strictEqual(v.model.children.length, 2);
    v.model.children.forEach(function(shape) {
      var point = new THREE.Vector3().fromArray(shape.geometry.attributes.position.array, 0);
      assert.deepEqual(point.add(shape.position).toArray(), [1,0,0], "same original vertex after recentering");
    });
    v.findUserDataCentroid(v.model);
    assert.deepEqual(v.model.userData.model_center.toArray(), [5,-1,0], "model bounds include both groups after expansion");
  });

  QUnit.test("a truncated expansion cannot retire a working model", function(assert) {
    var v = mount();
    loadSurface(v, "scan", 20, false);
    var original = v.model_data.get("scan"), errors = 0;
    v.addEventListener("error", function() { errors++; });
    BrainBrowser.WEBGL_UINT_INDEX_ENABLED = false;
    function reply(length, shifted) {
      v.loadModelFromURL("scan.obj", { name: "scan" });
      respond(requests[requests.length - 1]);
      var triangle = Float32Array.of(0,0,0, 1,0,0, 0,1,0);
      var normals = Float32Array.of(0,0,1, 0,0,1, 0,0,1);
      var shape = { indices: Uint32Array.of(0,1,2) };
      workers[workers.length - 1].onmessage({ data: {
        vertices: triangle, normals: normals, shapes: [shape]
      } });
      var expand = workers[workers.length - 1];
      shape.centroid = { x: 0.5, y: 0.5, z: 0 };
      shape.unindexed = { position: triangle.slice(), normal: normals.slice(0, length), color: new Float32Array(12) };
      if (shifted) shape.unindexed.position[0] = 12;
      expand.onmessage({ data: Object.assign(expand.message, { deindexed: true }) });
    }
    reply(6);
    reply(9, true);
    assert.strictEqual(errors, 2);
    assert.strictEqual(v.model_data.get("scan"), original);
    reply(9);
    assert.notStrictEqual(v.model_data.get("scan"), original);
    assert.strictEqual(v.model.children[0].geometry.attributes.normal.array.length, 9);
  });

  QUnit.test("expanded replies must preserve the parsed normals, groups and vertex IDs", function(assert) {
    var v = mount();
    loadSurface(v, "scan", 20, false);
    intensity(v)(0.75);
    var layer = v.model_data.getDefaultIntensityData();
    var old = v.model.children[0], errors = 0;
    v.addEventListener("error", function() { errors++; });
    BrainBrowser.WEBGL_UINT_INDEX_ENABLED = false;
    function reply(change) {
      v.loadModelFromURL("scan.obj", { name: "scan", recenter: true });
      respond(requests[requests.length - 1]);
      var mesh = {
        vertices: Float32Array.of(0,0,0, 1,0,0, 0,1,0, 0,0,1),
        normals: Float32Array.of(1,0,0, 0,1,0, 0,0,1, -1,0,0),
        shapes: [{ indices: Uint32Array.of(2,0,1) }, { indices: Uint32Array.of(0,3,1) }]
      };
      workers[workers.length - 1].onmessage({ data: mesh });
      var worker = workers[workers.length - 1];
      var result = structuredClone(worker.message);
      result.deindexed = true;
      result.shapes[0].unindexed = {
        position: Float32Array.of(0,1,0, 0,0,0, 1,0,0),
        normal: Float32Array.of(0,0,1, 1,0,0, 0,1,0),
        color: new Float32Array(12)
      };
      result.shapes[1].unindexed = {
        position: Float32Array.of(0,0,0, 0,0,1, 1,0,0),
        normal: Float32Array.of(1,0,0, -1,0,0, 0,1,0),
        color: new Float32Array(12)
      };
      if (change) change(result);
      worker.onmessage({ data: result });
    }
    [
      function(result) {
        delete result.normals;
        result.shapes.forEach(function(shape) { delete shape.unindexed.normal; });
      },
      function(result) { result.shapes.pop(); },
      function(result) { result.shapes[1].indices = new Uint32Array(); },
      function(result) { result.shapes[1].unindexed.normal[3] = 1; }
    ].forEach(function(change, index) {
      reply(change);
      assert.strictEqual(errors, index + 1, "reject a malformed replacement");
      assert.strictEqual(v.model_data.getDefaultIntensityData(), layer);
      assert.strictEqual(v.pickByVertex(1).object, old);
    });
    reply();
    var hit = v.pickByVertex(3);
    assert.strictEqual(hit.object, v.model.children[1]);
    assert.deepEqual(hit.point.toArray(), [0,0,1]);
    assert.deepEqual(hit.object.geometry.attributes.normal.array, Float32Array.of(1,0,0, -1,0,0, 0,1,0));
  });

  QUnit.test("model replacement and cleanup also work without the annotations module", function(assert) {
    var annotations = surface.modules.annotations;
    var v;
    try {
      delete surface.modules.annotations;
      v = mount();
    } finally {
      surface.modules.annotations = annotations;
    }
    assert.strictEqual(v.annotations, undefined);
    loadSurface(v, "scan", 0, false);
    loadSurface(v, "scan", 20, true);
    v.separateHalves(4, { model_name: "scan" });
    assert.strictEqual(v.model.children.length, 2);
    assert.strictEqual(v.model_data.get("scan").vertices[0], 16);
    v.clearScreen();
    assert.strictEqual(v.model.children.length, 0);
    assert.strictEqual(v.model_data.count(), 0);
  });

  QUnit.test("a late model cannot replace a newer mesh with the same name", function(assert) {
    var v = mount();
    var shown = [];
    v.addEventListener("displaymodel", function(event) { shown.push(event.model_data.name); });
    v.loadModelFromURL("old.obj", { name: "scan" });
    v.loadModelFromURL("slow.obj", { name: "scan" });
    respond(requests[1]);
    var late = workers[0].onmessage;
    v.loadModelFromURL("unknown.obj");
    respond(requests[2]);
    loadSurface(v, "scan", 50, false);
    assert.ok(requests[0].aborted, "superseded download stopped");
    assert.strictEqual(workers[0].stops, 1, "superseded parser stopped");
    assert.strictEqual(workers[1].stops, 0, "an embedded name is unknown until parsing");
    var old = { name: "scan", vertices: new Float32Array(9), shapes: [{ indices: Uint32Array.of(0,1,2) }] };
    late({ data: old });
    workers[1].onmessage({ data: old });
    assert.deepEqual(shown, ["scan"]);
    assert.strictEqual(v.model_data.get("scan").vertices[0], 46);
  });

  QUnit.test("hemisphere names and motion belong to the requested model", function(assert) {
    var v = mount();
    function positions() { return v.model.children.map(function(shape) { return shape.position.x; }); }
    loadSurface(v, "whole", 0, false);
    loadSurface(v, "first", 50, true);
    loadSurface(v, "second", 100, true);
    assert.deepEqual(v.model.children.map(function(shape) { return shape.name; }),
      ["whole_1", "left", "right", "left", "right"]);
    v.separateHalves(5, { model_name: "second" });
    assert.deepEqual(positions(), [0, 47, 53, 92, 108]);
    ["medial", "lateral"].forEach(function(view) {
      v.setView(view, "second");
      assert.deepEqual(positions(), [0, 47, 53, -3, 203], view);
      assert.deepEqual(v.model.children.map(function(shape) { return shape.rotation.z; }),
        [0, 0, 0, -Math.PI / 2, Math.PI / 2]);
    });
  });

  QUnit.test("notes follow the chosen hemisphere without changing their source coordinates", function(assert) {
    var v = mount();
    loadSurface(v, "first", 50, true);
    loadSurface(v, "second", 100, true);
    var first = { model_name: "first" }, second = { model_name: "second" };
    v.annotations.add(0, "stationary", first);
    v.annotations.add(0, "left", second);
    v.separateHalves(7, second);
    v.annotations.add(3, "right", second);
    var left = v.annotations.get(0, second), right = v.annotations.get(3, second);
    function check(note) {
      var owner = v.pickByVertex(note.vertex, second).object;
      var source = owner.userData.original_data.vertices;
      var original = new THREE.Vector3().fromArray(source, note.vertex * 3);
      assert.deepEqual(note.position.toArray(), original.toArray(), "the source point stays put");
      assert.strictEqual(note.marker.userData.model_name, "second");
      var point = new THREE.Vector3().fromArray(owner.geometry.attributes.position.array, note.vertex * 3);
      owner.updateMatrix();
      assert.ok(point.applyMatrix4(owner.matrix).distanceTo(note.marker.position) < 1e-5,
        "the displayed dot stays on the correct surface vertex");
    }
    check(left);
    check(right);
    assert.deepEqual(v.annotations.get(0, first).marker.position.toArray(), [46, 0, 0]);
    v.setView("medial", "second");
    check(left);
    function displayedPoint() {
      v.model.parent.updateMatrixWorld(true);
      return new THREE.Vector3().setFromMatrixPosition(left.marker.matrixWorld);
    }
    var before = displayedPoint();
    v.changeCenterRotation({ x: 3, y: 2, z: 1 });
    assert.ok(displayedPoint().distanceTo(before) < 1e-5, "changing pivot preserves the visible point");
    check(left);
    check(right);
    v.resetView();
    check(left);
    check(right);
  });

  QUnit.test("invalid note anchors cannot create an origin marker or alias a valid note", function(assert) {
    var v = mount();
    loadSurface(v, "scan", 10, false);
    var notes = v.annotations;
    notes.add("0", "valid");
    var first = notes.get(0);
    assert.strictEqual(first.vertex, 0);
    [-1, 0.5, 6, NaN, null, "", "0x0", false].forEach(function(vertex) {
      notes.add(vertex, "invalid");
      assert.strictEqual(notes.get(vertex), null);
    });
    notes.add(0, "missing", { model_name: "absent" });
    var malformed = { model_name: "bad" };
    v.model_data.add("bad", { vertices: [0, NaN, 1, 2, 3] });
    notes.add(0, "nonfinite", malformed);
    notes.add(1, "incomplete", malformed);
    assert.strictEqual(notes.get(0, malformed), null);
    assert.strictEqual(notes.get(1, malformed), null);
    assert.strictEqual(notes.get(0), first);
    assert.strictEqual(v.model.children.length, 2);
    v.dispose();
    notes.add(1, "late", { model_name: "scan" });
    assert.strictEqual(notes.get(1), null);
  });

  QUnit.test("changing the active note and deleting during iteration leaves one live marker", function(assert) {
    var v = mount();
    loadSurface(v, "scan", 0, false);
    var notes = v.annotations;
    var quiet = { activate: false };
    notes.add(0, "first");
    notes.add(1, "second", quiet);
    var first = notes.get(0, quiet), second = notes.get(1, quiet);
    assert.strictEqual(first.marker.material.color.getHex(), 0x00ff00);
    assert.strictEqual(second.marker.material.color.getHex(), 0xff0000);
    notes.activate(1);
    notes.activate(2);
    notes.activate(0, { model_name: "missing" });
    assert.strictEqual(first.marker.material.color.getHex(), 0xff0000);
    assert.strictEqual(second.marker.material.color.getHex(), 0x00ff00);
    var visited = [];
    notes.forEach(function(note) {
      visited.push(note.vertex);
      notes.remove(1);
      notes.add(0, "edited");
    });
    assert.deepEqual(visited, [0]);
    assert.strictEqual(first.marker, null);
    assert.strictEqual(second.marker, null);
    assert.strictEqual(notes.get(0).data, "edited");
    assert.strictEqual(v.model.children.length, 2);
  });

  QUnit.test("clearing notes releases retained handles and keeps edits made during disposal", function(assert) {
    var v = mount();
    loadSurface(v, "scan", 0, false);
    var notes = v.annotations;
    notes.add(0, "before");
    var first = notes.get(0);
    first.marker.geometry.addEventListener("dispose", function() { notes.add(0, "newer"); });
    notes.add(0, "older");
    var last = notes.get(0);
    assert.strictEqual(last.data, "newer");
    assert.strictEqual(v.model.children.length, 2, "there is one surface and one marker");
    var retained = last.marker;
    v.clearScreen();
    assert.strictEqual(last.marker, null);
    assert.strictEqual(retained.userData.annotation_info, undefined);
    assert.strictEqual(notes.get(0), null);
    assert.strictEqual(v.model.children.length, 0);
  });

  QUnit.test("model names that coincide with object properties remain local to each viewer", function(assert) {
    var a = mount(), b = mount();
    var options = { model_name: "constructor" };
    loadSurface(a, options.model_name, 0, false);
    loadSurface(b, options.model_name, 10, false);
    a.annotations.add(2, "a", options);
    b.annotations.add(2, "b", options);
    assert.strictEqual(a.annotations.get(2, options).data, "a");
    a.annotations.reset();
    assert.strictEqual(a.model.children.length, 1);
    assert.strictEqual(b.annotations.get(2, options).data, "b");
    b.model_data.clear();
    assert.strictEqual(b.annotations.get(2, options), null);
    assert.strictEqual(b.model.children.length, 1);
  });

  QUnit.test("reloading a model name retires its shapes, wires and notes together", function(assert) {
    var v = mount();
    var options = { model_name: "scan" };
    var released = 0;
    loadSurface(v, "scan", 0, true);
    var left = v.model.children[0], right = v.model.children[1];
    v.setWireframe(true);
    workers[1].onmessage({ data: { indices: new Uint32Array([0, 1, 1, 2, 2, 0]) } });
    var late = workers[2].onmessage;
    v.annotations.add(0, "old", options);
    var marker = v.annotations.get(0, options).marker;
    [left, right, left.children[0], marker].forEach(function(shape) {
      shape.geometry.addEventListener("dispose", function() { released++; });
      shape.material.addEventListener("dispose", function() { released++; });
    });
    loadSurface(v, "other", 100, false);
    v.annotations.add(0, "other", { model_name: "other" });
    loadSurface(v, "scan", 50, false);
    assert.strictEqual(workers[2].stops, 1, "pending wireframe cancelled");
    late({ data: { indices: new Uint32Array([3, 4]) } });
    assert.strictEqual(right.children.length, 0, "late wireframe ignored");
    assert.strictEqual(released, 8);
    assert.strictEqual(v.model.children.length, 3, "other mesh, its note and the replacement");
    assert.strictEqual(v.annotations.get(0, options), null);
    assert.strictEqual(v.annotations.get(0, { model_name: "other" }).data, "other");
    var pick = v.pickByVertex(0, options);
    assert.strictEqual(pick.point.x, 46);
    assert.strictEqual(pick.object.userData.original_data.vertices[0], 46);
    v.annotations.add(0, "new");
    assert.strictEqual(v.annotations.get(0).position.x, 46, "default annotation follows the default model");
    assert.strictEqual(v.annotations.get(0, { model_name: "other" }).data, "other");
    v.dispose();
    assert.strictEqual(released, 8, "released only once");
  });

  QUnit.test("clearing from a disposal callback cancels the incoming model", function(assert) {
    var v = mount();
    loadSurface(v, "scan", 0, true);
    v.model.children[0].geometry.addEventListener("dispose", function() { v.clearScreen(); });
    v.addEventListener("displaymodel", function() { assert.ok(false, "stale display event"); });
    loadSurface(v, "scan", 50, false);
    assert.strictEqual(v.model_data.count(), 0);
    assert.strictEqual(v.model.children.length, 0);
  });

  QUnit.test("only a successful surface replacement cancels its pending overlays", function(assert) {
    var v = mount();
    var errors = [], loaded = [];
    v.addEventListener("error", function(event) { errors.push(event.message); });
    v.addEventListener("loadintensitydata", function(event) { loaded.push(event.model_data.name); });
    loadSurface(v, "scan", 0, false);
    loadSurface(v, "other", 100, false);
    v.loadIntensityDataFromURL("pending.txt", { model_name: "scan" });
    var pending = requests[2];
    v.loadIntensityDataFromURL("default.txt");
    respond(requests[3]);
    var parser = workers[2], late = parser.onmessage;
    v.loadIntensityDataFromURL("other.txt", { model_name: "other" });
    respond(requests[4]);
    var other = workers[3];

    v.loadModelFromURL("bad.obj", { name: "scan" });
    respond(requests[5]);
    workers[4].onmessage({ data: { error: true, error_message: "bad mesh" } });
    assert.strictEqual(errors.length, 1);
    assert.notOk(pending.aborted, "a failed reload leaves the displayed surface usable");
    assert.strictEqual(parser.stops, 0);

    loadSurface(v, "scan", 50, false);
    assert.ok(pending.aborted, "old overlay transfer aborted");
    assert.strictEqual(parser.stops, 1, "old overlay parser terminated");
    late({ data: { error: true, error_message: "stale overlay" } });
    assert.strictEqual(errors.length, 1, "late worker errors suppressed");
    assert.strictEqual(other.stops, 0, "unrelated overlay parser still active");
    other.onmessage({ data: { values: new Float32Array(6), min: 0, max: 1 } });
    assert.deepEqual(loaded, ["other"]);
    assert.strictEqual(v.model_data.get("other").intensity_data.length, 1);
    assert.strictEqual(v.model_data.get("scan").intensity_data.length, 0);
  });

  QUnit.test("throwing host listeners cannot strand the rest of the scene", function(assert) {
    var v = mount();
    var released = 0;
    var borrowed = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial());
    loadSurface(v, "scan", 0, true);
    v.model.children.forEach(function(shape) {
      shape.geometry.addEventListener("dispose", function() { released++; });
      shape.material.addEventListener("dispose", function() { released++; });
    });
    v.model.children[0].geometry.addEventListener("dispose", function() { throw new Error("host listener"); });
    v.model.children[1].addEventListener("removed", function() { throw new Error("host listener"); });
    borrowed.geometry.addEventListener("dispose", function() { assert.ok(false, "borrowed geometry"); });
    v.model.add(borrowed);
    v.dispose();
    assert.strictEqual(released, 4);
    assert.strictEqual(v.model.children.length, 0);
  });

  QUnit.test("grids, axes and lines release their own resources on clear", function(assert) {
    var v = mount(), released = 0;
    var axes = v.drawAxes(5, { center: new THREE.Vector3(1, 2, 3), complete: true, x_color: 0 });
    assert.strictEqual(axes.children.length, 6);
    assert.strictEqual(axes.children[0].material.color.getHex(), 0);
    assert.deepEqual(axes.children[1].geometry.vertices[1].toArray(), [-4, 2, 3]);
    assert.ok(axes.children[1].material instanceof THREE.LineDashedMaterial);
    assert.deepEqual(axes.children[1].geometry.lineDistances, [0, 5]);
    var start = new THREE.Vector3(1, 2, 3);
    var line = v.drawLine(start, new THREE.Vector3(4, 6, 3));
    start.x = 100;
    assert.strictEqual(line.geometry.vertices[0].x, 1);
    var grid = v.drawGrid(2, 1, { x: 4, name: "axial", euler_rotation: new THREE.Euler(Math.PI / 2, 0, 0) });
    assert.strictEqual(grid.position.x, 4);
    assert.strictEqual(grid.geometry.vertices.length, 20);
    var color = new THREE.Color(0x123456);
    assert.throws(function() { v.drawGrid(2, NaN); }, RangeError);
    assert.throws(function() { v.gridHelper(1, -1, -2, 2, color, 2, -2, 1, -1, color, 0); }, RangeError);
    var custom = v.gridHelper(-1, 1, -2, 2, color, -2, 2, 1, -1, color, 1);
    v.model.add(custom);
    assert.strictEqual(custom.geometry.vertices.length, 16);
    custom.setColors(0xff0000, 0x0000ff);
    assert.strictEqual(custom.geometry.colors[0].getHex(), 0xff0000);
    assert.strictEqual(custom.geometry.colors[6].getHex(), 0x0000ff);
    assert.strictEqual(color.getHex(), 0x123456, "the caller's shared colour is unchanged");
    v.model.traverse(function(shape) {
      if (!shape.geometry) return;
      shape.geometry.addEventListener("dispose", function() { released++; });
      shape.material.addEventListener("dispose", function() { released++; });
    });
    v.clearScreen();
    v.dispose();
    assert.strictEqual(released, 18, "nine geometries and materials released once");
    v.drawAxes(10);
    v.drawGrid(10, 1);
    v.drawLine(start, start);
    v.drawDot(0, 0, 0);
    assert.strictEqual(v.model.children.length, 0, "late helpers cannot repopulate a disposed scene");
  });

  QUnit.test("centering follows source geometry across helpers, reset and replacement", function(assert) {
    var v = mount();
    v.drawGrid(100, 10);
    var helper = v.drawAxes();
    assert.ok(helper.children[0].geometry.vertices[1].x > 0, "axes work before a model loads");
    v.removeShape(helper);
    v.modelCentric();
    assert.notOk(v.model.userData.model_center, "helpers alone have no anatomical center");
    loadSurface(v, "scan", 50, true);
    var axes = v.drawAxes();
    assert.strictEqual(axes.children[0].geometry.vertices[1].x, 4.8);
    var left = v.model.children[1];
    v.modelCentric();
    v.modelCentric();
    assert.deepEqual(v.model.userData.model_center.toArray(), [50, 0.5, 0]);
    assert.deepEqual(left.position.toArray(), [-3, 0, 0], "centering twice does not move the mesh again");
    v.annotations.add(0, "vertex");
    var marker = v.annotations.get(0).marker;
    assert.deepEqual(marker.position.toArray(), [-4, -0.5, 0]);
    v.resetView();
    assert.deepEqual(left.position.toArray(), [-3, 0, 0], "reset keeps annotations aligned");
    loadSurface(v, "scan", 75, false);
    var mesh = v.model.children[2];
    assert.strictEqual(mesh.position.x + v.model.parent.position.x, 0, "replacement uses the active pivot");
    v.modelCentric();
    assert.deepEqual(v.model.userData.model_center.toArray(), [75, 0.5, 0]);
    assert.deepEqual(mesh.position.toArray(), [-75, -0.5, 0]);
    v.clearScreen();
    assert.deepEqual(v.model.parent.position.toArray(), [0, 0, 0], "the next surface starts unshifted");
  });

  QUnit.test("restoring zoom after a screenshot restores both exports and the canvas", function(assert) {
    var v = mount(), draws = 0, events = 0, zooms = [];
    v.addEventListener("zoom", function(event) { zooms.push(event.zoom); });
    v.addEventListener("draw", function(event) {
      events++;
      var ctx = event.renderer.domElement.getContext("2d");
      event.renderer.render = function(scene, camera) {
        draws++;
        ctx.fillStyle = camera.position.z === 250 ? "red" : "blue";
        ctx.fillRect(0, 0, 1, 1);
      };
    });
    v.render();
    v.updateViewport();
    frames[0](10);
    var original = v.canvasDataURL();
    assert.strictEqual(draws, 1, "an unchanged canvas is reused");

    v.zoom = 2;
    var close = v.canvasDataURL();
    assert.notStrictEqual(close, original, "export draws the pending zoom");
    v.zoom = 1;
    assert.strictEqual(v.canvasDataURL(), original, "a second export sees the restored zoom");
    assert.strictEqual(events, 2, "exports do not notify draw listeners");

    v.zoom = 2;
    assert.strictEqual(v.canvasDataURL(), close);
    v.zoom = 1;
    frames[1](20);
    assert.strictEqual(v.dom_element.firstChild.toDataURL(), original, "animation restores the displayed view too");
    assert.deepEqual(zooms, [1], "temporary zooms do not publish frame events");
    assert.strictEqual(v.getCameraPosition().z, 500);
  });

  QUnit.test("a screenshot captures pending edits and effect failures cannot strand the renderer", function(assert) {
    var v = mount(), created = 0, disposed = 0, released = 0, lost = 0;
    THREE.TestEffect = function(renderer) {
      created++;
      var canvas = renderer.domElement;
      var context = canvas.getContext("2d");
      renderer.dispose = function() { released++; };
      renderer.getContext = function() {
        return { getExtension: function() { return { loseContext: function() { lost++; } }; } };
      };
      this.setSize = function() {};
      this.render = function() {
        context.fillStyle = v.model.children.length ? "red" : "blue";
        context.fillRect(0, 0, canvas.width, canvas.height);
      };
      this.dispose = function() { disposed++; throw new Error("effect teardown"); };
    };
    try {
      v.render();
      v.addEffect("TestEffect");
      v.setEffect("TestEffect");
      v.addEffect("TestEffect");
      var empty = v.canvasDataURL();
      v.drawAxes(10);
      var axes = v.canvasDataURL();
      assert.ok(axes.startsWith("data:image/png"));
      assert.notStrictEqual(axes, empty, "export sees the new axes before the next animation frame");
      v.clearScreen();
      assert.strictEqual(v.canvasDataURL(), empty, "export also sees a pending clear");
      assert.strictEqual(Object.keys(frames).length, 1);
      v.dispose();
      v.dispose();
      v.addEffect("TestEffect");
      v.setEffect("TestEffect");
      v.updateViewport();
      assert.strictEqual(disposed, created, "all registered effects released once");
      assert.strictEqual(released, 1);
      assert.strictEqual(lost, 1);
      assert.strictEqual(Object.keys(frames).length, 0);
    } finally {
      delete THREE.TestEffect;
    }
  });

  function coloredModel(viewer, name, value) {
    BrainBrowser.WEBGL_UINT_INDEX_ENABLED = true;
    viewer.loadModelFromURL("scan.obj", { name: name });
    respond(requests[requests.length - 1]);
    workers[workers.length - 1].onmessage({ data: {
      vertices: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
      shapes: [{ name: "cortex", indices: new Uint32Array([0, 1, 2]) }]
    } });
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
    respond(requests[requests.length - 1]);
    var reply = workers[workers.length - 1].onmessage;
    return function(value, colors) {
      reply({ data: { min: 0, max: 1, values: new Float32Array(count).fill(value), colors: colors } });
    };
  }

  function labelTable(viewer, name) {
    viewer.loadIntensityDataFromURL("patch.label.gii", { format: "gifti", model_name: name });
    respond(requests[requests.length - 1]);
    var reply = workers[workers.length - 1].onmessage;
    return function(color) {
      reply({ data: { is_label: true, values: new Int32Array(6).fill(7), min: 7, max: 7,
        colors: "0 0 0 1 1\n7 " + color + "\n42 0 0 0 1" } });
    };
  }

  QUnit.test("a label table cannot finish another model's pending scalar load", async function(assert) {
    var v = mount(), paints = 0;
    loadSurface(v, "thickness", 0, false);
    loadSurface(v, "labels", 50, false);
    v.loadColorMapFromURL("ramp.txt");
    var ramp = requests[requests.length - 1];
    intensity(v, { model_name: "thickness", complete: function() { paints++; } })(0.75);
    labelTable(v, "labels")("1 0 0 1");
    await nextTurn();
    assert.strictEqual(paints, 0, "the label table is local");
    respond(ramp, "0 0 0\n1 1 1");
    await nextTurn();
    assert.strictEqual(paints, 1, "the earlier scalar request can still complete");
    assert.deepEqual(Array.from(v.model.children[1].geometry.attributes.color.array.slice(0, 4)), [1,0,0,1]);
  });

  QUnit.test("embedded label tables keep their own IDs when models share a viewer", async function(assert) {
    var v = mount();
    loadSurface(v, "thickness", 0, false);
    loadSurface(v, "left", 50, false);
    loadSurface(v, "right", 100, false);
    v.color_map = BrainBrowser.createColorMap("0 0 0\n1 1 1");
    intensity(v, { model_name: "thickness" })(0.75);
    function firstVertex(index) {
      return Array.from(v.model.children[index].geometry.attributes.color.array.slice(0, 4));
    }
    var left = labelTable(v, "left"), right = labelTable(v, "right");
    right("1 0 0 1");
    left("0 1 0 0.5");
    await nextTurn();
    assert.deepEqual(firstVertex(0), [1,1,1,1], "a continuous measurement keeps its original ramp");
    assert.deepEqual(firstVertex(1), [0,1,0,0.5], "the late reply retains its table");
    assert.deepEqual(firstVertex(2), [1,0,0,1], "same ID, different table");
    assert.strictEqual(v.color_map.colorFromValue(7, { hex: true }), "ff0000", "newest request stays active");
    var legend = v.color_map.createElement(7, 7).getContext("2d");
    assert.deepEqual(Array.from(legend.getImageData(128, 5, 1, 1).data), [255,0,0,255], "constant legend");
    assert.strictEqual(v.color_map.colorFromValue(0, { flip: true, hex: true }), "000000", "reverse defined keys");
    // An explicit replacement is still a viewer-wide choice.
    v.loadColorMapFromURL("ramp.txt");
    respond(requests[requests.length - 1], "1 0 1\n1 0 1");
    await nextTurn();
    assert.deepEqual(firstVertex(1), [1,0,1,1]);
    assert.deepEqual(firstVertex(2), [1,0,1,1]);
  });

  QUnit.test("a local label file stays with its registered model across edits", async function(assert) {
    var v = mount(), paints = [];
    v.model_data.add("first", { vertices: new Float32Array(9) });
    v.model_data.add("second", { vertices: new Float32Array(9) });
    v.addEventListener("updatecolors", function(event) { paints.push(event.model_data.name); });
    var palette = new Promise(function(resolve) { v.addEventListener("loadcolormap", resolve); });
    v.loadColorMapFromFile({ files: [new File(["1 0 0\n0 1 0"], "colors.txt")] });
    await palette;
    var Worker = window.Worker;
    var started = new Promise(function(resolve) {
      window.Worker = function(url) {
        var worker = new Worker(url);
        resolve(worker);
        return worker;
      };
    });
    v.loadIntensityDataFromFile({ files: [new File(["0 1 0"], "labels.txt")] }, { model_name: "second" });
    var worker = await started;
    assert.strictEqual(worker.message.data, "0 1 0");
    worker.onmessage({ data: { min: 0, max: 1, values: new Uint8Array([0, 1, 0]) } });
    await nextTurn();
    var labels = v.model_data.getDefaultIntensityData("second");
    assert.strictEqual(labels.name, "labels.txt");
    v.setIntensity(0, 1);
    v.setIntensity(1, 256);
    v.setIntensity(2, 1.75);
    await nextTurn();
    assert.deepEqual(Array.from(labels.values), [1, 1, 0], "integer labels cannot wrap or truncate");
    assert.deepEqual(paints, ["second", "second"]);
  });

  QUnit.test("numeric model names retain load order and edits report the stored sample", async function(assert) {
    var v = mount(), changed = [], calls = [];
    loadSurface(v, "12", 0, false);
    loadSurface(v, "3", 50, false);
    var first = v.model_data.get("12"), second = v.model_data.get("3");
    assert.strictEqual(v.model_data.get(), first);
    v.color_map = BrainBrowser.createColorMap("0 0 0\n1 1 1");
    intensity(v, { model_name: "12" })(0);
    intensity(v, { model_name: "3" })(1);
    await nextTurn();
    var data = first.intensity_data[0];
    v.addEventListener("updateintensitydata", function(event) { changed.push(event.value); });
    v.addEventListener("updatecolors", function(event) { calls.push(event.model_data.name); });
    v.setIntensity(0, 0.1);
    v.setIntensity(data, 0.5, 0.75);
    v.setIntensity(data, 0, Number.MAX_VALUE);
    v.setIntensityRange(0, 2);
    await nextTurn();
    assert.deepEqual(changed, [Math.fround(0.1)], "only a real vertex emits the value stored");
    assert.deepEqual(calls, ["12"]);
    assert.deepEqual([data.values[0], data.range_max], [Math.fround(0.1), 2]);
    assert.deepEqual([second.intensity_data[0].values[0], second.intensity_data[0].range_max], [1, 1]);
  });

  QUnit.test("retired overlays cannot edit or notify a replacement of the same name", async function(assert) {
    var v = mount(), calls = [];
    loadSurface(v, "scan", 0, false);
    v.color_map = BrainBrowser.createColorMap("0 0 0\n1 1 1");
    intensity(v)(0.25);
    var stale = v.model_data.getDefaultIntensityData();
    await nextTurn();
    [false, true].forEach(function(replace_model) {
      if (replace_model) loadSurface(v, "scan", 50, false);
      intensity(v)(0.75);
      v.setIntensity(stale, 0, 1, { complete: function() { calls.push("paint"); } });
      v.setIntensityRange(stale, -1, 2, { complete: function() { calls.push("range"); } });
      assert.deepEqual([stale.values[0], stale.range_min, stale.range_max], [replace_model ? 0.75 : 0.25, 0, 1]);
      stale = v.model_data.getDefaultIntensityData();
    });
    await nextTurn();
    assert.deepEqual(calls, []);
    v.clearScreen();
    v.setIntensity(0, 1);
    v.setIntensityRange(0, 1);
    v.blend("scan", 0.5);
    assert.strictEqual(v.model_data.count(), 0);
  });

  QUnit.test("unknown surfaces reject vertex data before starting a transfer", function(assert) {
    var v = mount(), errors = [];
    loadSurface(v, "scan", 0, false);
    var count = requests.length;
    v.addEventListener("error", function(event) { errors.push(event.message); });
    v.loadIntensityDataFromURL("private.txt", { model_name: "absent" });
    assert.strictEqual(v.model_data.getDefaultIntensityData("absent"), null);
    assert.strictEqual(requests.length, count);
    assert.strictEqual(errors.length, 1);
    assert.ok(!errors[0].includes("private"));
  });

  QUnit.test("late downloads and parsers cannot overwrite a successful replacement", async function(assert) {
    var v = mount(), names = [], events = [];
    loadSurface(v, "scan", 0, false);
    v.color_map = BrainBrowser.createColorMap("0 0 0\n1 1 1");
    v.addEventListener("loadintensitydata", function(event) { events.push(event.intensity_data.name); });
    function request(name) {
      return intensity(v, { name: name, complete: function() { names.push(name); } });
    }
    v.loadIntensityDataFromURL("slow.txt");
    var download = requests[requests.length - 1];
    var late = request("slow");
    request("first")(0);
    request("last")(1);
    var count = workers.length;
    respond(download);
    assert.strictEqual(workers.length, count, "a superseded download needs no parser");
    late(0.5);
    await nextTurn();
    assert.deepEqual(events, ["first", "last"]);
    assert.deepEqual(names, ["last"], "only the overlay actually drawn completed");
    assert.strictEqual(v.model_data.getDefaultIntensityData().values[0], 1);
  });

  QUnit.test("a palette listener can supersede the overlay supplying the palette", async function(assert) {
    var v = mount(), calls = [];
    loadSurface(v, "scan", 0, false);
    v.addEventListener("loadintensitydata", function(event) { calls.push(event.intensity_data.name); });
    v.addEventListener("loadcolormap", function() { intensity(v, { name: "replacement" })(1); });
    intensity(v, { name: "old", complete: function() { calls.push("stale"); } })(0, "1 0 0\n0 0 1");
    await nextTurn();
    assert.deepEqual(calls, ["replacement"]);
    assert.strictEqual(v.model_data.getDefaultIntensityData().name, "replacement");
    assert.strictEqual(v.model.children[0].geometry.attributes.color.array[2], 1);
  });

  QUnit.test("blend weights follow the requested overlay order when workers return backwards", async function(assert) {
    var v = mount(), calls = [];
    loadSurface(v, "scan", 0, false);
    v.color_map = BrainBrowser.createColorMap("1 0 0 0.5\n0 0 1 1");
    function request(name, blend) {
      return intensity(v, { name: name, blend: blend, complete: function() { calls.push(name); } });
    }
    var a = request("base", false);
    var b = request("first", true);
    var c = request("second", true);
    c(1); b(1); a(0);
    v.blend("scan", 0.25, 0.5);
    await nextTurn();
    var layers = v.model_data.get().intensity_data;
    assert.deepEqual(layers.map(function(layer) { return layer.name; }), ["base", "first", "second"]);
    assert.deepEqual(calls.sort(), ["base", "first", "second"]);
    var colors = v.model.children[0].geometry.attributes.color.array;
    assert.deepEqual(Array.from(colors.slice(0, 4)), [0.25, 0, 0.75, 0.875]);
  });

  QUnit.test("base replacement retains edits and callbacks on later blended layers", async function(assert) {
    var v = mount(), calls = [];
    loadSurface(v, "scan", 0, false);
    v.color_map = BrainBrowser.createColorMap("0 0 0\n1 1 1");
    intensity(v)(0);
    await nextTurn();
    function record(name) {
      return function() { calls.push(name); };
    }
    var base = intensity(v, { complete: record("base") });
    intensity(v, { blend: true, complete: record("later") })(0);
    var layers = v.model_data.get().intensity_data;
    v.setIntensity(layers[0], 0, 1, { complete: record("retired") });
    v.setIntensity(layers[1], 0, 1, { complete: record("edit") });
    v.setIntensityRange(layers[1], -1, 1, { complete: record("range") });
    base(0);
    await nextTurn();
    assert.deepEqual(calls.sort(), ["base", "edit", "later", "range"]);
    assert.strictEqual(layers[1].range_min, -1);
    assert.strictEqual(v.model.children[0].geometry.attributes.color.array[0], 0.5);
  });

  QUnit.test("fixed ranges follow request order even when a blend arrives first", async function(assert) {
    var v = mount();
    loadSurface(v, "scan", 0, false);
    v.setAttribute("fix_color_range", true);
    var base = intensity(v, { min: -10, max: 100 });
    intensity(v, { blend: true })(1);
    base(0);
    intensity(v, { blend: true })(0);
    var layers = v.model_data.get().intensity_data;
    assert.deepEqual(layers.map(function(layer) { return [layer.range_min, layer.range_max]; }),
      [[-10, 100], [-10, 100], [-10, 100]]);
    intensity(v, { min: -1, max: 2 })(1);
    assert.strictEqual(layers[0].range_max, 100, "replacement keeps the established fixed range");
  });

  QUnit.test("blended hemispheres use only their own active layers and weights", async function(assert) {
    var v = mount();
    loadSurface(v, "scan", 0, true);
    v.color_map = BrainBrowser.createColorMap("1 0 0\n0 0 1");
    var colors = v.model.children[0].geometry.attributes.color.array;
    intensity(v)(0);
    intensity(v, { blend: true, shape_name: "left" })(1);
    v.blend("scan", 0.25);
    await nextTurn();
    assert.deepEqual(Array.from(colors.slice(0, 4)), [0.25, 0, 0.75, 1]);
    assert.deepEqual(Array.from(colors.slice(12, 16)), [1, 0, 0, 1], "right keeps the global layer");
    intensity(v, { blend: true, shape_name: "right" })(1);
    v.blend("scan", 0, 0, 1);
    await nextTurn();
    assert.deepEqual(Array.from(colors.slice(0, 4)), [0.5, 0, 0.5, 1], "zero active weights split equally");
    assert.deepEqual(Array.from(colors.slice(12, 16)), [0, 0, 1, 1]);
    v.blend("scan", 0.125, 0.375, 0.5);
    await nextTurn();
    assert.deepEqual(Array.from(colors.slice(0, 4)), [0.25, 0, 0.75, 1], "normalise across active layers");
    assert.deepEqual(colors.slice(12, 16), new Float32Array([0.2, 0, 0.8, 1]));
    intensity(v, { shape_name: "right" })(1);
    intensity(v, { blend: true, shape_name: "right" })(0);
    await nextTurn();
    assert.deepEqual(Array.from(colors.slice(0, 4)), [0.25, 0, 0.75, 1], "left retains its pixels");
    assert.deepEqual(Array.from(colors.slice(12, 16)), [0.5, 0, 0.5, 1]);
  });

  QUnit.test("unloading overlays restores indexed group colours and retires pending work", async function(assert) {
    var v = mount();
    BrainBrowser.WEBGL_UINT_INDEX_ENABLED = true;
    v.loadModelFromURL("scan.obj");
    respond(requests[0]);
    workers[0].onmessage({ data: {
      vertices: Float32Array.of(-4,0,0, -2,0,0, -4,1,0, 2,0,0, 4,0,0, 4,1,0),
      shapes: [
        { indices: new Uint32Array(0) },
        { indices: Uint32Array.of(0,1,2), color: [1,1,0,1] },
        { indices: Uint32Array.of(5,4,3), color: [0,1,1,1, 1,0,1,1, 0,1,0,1] }
      ]
    } });
    v.color_map = BrainBrowser.createColorMap("1 0 0\n0 0 1");
    var colors = v.model.children[0].geometry.attributes.color.array;
    var original = colors.slice();
    v.annotations.add(0, "retain across overlay removal");
    var note = v.annotations.get(0);
    intensity(v)(1);
    await nextTurn();
    assert.notDeepEqual(colors, original);
    var layer = v.model_data.getDefaultIntensityData();
    var completions = 0;
    v.model_data.add("points", { vertices: new Float32Array(9) });
    intensity(v, { model_name: "points" })(1);
    v.setIntensity(layer, 0, 0, { complete: function() { completions++; } });
    var late = intensity(v), parser = workers[workers.length - 1];
    v.loadIntensityDataFromURL("pending.txt");
    var pending = requests[requests.length - 1];
    v.clearIntensityData();
    assert.ok(pending.aborted);
    assert.strictEqual(parser.stops, 1);
    late(1);
    v.setIntensity(layer, 0, 1);
    await nextTurn();
    assert.strictEqual(completions, 0, "discarded edits cannot notify the host");
    assert.strictEqual(v.model_data.getDefaultIntensityData(), null);
    assert.deepEqual(v.model_data.get("points").intensity_data, [], "vertex-only data also clears");
    assert.strictEqual(layer.values[0], 0, "stale edits are ignored");
    assert.strictEqual(v.annotations.get(0), note, "the annotation survives overlay removal");
    assert.strictEqual(note.marker.parent, v.model, "its marker stays in the scene");
    v.clearIntensityData();
    assert.deepEqual(colors, original, "uniform and per-corner palettes are restored");
    intensity(v)(0);
    await nextTurn();
    assert.deepEqual(Array.from(colors.slice(0, 4)), [1,0,0,1], "the next overlay can repaint");
    v.dispose();
    v.clearIntensityData();
    assert.strictEqual(v.model_data.count(), 0, "late unload leaves a disposed viewer empty");
  });

  QUnit.test("a shared vertex takes its own overlay colour in each group and wireframe", async function(assert) {
    var v = mount();
    var groups = loadSharedGroups(v);
    v.setWireframe(true);
    v.color_map = BrainBrowser.createColorMap("1 0 0\n0 0 1");
    var wires = groups.map(function(group, i) {
      var positions = workers[i + 2].message.positions;
      return {
        positions: new Float32Array([0,1,1,2,2,0].flatMap(function(vertex) {
          return Array.from(positions.subarray(vertex * 3, vertex * 3 + 3));
        })),
        colors: new Float32Array(24)
      };
    });
    workers[2].onmessage({ data: wires[0] });
    groups.forEach(function(group, i) {
      intensity(v, { shape_name: group.name, blend: i === 1 })(i);
    });
    await nextTurn();
    // The second worker still has the old colours when its overlay lands.
    v.setTransparency(0.2, { shape_name: "b" });
    workers[3].onmessage({ data: wires[1] });
    v.model.children.forEach(function(shape, i) {
      var rgba = i ? [0,0,1,1] : [1,0,0,1];
      var triangle = [rgba,rgba,rgba].flat();
      assert.deepEqual(Array.from(shape.geometry.attributes.color.array), triangle);
      assert.deepEqual(Array.from(shape.children[0].geometry.attributes.color.array), triangle.concat(triangle));
      assert.strictEqual(shape.children[0].material.opacity, i ? 0.2 : 1);
      assert.strictEqual(shape.children[0].material.transparent, i === 1);
    });
    v.clearIntensityData();
    v.model.children.forEach(function(shape, i) {
      var original = groups[i].unindexed.color;
      assert.deepEqual(shape.geometry.attributes.color.array, original);
      var edges = [0,1,1,2,2,0].flatMap(function(vertex) {
        return Array.from(original.subarray(vertex * 4, vertex * 4 + 4));
      });
      assert.deepEqual(Array.from(shape.children[0].geometry.attributes.color.array), edges);
    });
  });

  QUnit.test("axes do not interrupt transparency updates after replacing a surface", function(assert) {
    var v = mount();
    loadSurface(v, "scan", 0, true);
    v.drawAxes();
    loadSurface(v, "scan", 10, false);
    v.setTransparency(0.4);
    assert.strictEqual(v.pickByVertex(0).object.material.opacity, 0.4);
  });

  QUnit.test("late display controls for a retired shape leave replacement meshes alone", function(assert) {
    var v = mount();
    loadSurface(v, "scan", 0, false);
    var retired = { shape_name: v.model.children[0].name };
    loadSurface(v, "scan", 10, true);
    var left = v.model.children[0], right = v.model.children[1];
    var before = workers.length;
    v.updated = false;
    v.setTransparency(0.15, retired);
    v.setWireframe(true, retired);
    v.setTransparency(0.2, { shape_name: v.model.name });
    v.setWireframe(true, { shape_name: v.model.name });
    assert.strictEqual(left.material.opacity, 1);
    assert.strictEqual(right.material.opacity, 1);
    assert.strictEqual(workers.length, before, "no worker for the removed shape");
    assert.notOk(v.updated, "no spurious redraw");

    v.setTransparency(0.4, { shape_name: "left" });
    v.setWireframe(true, { shape_name: "left" });
    v.setWireframe(false, retired);
    assert.strictEqual(workers.length, before + 1);
    assert.strictEqual(left.material.opacity, 0.4);
    assert.strictEqual(right.material.opacity, 1);
    assert.ok(left.userData.wireframe_visible, "pending toggle belongs to the current shape");
    v.setTransparency(0.6);
    v.setWireframe(true, { keep_surface: true });
    assert.strictEqual(left.material.opacity, 0.6);
    assert.strictEqual(right.material.opacity, 0.6);
    assert.strictEqual(workers.length, before + 2, "omitting the selector still targets all shapes");
    v.dispose();
    v.updated = false;
    v.setTransparency(0.3);
    v.setWireframe(true);
    assert.notOk(v.updated, "late controls cannot restart a disposed display");
  });

  QUnit.test("reset restores the same opacity before and after a wireframe arrives", function(assert) {
    var v = mount();
    loadSurface(v, "scan", 0, true);
    v.setTransparency(0);
    v.setWireframe(true);
    workers[1].onmessage({ data: { indices: Uint32Array.of(0,1,1,2,2,0) } });
    v.resetView();
    workers[2].onmessage({ data: { indices: Uint32Array.of(3,4,4,5,5,3) } });
    v.model.children.forEach(function(shape) {
      var wire = shape.children[0].material;
      assert.ok(wire.visible);
      assert.strictEqual(wire.opacity, 1, shape.name);
      assert.notOk(wire.transparent, shape.name);
      assert.notOk(shape.material.transparent, shape.name);
    });
  });

  QUnit.test("malformed wireframes leave the surface visible and can be retried", function(assert) {
    var v = mount(), errors = 0;
    v.addEventListener("error", function() { errors++; });
    function reply(shape, data) {
      v.setWireframe(true, { shape_name: shape.name });
      workers[workers.length - 1].onmessage({ data: data });
      assert.strictEqual(shape.children.length, 0);
      assert.ok(shape.material.visible);
      assert.notOk(shape.userData.creating_wireframe);
    }
    loadSurface(v, "split", 0, true);
    var left = v.model.children[0];
    reply(left, {});
    reply(left, { indices: Uint32Array.of(0,1) });
    reply(left, { indices: Uint32Array.of(0,1,1,2,2,3) });
    v.setTransparency(0.4, { shape_name: "left" });
    v.setWireframe(true, { shape_name: "left" });
    workers[workers.length - 1].onmessage({ data: { indices: Uint32Array.of(0,1,1,2,2,0) } });
    assert.strictEqual(left.children[0].material.opacity, 0.4);
    assert.ok(left.children[0].material.transparent);
    assert.strictEqual(left.children[0].geometry.attributes.color, left.geometry.attributes.color);

    var expanded = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial());
    expanded.name = "expanded";
    expanded.userData.has_wireframe = true;
    expanded.geometry.addAttribute("position", new THREE.BufferAttribute(new Float32Array(9), 3));
    expanded.geometry.addAttribute("color", new THREE.BufferAttribute(new Float32Array(12), 4));
    v.model.add(expanded);
    reply(expanded, { indices: Uint32Array.of(0,1,1,2,2,0) });
    reply(expanded, { positions: new Float32Array(18).fill(1), colors: new Float32Array(24) });
    reply(expanded, { positions: new Float32Array(18), colors: new Float32Array(4) });
    reply(expanded, { positions: new Float32Array(18), colors: new Float32Array(24).fill(NaN) });
    var shared = new Float32Array(41);
    reply(expanded, { positions: shared.subarray(0, 18), colors: shared.subarray(17) });
    assert.strictEqual(errors, 8);
  });

  QUnit.test("invalid scalar payloads cannot replace a working palette or intensity", async function(assert) {
    var v = mount(), errors = [];
    loadSurface(v, "scan", 0, false);
    v.color_map = BrainBrowser.createColorMap("1 0 0\n0 1 0");
    var map = v.color_map;
    intensity(v)(0.25);
    await nextTurn();
    var original = v.model_data.getDefaultIntensityData();
    v.addEventListener("error", function(event) { errors.push(event.message); });
    function send(values, colors, max = 1) {
      v.loadIntensityDataFromURL("private.txt");
      respond(requests[requests.length - 1]);
      workers[workers.length - 1].onmessage({ data: { values: values, min: 0, max: max, colors: colors } });
    }
    send("abcdef", "1 1 1");
    send([0, 1, , 0, 1, 0], "1 1 1");
    send(new Float32Array([0, 1, NaN, 0, 1, 0]), "1 1 1");
    send(new Float32Array(6), "1 private 0");
    await nextTurn();
    assert.strictEqual(errors.length, 4);
    assert.ok(errors.every(function(message) { return !message.includes("private"); }));
    assert.strictEqual(v.color_map, map);
    assert.strictEqual(v.model_data.getDefaultIntensityData(), original);
    send(Float64Array.of(0, 1e100, 0, 1, 0, 1), undefined, 1e100);
    await nextTurn();
    assert.strictEqual(v.model_data.getDefaultIntensityData().values[1], 1e100);
    assert.deepEqual(Array.from(v.model.children[0].geometry.attributes.color.array.slice(4, 8)), [0,1,0,1]);
  });

  QUnit.test("a shape colour update changes only its original vertex IDs", async function(assert) {
    var v = mount();
    loadSurface(v, "scan", 0, true);
    v.color_map = BrainBrowser.createColorMap("1 0 0\n0 0 1");
    var colors = v.model.children[0].geometry.attributes.color.array;
    var before = colors.slice(12);
    v.loadColorMapFromURL("ramp.txt");
    intensity(v, { shape_name: "left" })(0);
    respond(requests[1], "1 0 0\n0 0 1");
    await nextTurn();
    assert.deepEqual(Array.from(colors.slice(0, 4)), [1, 0, 0, 1]);
    assert.deepEqual(colors.slice(12), before, "the other hemisphere keeps its original palette");
    v.model_data.getDefaultIntensityData().values.fill(1);
    v.updateColors({ shape_name: "right" });
    await nextTurn();
    assert.deepEqual(Array.from(colors.slice(12, 16)), [0, 0, 1, 1]);
    assert.deepEqual(Array.from(colors.slice(0, 4)), [1, 0, 0, 1]);
  });

  QUnit.test("intensity can arrive before the colour map and an older map cannot win", async function(assert) {
    var v = mount(), calls = 0;
    loadSurface(v, "scan", 0, false);
    v.loadColorMapFromURL("old.txt");
    var old = requests[requests.length - 1];
    intensity(v, { complete: function() { calls++; } })(1);
    await nextTurn();
    assert.strictEqual(calls, 0);
    v.loadColorMapFromURL("new.txt");
    respond(requests[requests.length - 1], "1 0 0\n0 1 0");
    respond(old, "0 1 0\n0 0 1");
    await nextTurn();
    assert.strictEqual(calls, 1);
    var colors = v.model.children[0].geometry.attributes.color.array;
    assert.deepEqual(Array.from(colors.slice(0, 4)), [0, 1, 0, 1]);
  });

  QUnit.test("same-named shapes in different models have independent colour updates and blends", async function(assert) {
    var v = mount();
    var a = coloredModel(v, "baseline", 0.25);
    var b = coloredModel(v, "followup", 0.5);
    var updates = [];
    v.addEventListener("updatecolors", function(event) { updates.push(event.model_data.name); });
    v.updateColors({ model_name: "baseline" });
    v.updateColors({ model_name: "followup", shape_name: "cortex" });
    await nextTurn();
    assert.deepEqual([a[0], b[0]], [0.25, 0.5], "both models painted independently");
    assert.deepEqual(updates, ["baseline", "followup"]);

    v.loadIntensityDataFromURL("second.txt", { model_name: "followup", blend: true });
    respond(requests[2]);
    workers[2].onmessage({ data: { values: new Float32Array([1, 1, 1]), min: 0, max: 1 } });
    await nextTurn();
    assert.deepEqual([a[0], b[0]], [0.25, 0.75], "blend affects only the requested model");
    assert.strictEqual(updates[2], "followup");
  });

  QUnit.test("clearing inside a scoped palette stops the blend before painting either group", async function(assert) {
    var v = mount(), calls = [];
    loadSharedGroups(v);
    var pixels = v.model.children.map(function(shape) { return shape.geometry.attributes.color.array; });
    var before = pixels.map(function(colors) { return colors.slice(); });
    v.color_map = { mapColors: function(values) {
      calls.push(values[0]);
      v.clearScreen();
      return new Float32Array(values.length * 4).fill(0.25);
    } };
    intensity(v, { shape_name: "a" })(0);
    intensity(v, { shape_name: "b", blend: true, complete: function() { calls.push("stale"); } })(1);
    await nextTurn();
    assert.deepEqual(calls, [0], "the second group and completion callback are skipped");
    assert.deepEqual(pixels, before);
  });

  QUnit.test("disposal inside a custom palette stops painting and later edits", async function(assert) {
    var v = mount(), calls = [];
    loadSurface(v, "scan", 0, false);
    var pixels = v.model.children[0].geometry.attributes.color.array;
    var before = pixels.slice();
    v.color_map = { mapColors: function() {
      v.dispose();
      return new Float32Array(pixels.length).fill(0.25);
    } };
    intensity(v, { complete: function() { calls.push("stale"); } })(1);
    var data = v.model_data.getDefaultIntensityData();
    await nextTurn();
    v.setIntensity(data, 0, 0);
    v.setIntensityRange(data, 0, 2);
    assert.deepEqual([data.values[0], data.range_max], [1, 1]);
    assert.deepEqual(pixels, before);
    assert.deepEqual(calls, []);
  });

  QUnit.test("colour callbacks respect replacement, reentrant updates, clear and disposal", async function(assert) {
    var v = mount();
    var calls = [];
    function stale() { calls.push("stale"); }
    v.addEventListener("updatecolors", function() { calls.push("update"); });
    var original = coloredModel(v, "scan", 0.25);
    var before = original[0];
    v.updateColors({ complete: stale });
    var colors = coloredModel(v, "scan", 0.5);
    v.updateColors({ complete: function() {
      calls.push("first");
      v.updateColors({ complete: function() { calls.push("nested"); } });
    } });
    await nextTurn();
    await nextTurn();
    assert.strictEqual(original[0], before, "the stale mesh received neither update");
    assert.strictEqual(colors[0], 0.5);
    assert.deepEqual(calls, ["first", "update", "nested", "update"]);
    calls.length = 0;
    v.updateColors({ complete: function() { v.clearScreen(); } });
    v.updateColors({ complete: stale });
    await nextTurn();
    assert.deepEqual(calls, [], "clear during completion stops remaining callbacks and events");
    coloredModel(v, "scan", 0.25);
    v.updateColors({ complete: stale });
    v.dispose();
    await nextTurn();
    assert.deepEqual(calls, []);
  });

  QUnit.test("dense overlays must match the original model before changing colours", function(assert) {
    var v = mount();
    var errors = [], loaded = 0, applied = 0;
    v.addEventListener("error", function(event) { errors.push(event.message); });
    v.addEventListener("loadintensitydata", function() { loaded++; });
    v.updateColors = v.blend = function() { applied++; };
    var name = "scan.obj";
    var model = { name: name, vertices: new Float32Array(9) };
    v.model_data.add(name, model);
    var original = { values: new Float32Array([2, 4, 6]) };
    model.intensity_data.push(original);
    var map = v.color_map;
    function request(blend) {
      v.loadIntensityDataFromURL("private.txt", { model_name: name, blend: blend });
      return requests[requests.length - 1];
    }
    function reply(count) {
      workers[workers.length - 1].onmessage({ data: {
        values: new Float32Array(count), min: 0, max: 1, colors: "0 0 0 1"
      } });
    }
    respond(request(false));
    reply(2);
    respond(request(true));
    reply(4);
    assert.strictEqual(errors.length, 2, "both short and long arrays fail");
    assert.ok(errors.every(function(message) { return /vertex/.test(message) && !/private/.test(message); }));
    assert.strictEqual(v.color_map, map, "embedded colour map was ignored");
    assert.strictEqual(model.intensity_data.length, 1);
    assert.strictEqual(model.intensity_data[0], original);
    assert.strictEqual(applied, 0);
    assert.strictEqual(loaded, 0);

    respond(request(false));
    var pending = request(false);
    var late = workers[workers.length - 1].onmessage;
    var replacement = { name: name, vertices: new Float32Array(9) };
    v.model_data.add(name, replacement);
    late({ data: { values: new Float32Array(3), min: 0, max: 1, colors: "0 0 0 1" } });
    respond(pending);
    assert.strictEqual(workers.length, 3, "a stale download cannot launch another worker");
    assert.strictEqual(model.intensity_data[0], original, "stale parser ignored");
    assert.strictEqual(replacement.intensity_data.length, 0);
    assert.strictEqual(loaded, 0);
    assert.strictEqual(applied, 0);
    respond(request(false));
    reply(3);
    assert.strictEqual(replacement.intensity_data[0].values.length, 3);
    assert.strictEqual(loaded, 1);
    assert.strictEqual(applied, 1);
    assert.strictEqual(errors.length, 2);
  });

  QUnit.test("a failed wireframe frees its slot, retry works and clear cancels the queue", function(assert) {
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
    assert.strictEqual(workers.length, 20, "active workers bounded");
    workers[0].onerror(new Event("error"));
    assert.strictEqual(errors, 1);
    assert.strictEqual(workers.length, 21, "next shape starts without polling");
    assert.strictEqual(v.model.children[0].userData.creating_wireframe, false);
    v.setWireframe(false);
    workers[1].onmessage({ data: { positions: new Float32Array(18), colors: new Float32Array(24) } });
    assert.strictEqual(v.model.children[1].children[0].material.visible, false, "honors the latest toggle");
    v.setWireframe(true, { shape_name: "shape0" });
    assert.ok(v.model.children[0].userData.creating_wireframe, "retry queued");
    var shapes = v.model.children.slice();
    v.clearScreen();
    assert.strictEqual(workers.length, 22, "no waiting job was started during clear");
    assert.ok(workers.every(function(worker) { return worker.stops === 1; }));
    assert.ok(shapes.every(function(shape) { return !shape.userData.creating_wireframe; }));
  });
})();
