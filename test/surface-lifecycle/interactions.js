// SPDX-License-Identifier: AGPL-3.0-or-later
(function() {
  "use strict";

  const { surface, THREE, requests, workers, revoked, frames, mount, respond, loadSurface } = surfaceFixtures;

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
    v.setCameraPosition(10, 25, 0);
    assert.strictEqual(v.zoom, 1, "a clipped depth cannot create infinite zoom");
    v.setCameraPosition(10, 25, 250);
    v.zoom = 0;
    v.canvasDataURL();
    assert.strictEqual(v.getCameraPosition().z, 250, "an invalid zoom cannot move the camera outside its clipping planes");
    v.zoom = 2;
    v.setClearColor(0x123456);
    v.setClearColor(0, 0);
    v.canvasDataURL();
    frames[0](10);
    frames[1](110);
    assert.deepEqual(v.getCameraPosition().toArray(), [10, 25, 250], "draws respect all three coordinates");
    assert.deepEqual(v.model.rotation.toArray().slice(0, 3), [0.015, 0.015, 0.015]);
    v.dispose();
    v.resetView();
    v.setClearColor(0xffffff);
    assert.deepEqual(v.getCameraPosition().toArray(), [10, 25, 250], "disposed controls stay inert");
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

  QUnit.test("worker setup permits a viewer without optional intensity formats", function(assert) {
    var formats = BrainBrowser.config.get("intensity_data_types");
    try {
      BrainBrowser.config.set("intensity_data_types", null);
      var v = mount();
      assert.ok(v.worker_urls.mniobj_model);
      assert.notOk(v.worker_urls.text_intensity);
    } finally {
      BrainBrowser.config.set("intensity_data_types", formats);
    }
    assert.ok(mount().worker_urls.text_intensity, "restoring the formats affects the next mount");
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

  QUnit.test("inline GIFTI workers load the fixed reader from the host asset directory", async function(assert) {
    var blobs = [];
    BrainBrowser.config.set("worker_dir", "/assets/workers");
    URL.createObjectURL = function(blob) {
      blobs.push(blob);
      return "blob:owned-" + blobs.length;
    };
    URL.revokeObjectURL = function() {};
    var v = mount({});
    requests.splice(0).forEach(function(request) { respond(request, "fixture"); });
    var source = await Promise.all(blobs.map(function(blob) { return blob.text(); }));
    var reader = "importScripts(" + JSON.stringify(new URL("/assets/workers/gifti-reader.js", document.baseURI).href) + ");";
    assert.strictEqual(source.filter(function(text) { return text.startsWith(reader); }).length, 2,
      "GIFTI shape and intensity worker bootstrap the same configured parser");
    assert.ok(v.worker_urls.gifti_model.startsWith("blob:"));
    assert.ok(v.worker_urls.gifti_intensity.startsWith("blob:"));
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

  QUnit.test("surface worker failures keep names, URLs and decoder details out of error events", function(assert) {
    var v = mount(), local = [], global = [];
    var detail = "decoder at https://private.invalid/case-7.obj?token=secret";
    var off = BrainBrowser.events.addEventListener("error", function(event) { global.push(event.message); });
    v.addEventListener("error", function(event) { local.push(event.message); });
    function unexpected() { assert.ok(false, "failed workers must not return data"); }
    try {
      v.runWorker(detail, {}, unexpected);
      workers[0].onmessage({ data: { error: true, error_message: detail } });
      for (const type of ["error", "messageerror"]) {
        v.runWorker("deindex", {}, unexpected);
        var event = new ErrorEvent(type, { message: detail, cancelable: true });
        workers.at(-1)["on" + type](event);
        assert.ok(event.defaultPrevented);
      }
      window.Worker = function() { throw new Error(detail); };
      v.runWorker("wireframe", {}, unexpected);
      assert.deepEqual(local, [
        "The surface worker could not process the data.",
        "Unable to read the surface worker response.",
        "Unable to read the surface worker response.",
        "Unable to start the surface worker."
      ]);
      assert.deepEqual(global, local, "each error reaches the page once");
      surface.parseIntensityData("1", "text", unexpected);
      assert.strictEqual(global.length, 5);
      assert.strictEqual(global.at(-1), local.at(-1), "standalone parser reports the same safe startup error");
      assert.ok(workers.every(function(worker) { return worker.stops === 1; }));
    } finally {
      off();
    }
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
})();
