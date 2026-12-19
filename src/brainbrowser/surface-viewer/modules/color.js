/*
* BrainBrowser: Web-based Neurological Visualization Tools
* (https://brainbrowser.cbrain.mcgill.ca)
*
* Copyright (C) 2011
* The Royal Institution for the Advancement of Learning
* McGill University
*
* This program is free software: you can redistribute it and/or modify
* it under the terms of the GNU Affero General Public License as
* published by the Free Software Foundation, either version 3 of the
* License, or (at your option) any later version.
*
* This program is distributed in the hope that it will be useful,
* but WITHOUT ANY WARRANTY; without even the implied warranty of
* MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
* GNU Affero General Public License for more details.
*
* You should have received a copy of the GNU Affero General Public License
* along with this program.  If not, see <http://www.gnu.org/licenses/>.
*/

/*
* Author: Tarek Sherif <tsherif@gmail.com> (http://tareksherif.ca/)
* Author: Nicolas Kassis
*/

// Module for updating colours on models currently being displayed.
BrainBrowser.SurfaceViewer.modules.color = function(viewer) {
  "use strict";

  ///////////////////////////
  // INTERFACE
  ///////////////////////////
  /**
  * @doc function
  * @name viewer.color:updateColors
  * @param {object} options Options for the color update, which include the following:
  *
  * * **model\_name** Model that will be updated.
  * * **shape\_name** Specific shape that will be updated.
  * * **complete** Callback function to call when the color update is done.
  *
  * @description
  * Update the vertex colors of the model based on currently loaded intensity data.
  * ```js
  * viewer.updateColors({
  *   blend: true
  * });
  * ```
  */
  // Coalesce edits to the same model. A color map change can queue
  // several independent models, including shapes with identical names.
  var pending = new WeakMap();
  var timers = new Set();
  function cancelUpdates() {
    timers.forEach(function(timer) { clearTimeout(timer); });
    timers.clear();
    pending = new WeakMap();
  }
  viewer.addEventListener("clearscreen", cancelUpdates);
  viewer.addEventListener("eventmodelcleanup", cancelUpdates);
  viewer.addEventListener("clearintensitydata", function(event) {
    cancelUpdates();
    colorModel(null, viewer.model.children, true, event.originals);
  });

  viewer.updateColors = function(options) {
    if (viewer.disposed) return;
    options = options || {};
    var model_data = viewer.model_data.get(options.model_name);
    if (!model_data || !model_data.intensity_data.length) return;
    var model_name = options.model_name || model_data.name;
    var signal = viewer.model_signal;
    var layers = model_data.intensity_data;
    var base = layers[0];
    var job = pending.get(model_data);
    if (!job) {
      job = { base: base, shapes: new Set(), callbacks: [] };
      pending.set(model_data, job);
    } else if (job.base !== base) {
      // A newly arrived base can replace an old overlay but keep a
      // later blend whose parser has already completed.
      job.base = base;
      job.shapes.clear();
      job.callbacks = job.callbacks.filter(function(entry) { return layers.includes(entry.layer); });
    }
    job.shapes.add(options.shape_name || (layers.length === 1 && base.shape_name) || null);
    if (BrainBrowser.utils.isFunction(options.complete)) {
      job.callbacks.push({ layer: options.intensity_data || base, complete: options.complete });
    }
    // If the scalar file arrives first, loadColorMap will schedule the
    // pending work. A retired overlay cannot keep a waiting callback alive.
    if (!viewer.color_map || job.timeout !== undefined) return;
    if (viewer.color_map.is_label && layers.some(function(layer) { return !layer.color_map; })) return;
    job.timeout = setTimeout(update, 0);
    timers.add(job.timeout);

    function current() {
      return !signal.aborted && viewer.model_data.get(model_name) === model_data &&
        model_data.intensity_data.includes(job.base);
    }

    function update() {
      // A completion callback can start another update or clear the scene.
      timers.delete(job.timeout);
      pending.delete(model_data);
      if (!current()) return;
      var blend = model_data.intensity_data.length > 1;
      var intensity_data = blend ? model_data.intensity_data : model_data.intensity_data[0];
      var all = job.shapes.has(null);
      var shapes = viewer.model.children.filter(function(shape) {
        var original = shape.userData.original_data;
        return shape.userData.model_name === model_name && original && original.vertices === model_data.vertices &&
          (all || job.shapes.has(shape.name));
      });
      var scoped = blend && layers.some(function(layer) { return layer.shape_name; });
      var color_array;
      if (scoped) {
        color_array = new Float32Array(model_data.vertices.length / 3 * 4);
        // Events use original vertex IDs. Paint each group before another
        // group's palette can overwrite a shared ID in the event array.
        for (var shape of shapes) {
          if (!shapeColors(model_data, shape, color_array)) continue;
          if (!current()) return;
          colorModel(color_array, [shape], false);
        }
      } else {
        color_array = mapColors(model_data, layers);
        if (!current()) return;
        colorModel(color_array, shapes, all);
      }
      job.callbacks.forEach(function(entry) {
        if (current() && layers.includes(entry.layer)) entry.complete();
      });
      if (!current()) return;
      viewer.triggerEvent("updatecolors", {
        model_data: model_data,
        intensity_data: intensity_data,
        colors: color_array,
        blend: blend
      });
      if (blend && current()) {
        viewer.triggerEvent("blendcolors", {
          model_data: model_data,
          intensity_data: intensity_data,
          colors: color_array
        });
      }
    }
  };

  function activeIntensity(args) {
    if (viewer.disposed) return;
    var data = BrainBrowser.utils.isNumeric(args[0]) ? viewer.model_data.getDefaultIntensityData() : args.shift();
    var model = data && data.model_data;
    if (model && viewer.model_data.get(model.name) === model && model.intensity_data.indexOf(data) >= 0) {
      return data;
    }
  }

  /**
  * @doc function
  * @name viewer.color:setIntensity
  * @param {object} intensity\_data (Optional) The data to update.
  * @param {number} index Index at which to change the intensity value.
  * @param {number} value New intensity value.
  * @param {object} options Options for the range change, which include the following:
  *
  * * **complete** Callback function to call when the color update is done.
  * @description
  * Update the intensity value at the given index..
  * ```js
  * viewer.setIntensity(intensity_data, 12124, 3.0);
  * ```
  * Note that if this method is called without an explicit **intensity\_data**
  * argument, it will update the first available intensity dataset.
  * ```js
  * viewer.setIntensity(12124, 3.0);
  * ```
  */
  viewer.setIntensity = function() {
    var args = Array.prototype.slice.call(arguments);
    var intensity_data = activeIntensity(args);
    var index = Number(args[0]);
    var value = Number(args[1]);
    if (!intensity_data || !Number.isInteger(index) || index < 0 || index >= intensity_data.values.length ||
        !Number.isFinite(value)) return;
    var model_data = intensity_data.model_data;
    var values = intensity_data.values;
    var previous = values[index];
    values[index] = value;
    if (!Number.isFinite(values[index]) || (values[index] !== value && !(values instanceof Float32Array))) {
      values[index] = previous;
      return;
    }
    viewer.updateColors({ model_name: model_data.name, intensity_data: intensity_data, complete: args[2] && args[2].complete });
    viewer.triggerEvent("updateintensitydata", {
      model_data: model_data,
      intensity_data: intensity_data,
      index: index,
      value: intensity_data.values[index]
    });
  };

  /**
  * @doc function
  * @name viewer.color:setIntensityRange
  * @param {object} intensity_data The data to update.
  * @param {number} min Minimum value of the range.
  * @param {number} max Maximum value of the range.
  * @param {object} options Options for the range change, which include the following:
  *
  * * **complete** Callback function to call when the color update is done.
  * @description
  * Update the range of colors being applied to the current model.
  * ```js
  * viewer.setIntensityRange(intensity_data, 2.0, 3.0);
  * ```
  * Note that if this method is called without an explicit **intensity\_data**
  * argument, it will update the first available intensity dataset.
  * ```js
  * viewer.setIntensityRange(2.0, 3.0);
  * ```
  */
  viewer.setIntensityRange = function() {
    var args = Array.prototype.slice.call(arguments);
    var intensity_data = activeIntensity(args);
    var min = Number(args[0]);
    var max = Number(args[1]);
    if (!intensity_data || !Number.isFinite(min) || !Number.isFinite(max)) return;
    var model_data = intensity_data.model_data;

    intensity_data.range_min = min;
    intensity_data.range_max = max;

    viewer.updateColors({ model_name: model_data.name, intensity_data: intensity_data, complete: args[2] && args[2].complete });

    viewer.triggerEvent("changeintensityrange", {
      model_data: model_data,
      intensity_data: intensity_data,
      min: min,
      max: max
    });
  };

  /**
  * @doc function
  * @name viewer.color:blend
  * @param {multiple} parameters Blend alpha values, model name and/or callback.
  *
  * @description
  * Blend loaded color maps using the supplied alphas.
  * ```js
  * viewer.blend(0.3);
  * ```
  *
  * If several data sets are loaded, this method can take multiple values to
  * applied in order to loaded data. Generally, it's best to leave at least
  * one data set's alpha unset. Any unset values will be set so that
  * the alphas all add up to 1. The following, for example, will set
  * the first data sets alpha to 0.3, the second's to 0.2, and the remaining
  * 0.5 will be split evenly among remaining data sets.
  * ```js
  * viewer.blend(0.3, 0.2);
  * ```
  *
  * Optionally, this method can take as first argument the **model\_name**
  * of the model on which the blending should be performed, and as final argument,
  * a callback function.
  * ```js
  * viewer.blend("brain.obj", 0.3, 0.2, function() {
  *   console.log("Blended!");
  * });
  * ```
  */
  viewer.blend = function() {
    var alphas = Array.prototype.slice.call(arguments).filter(function(r) { return r !== undefined; });
    var model_name, callback;

    if (typeof alphas[0] === "string") {
      model_name = alphas.shift();
    }

    if (BrainBrowser.utils.isFunction(alphas[alphas.length - 1])) {
      callback = alphas.pop();
    }

    var model = viewer.model_data.get(model_name);
    if (!model || !model.intensity_data.length) return;
    var intensity_data = model.intensity_data;
    var remaining = intensity_data.length - alphas.length;
    var remainder = remaining > 0 ? (1 - alphas.reduce(function(total, n) { return total + n; }, 0)) / remaining : 0;

    intensity_data.forEach(function(intensity_data, i) {
      if (i < alphas.length) {
        intensity_data.alpha = alphas[i];
      } else {
        intensity_data.alpha = remainder;
      }
    });

    viewer.updateColors({
      model_name: model_name,
      complete: callback
    });
  };

  ///////////////////////////
  // PRIVATE FUNCTIONS
  ///////////////////////////

  // Apply a color array to a model.
  function colorModel(color_array, shapes, all, originals) {
    // Indexed shapes in one model share their color buffer.
    var colored = new Set();
    shapes.forEach(function(shape) {
      var original = shape.userData.original_data;
      var colors = originals ? original && originals.get(original.indices) : color_array;
      if (!colors) return;
      var wire = shape.getObjectByName("__WIREFRAME__");
      var overlay = shape.geometry.attributes.color;
      var values = overlay.array;
      var edges = wire && wire.geometry.attributes.color;
      var i, c;

      if (!original.deindexed && all) {
        if (colored.has(overlay)) return;
        colored.add(overlay);
        // Indexed wireframes share the surface color attribute.
        values.set(colors);
      } else {
        var indices = original.indices;
        for (i = 0; i < indices.length; i++) {
          var source = (originals ? i : indices[i]) * 4;
          var target = original.deindexed ? i * 4 : source;
          for (c = 0; c < 4; c++) values[target + c] = colors[source + c];
          if (original.deindexed && edges) {
            // Triangle A,B,C expands to the edges AB, BC, CA.
            var first = Math.floor(i / 3) * 6;
            var vertex = i % 3;
            var from = (first + vertex * 2) * 4;
            var to = (first + (vertex * 2 + 5) % 6) * 4;
            for (c = 0; c < 4; c++) {
              edges.array[from + c] = edges.array[to + c] = values[target + c];
            }
          }
        }
      }
      overlay.needsUpdate = true;
      if (edges) edges.needsUpdate = true;
    });
  }

  // Each hemisphere shares the indexed buffer but may have a different
  // combination of overlays. Copy only the vertices belonging to the shape.
  function shapeColors(model_data, shape, result) {
    var active = model_data.intensity_data.filter(function(layer) {
      return !layer.shape_name || layer.shape_name === shape.name;
    });
    if (!active.length) return false;
    var colors = mapColors(model_data, active);
    for (var id of shape.userData.original_data.indices) {
      var offset = id * 4;
      for (var c = 0; c < 4; c++) result[offset + c] = colors[offset + c];
    }
    return true;
  }

  // Keep the relative weights of the layers available at this shape.
  function mapColors(model_data, layers) {
    var total = layers === model_data.intensity_data ? 1 :
      layers.reduce(function(sum, layer) { return sum + layer.alpha; }, 0);
    var blended;
    for (var layer of layers) {
      var palette = viewer.color_map.is_label ? layer.color_map : viewer.color_map;
      var colors = palette.mapColors(layer.values, {
        min: layer.range_min,
        max: layer.range_max,
        default_colors: model_data.colors
      });
      if (layers.length === 1) return colors;
      if (!blended) blended = new Float32Array(colors.length);
      var weight = total ? layer.alpha / total : 1 / layers.length;
      for (var i = 0; i < colors.length; i++) blended[i] += colors[i] * weight;
    }
    return blended;
  }

};

