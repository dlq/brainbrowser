// SPDX-License-Identifier: AGPL-3.0-or-later
(function() {
  "use strict";

  const { THREE, workers, frames, mount, loadSurface } = surfaceFixtures;

  QUnit.test("a failed effect leaves the previous renderer usable", function(assert) {
    var v = mount(), releases = 0, failSize = true, previous;
    THREE.BrokenEffect = function() {
      this.setSize = function() { if (failSize) throw new Error("size failed"); };
      this.render = function() { throw new Error("draw failed"); };
      this.dispose = function() { releases++; };
    };
    try {
      v.addEventListener("draw", function(event) { previous = event.renderer; });
      v.render();
      assert.throws(function() { v.addEffect("BrokenEffect"); }, /size failed/);
      assert.strictEqual(releases, 1, "failed setup releases the effect");
      failSize = false;
      v.addEffect("BrokenEffect");
      assert.throws(function() { v.setEffect("BrokenEffect"); }, /draw failed/);
      v.drawDot(1, 2, 3);
      assert.strictEqual(v.canvasDataURL(), previous.domElement.toDataURL());
      v.setEffect("None");
      assert.strictEqual(v.canvasDataURL(), previous.domElement.toDataURL(), "explicit return to mono");
      v.dispose();
      assert.strictEqual(releases, 2, "registered and failed effects each released once");
    } finally {
      delete THREE.BrokenEffect;
    }
  });

  QUnit.test("an effect may dispose its viewer during setup, selection or a frame", function(assert) {
    try {
      for (const phase of ["constructor", "resize", "switch", "prime", "frame"]) {
        const v = mount();
        let released = 0, draws = 0;
        v.render();
        v.addEventListener("draw", function() { draws++; });
        THREE.ClosingEffect = function() {
          this.dispose = function() { released++; };
          this.setSize = function() {
            if (phase === "resize" || phase === "switch" && this.ready) v.dispose();
            this.ready = true;
          };
          this.render = function() {
            if (phase === "prime" || this.primed) v.dispose();
            this.primed = true;
          };
          if (phase === "constructor") v.dispose();
        };
        v.addEffect("ClosingEffect");
        v.setEffect("ClosingEffect");
        if (phase === "frame") frames.at(-1)(10);
        assert.true(v.disposed, phase);
        assert.strictEqual(released, 1, "release exactly once");
        assert.strictEqual(draws, 0, "no drawing notification after teardown");
        assert.strictEqual(Object.keys(frames).length, 0);
      }
    } finally {
      delete THREE.ClosingEffect;
    }
  });

  QUnit.test("a failed frame cannot leave stale pixels in the next export", function(assert) {
    var v = mount(), attempts = 0;
    v.addEventListener("draw", function(event) {
      event.renderer.render = function() {
        if (++attempts === 1) throw new Error("interrupted");
        v.dispose();
      };
    });
    v.render();
    v.setClearColor(0x000000);
    assert.throws(function() { frames[0](10); }, /interrupted/);
    frames[1](20);
    assert.strictEqual(attempts, 1, "the frame loop leaves a failed effect alone");
    assert.strictEqual(v.canvasDataURL(), undefined, "disposal during retry cancels the export");
    assert.strictEqual(attempts, 2, "the interrupted frame was retried");
    assert.strictEqual(Object.keys(frames).length, 0);
  });

  QUnit.test("picks respect material visibility and file vertex IDs", function(assert) {
    var v = mount();
    v.dom_element.style.width = v.dom_element.style.height = "256px";
    v.render();
    loadSurface(v, "scan", 4, true);
    var mesh = v.pickByVertex("0").object;
    assert.strictEqual(v.pick(128.25, 127.75).object, mesh);
    mesh.material.visible = false;
    assert.strictEqual(v.pick(128.25, 127.75), null, "an invisible triangle cannot hide a deeper pick");
    assert.strictEqual(v.pickByVertex(0).object, mesh, "direct lookups still reach the file vertex");
    assert.strictEqual(v.pickByVertex("0.5"), null);
    assert.strictEqual(v.pickByVertex(-1), null);
    assert.strictEqual(v.pickByVertex(6), null);
    assert.strictEqual(v.pickByVertex(0, { model_name: "absent" }), null);
    v.clearScreen();
    v.model_data.add("sparse", { vertices: new Float32Array(12) });
    assert.strictEqual(v.pickByVertex(1), null, "no mesh owns the ID");
  });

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

  QUnit.test("grids, axes and lines release their own resources on clear", function(assert) {
    var v = mount(), released = 0;
    var defaults = v.drawGrid(undefined, undefined, { color_center_line: 0, color_grid: 0x123456 });
    assert.strictEqual(defaults.geometry.vertices.length, 84);
    assert.strictEqual(defaults.color1.getHex(), 0);
    assert.strictEqual(defaults.color2.getHex(), 0x123456);
    v.removeShape(defaults);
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
      workers.at(-1).onmessage({ data: data });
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
    workers.at(-1).onmessage({ data: { indices: Uint32Array.of(0,1,1,2,2,0) } });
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
