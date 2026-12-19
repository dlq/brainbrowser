// SPDX-License-Identifier: AGPL-3.0-or-later
(function() {
  "use strict";

  const { THREE, mount, loadSurface } = surfaceFixtures;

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
})();
