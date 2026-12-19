// SPDX-License-Identifier: AGPL-3.0-or-later
(function() {
  "use strict";

  const { requests, workers, mount, respond, loadSurface, loadSharedGroups, coloredModel, nextTurn, intensity, labelTable } = surfaceFixtures;

  QUnit.test("a label table cannot finish another model's pending scalar load", async function(assert) {
    var v = mount(), paints = 0;
    loadSurface(v, "thickness", 0, false);
    loadSurface(v, "labels", 50, false);
    v.loadColorMapFromURL("ramp.txt");
    var ramp = requests.at(-1);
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
    respond(requests.at(-1), "1 0 1\n1 0 1");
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
    var download = requests.at(-1);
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
    var late = intensity(v), parser = workers.at(-1);
    v.loadIntensityDataFromURL("pending.txt");
    var pending = requests.at(-1);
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
      respond(requests.at(-1));
      workers.at(-1).onmessage({ data: { values: values, min: 0, max: max, colors: colors } });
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
    var old = requests.at(-1);
    intensity(v, { complete: function() { calls++; } })(1);
    await nextTurn();
    assert.strictEqual(calls, 0);
    v.loadColorMapFromURL("new.txt");
    respond(requests.at(-1), "1 0 0\n0 1 0");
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
      return requests.at(-1);
    }
    function reply(count) {
      workers.at(-1).onmessage({ data: {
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
    var late = workers.at(-1).onmessage;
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
})();
