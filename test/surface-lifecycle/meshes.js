// SPDX-License-Identifier: AGPL-3.0-or-later
(function() {
  "use strict";

  const { surface, THREE, requests, workers, mount, respond, loadSurface, loadSharedGroups, nextTurn, intensity } = surfaceFixtures;

  QUnit.test("an unknown format cannot replace a displayed mesh", function(assert) {
    var v = mount(), errors = [];
    loadSurface(v, "scan", 0);
    var mesh = v.pickByVertex(0).object;
    var messages = [];
    var off = BrainBrowser.events.addEventListener("error", function(event) { messages.push(event.message); });
    try {
      v.loadModelFromURL("private.obj", {
        name: "scan", format: "private", onError: function(error) { errors.push(error.message); }
      });
      respond(requests.at(-1));
      assert.throws(function() { surface.parseIntensityData("1", "private"); }, /intensity_data_types/);
    } finally {
      off();
    }
    assert.ok(messages.some(function(message) { return message.includes("model_types"); }));
    assert.ok(messages.some(function(message) { return message.includes("intensity_data_types"); }));
    assert.ok(messages.every(function(message) { return !message.includes("private"); }));
    assert.deepEqual(errors, ["Unable to process downloaded data."]);
    assert.strictEqual(v.pickByVertex(0).object, mesh);
    assert.strictEqual(workers.length, 1);
  });

  QUnit.test("an aborted replacement cannot cancel another load of the same name", function(assert) {
    var v = mount(), aborted = AbortSignal.abort();
    v.loadModelFromURL("a.obj", { name: "scan", format: "freesurferbin" });
    v.loadModelFromURL("b.obj", { name: "scan", signal: aborted });
    assert.strictEqual(requests.length, 1);
    assert.strictEqual(requests[0].responseType, "arraybuffer");
    assert.notOk(requests[0].aborted);
    respond(requests[0], new ArrayBuffer(12));
    assert.strictEqual(workers.length, 1);
    v.loadModelFromURL("c.obj", { name: "scan" });
    assert.strictEqual(workers[0].stops, 1, "a live replacement does cancel the worker");
    v.clearScreen();
    assert.ok(requests[1].aborted);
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

  QUnit.test("MNI line colours expand without replacing shared endpoint IDs", function(assert) {
    var v = mount();
    BrainBrowser.WEBGL_UINT_INDEX_ENABLED = true;
    v.loadModelFromURL("shared.obj", { format: "mniobj" });
    respond(requests[0]);
    var shape = { indices: Uint32Array.of(0,1,1,2),
      color: Float32Array.of(1,0,0,1, 1,0,0,1, 0,1,0,.5, 0,1,0,.5) };
    var vertices = Float32Array.of(0,0,0, 1,0,0, 2,0,0);
    workers[0].onmessage({ data: { type: "line", vertices: vertices,
      colors: Float32Array.of(.7,.7,.7,1), shapes: [shape] } });
    assert.strictEqual(workers[1].url, "local/workers/deindex.worker.js");
    shape.unindexed = { position: Float32Array.of(0,0,0, 1,0,0, 1,0,0, 2,0,0),
      color: shape.color.slice() };
    workers[1].onmessage({ data: Object.assign(workers[1].message, { deindexed: true }) });
    var line = v.model.children[0];
    assert.deepEqual(line.geometry.attributes.color.array, shape.color);
    assert.deepEqual(line.userData.original_data.indices, shape.indices);
    assert.deepEqual(line.userData.original_data.vertices, vertices);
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

  QUnit.test("an invalid model reply keeps the displayed surface, overlays and annotations intact", function(assert) {
    var v = mount();
    loadSurface(v, "scan", 10, false);
    var old = v.model_data.get("scan"), shown = v.model.children[0];
    v.annotations.add(0, "first");
    var note = v.annotations.get(0);
    v.loadIntensityDataFromURL("pending.txt");
    var overlay = requests.at(-1), errors = [], displays = 0;
    v.addEventListener("error", function(event) { errors.push(event.message); });
    v.addEventListener("displaymodel", function() { displays++; });
    function reply(changes) {
      v.loadModelFromURL("private.obj", { name: "scan", complete: function() { displays++; } });
      respond(requests.at(-1));
      workers.at(-1).onmessage({ data: Object.assign({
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
      respond(requests.at(-1));
      var triangle = Float32Array.of(0,0,0, 1,0,0, 0,1,0);
      var normals = Float32Array.of(0,0,1, 0,0,1, 0,0,1);
      var shape = { indices: Uint32Array.of(0,1,2) };
      workers.at(-1).onmessage({ data: {
        vertices: triangle, normals: normals, shapes: [shape]
      } });
      var expand = workers.at(-1);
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
      respond(requests.at(-1));
      var mesh = {
        vertices: Float32Array.of(0,0,0, 1,0,0, 0,1,0, 0,0,1),
        normals: Float32Array.of(1,0,0, 0,1,0, 0,0,1, -1,0,0),
        shapes: [{ indices: Uint32Array.of(2,0,1) }, { indices: Uint32Array.of(0,3,1) }]
      };
      workers.at(-1).onmessage({ data: mesh });
      var worker = workers.at(-1);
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
})();
