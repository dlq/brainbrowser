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
  var pending = new Map();
  function cancelUpdates() {
    pending.forEach(function(job) { clearTimeout(job.timeout); });
    pending.clear();
  }
  viewer.addEventListener("clearscreen", cancelUpdates);
  viewer.addEventListener("eventmodelcleanup", cancelUpdates);

  viewer.updateColors = function(options) {
    if (viewer.disposed) return;
    options = options || {};
    var model_data = viewer.model_data.get(options.model_name);
    if (!model_data || !model_data.intensity_data.length) return;
    var model_name = options.model_name || model_data.name;
    var signal = viewer.model_signal;
    var job = pending.get(model_data);

    if (!job) {
      job = { shapes: new Set(), callbacks: [], timeout: setTimeout(update, 0) };
      pending.set(model_data, job);
    }
    job.shapes.add(options.shape_name || null);
    if (BrainBrowser.utils.isFunction(options.complete)) job.callbacks.push(options.complete);

    function current() {
      return !signal.aborted && viewer.model_data.get(model_name) === model_data;
    }

    function update() {
      // A completion callback can start another update or clear the scene.
      pending.delete(model_data);
      if (!current()) return;
      var blend = model_data.intensity_data.length > 1;
      var intensity_data = blend ? model_data.intensity_data : model_data.intensity_data[0];
      var color_array = blend ? blendColors(model_data) : viewer.color_map.mapColors(intensity_data.values, {
        min: intensity_data.range_min,
        max: intensity_data.range_max,
        default_colors: model_data.colors
      });

      if (!current()) return;
      colorModel(color_array, viewer.model.children.filter(function(shape) {
        var original = shape.userData.original_data;
        return shape.userData.model_name === model_name && original && original.vertices === model_data.vertices &&
          (job.shapes.has(null) || job.shapes.has(shape.name));
      }));
      job.callbacks.forEach(function(complete) {
        if (current()) complete();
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
    var intensity_data, index, value, options, model_data;

    if (!BrainBrowser.utils.isNumeric(args[0])) {
      intensity_data = args.shift();
    } else {
      intensity_data = viewer.model_data.getDefaultIntensityData();
    }
    model_data = intensity_data.model_data;

    index = args[0];
    value = args[1];
    options = args[2] || {};

    if (intensity_data && index >= 0 && index < intensity_data.values.length) {
      intensity_data.values[index] = value;

      viewer.updateColors({
        model_name: model_data.name,
        complete: options.complete
      });
      viewer.triggerEvent("updateintensitydata", {
        model_data: model_data,
        intensity_data: intensity_data,
        index: index,
        value: value
      });
    }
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
    var intensity_data, min, max, options, model_data;

    if (!BrainBrowser.utils.isNumeric(args[0])) {
      intensity_data = args.shift();
    } else {
      intensity_data = viewer.model_data.getDefaultIntensityData();
    }
    model_data = intensity_data.model_data;

    min = args[0];
    max = args[1];
    options = args[2] || {};

    intensity_data.range_min = min;
    intensity_data.range_max = max;

    viewer.updateColors({
      model_name: model_data.name,
      complete: options.complete
    });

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

    var intensity_data = viewer.model_data.get(model_name).intensity_data;
    var remainder = (1 - alphas.reduce(function(total, n) { return total + n; }, 0)) /
                    (intensity_data.length - alphas.length);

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
  function colorModel(color_array, shapes) {
    // Indexed shapes in one model share their color buffer.
    var colored = new Set();
    shapes.forEach(function(shape) {
      var original = shape.userData.original_data;
      var wire = shape.getObjectByName("__WIREFRAME__");
      var overlay = shape.geometry.attributes.color;
      var values = overlay.array;
      var edges = wire && wire.geometry.attributes.color;
      var i, c;

      if (!original.deindexed) {
        if (colored.has(overlay)) return;
        colored.add(overlay);
        // Indexed wireframes share the surface color attribute.
        for (i = 0; i < values.length; i++) values[i] = color_array[i];
      } else {
        var indices = original.indices;
        for (i = 0; i < indices.length; i++) {
          var source = indices[i] * 4;
          var target = i * 4;
          for (c = 0; c < 3; c++) values[target + c] = color_array[source + c];
          values[target + 3] = 1;
          if (edges) {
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

  // Blend a set of colors.
  function blendColors(model_data) {
    var color_arrays = [];
    var alphas = [];
    var blended_color;
    var i, j, ci, num_arrays, num_colors;
    var alpha;

    model_data.intensity_data.forEach(function(intensity_data) {
      color_arrays.push(viewer.color_map.mapColors(intensity_data.values, {
        min: intensity_data.range_min,
        max: intensity_data.range_max,
        default_colors: model_data.colors
      }));

      alphas.push(intensity_data.alpha);
    });

    blended_color = new Float32Array(color_arrays[0].length);

    for (i = 0, num_colors = color_arrays[0].length / 4; i < num_colors; i++){
      for (j = 0, num_arrays = color_arrays.length; j < num_arrays; j++) {
        ci = i * 4;
        alpha = alphas[j];
        blended_color[ci]     += color_arrays[j][ci] * alpha;
        blended_color[ci + 1] += color_arrays[j][ci + 1] * alpha;
        blended_color[ci + 2] += color_arrays[j][ci + 2] * alpha;
        blended_color[ci + 3] += alpha;
      }
    }

    return blended_color;
  }

};

