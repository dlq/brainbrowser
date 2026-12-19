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

BrainBrowser.SurfaceViewer.modules.loading = function(viewer) {
  "use strict";

  var SurfaceViewer = BrainBrowser.SurfaceViewer;
  var THREE = SurfaceViewer.THREE;
  var loader = BrainBrowser.loader;

  // Integer filenames such as "12" and "3" must keep their load order.
  var model_data_store = new Map();
  var model_requests = Object.create(null);
  var intensity_loads = Object.create(null);
  var overlay_order = new WeakMap();
  var sequence = 0;
  var color_map_order = 0;
  var scalar_map_order = 0;
  var scalar_map;
  var model_loads = new window.AbortController();
  viewer.model_signal = model_loads.signal;
  viewer.addEventListener("eventmodelcleanup", function() {
    model_loads.abort();
    viewer.model_data.clear();
    scalar_map = null;
    viewer.color_map = null;
  });

  ////////////////////////////////////
  // Interface
  ////////////////////////////////////

  viewer.model_data = {
    /**
    * @doc function
    * @name viewer.model_data:add
    * @param {string} name Identifier for the model description to
    * retrieve.
    *
    * @param {object} data The model data.
    *
    * @description
    * Add a new model or intensity data description.
    *
    * ```js
    * viewer.model_data.add("brain.obj", data);
    * ```
    */
    add: function(name, data) {
      var previous = model_data_store.get(name);
      model_data_store.set(name, data);
      data.name = name;
      data.intensity_data = [];
      if (previous && previous !== data) {
        // Keep the old surface's overlays alive until its replacement succeeds.
        cancelIntensityLoads(name);
        // Vertex IDs and annotations belong to one instance of a model.
        var shapes = viewer.model.children.filter(function(shape) {
          return shape.userData.original_data && shape.userData.model_name === name;
        });
        if (viewer.annotations) viewer.annotations.reset({ model_name: name });
        shapes.forEach(viewer.removeShape);
      }
    },

    /**
    * @doc function
    * @name viewer.model_data:get
    * @param {string} name (Optional) Identifier for the model description to
    * retrieve.
    *
    * @returns {object} Object containing a model data.
    *
    * @description
    * Retrieve the data describing a loaded model.
    *
    * ```js
    * viewer.model_data.get("brain.obj");
    * ```
    * Note that model_data **get()** methods will return the first loaded model
    * if no argument is given, and this can act as a convenient shorthand if only
    * one model is loaded.
    * ```js
    * viewer.model_data.get();
    * ```
    */
    get: function(name) {
      return (name ? model_data_store.get(name) : model_data_store.values().next().value) || null;
    },

    /**
    * @doc function
    * @name viewer.model_data:getDefaultIntensityData
    * @param {string} name (Optional) Identifier for the model description to
    * retrieve.
    *
    * @description
    * Return the first loaded intensity data for the named model. If
    * no model name is given, will return the first available intensity
    * data set on any loaded model.
    *
    * ```js
    * viewer.model_data.getDefaultIntensityData(model_name);
    * ```
    */
    getDefaultIntensityData: function(name) {
      if (name) {
        var model_data = this.get(name);
        return model_data && model_data.intensity_data[0] || null;
      }
      for (var model of model_data_store.values()) {
        if (model.intensity_data.length) return model.intensity_data[0];
      }
      return null;
    },

    /**
    * @doc function
    * @name viewer.model_data:count
    *
    * @description
    * Return the number of models loaded.
    *
    * ```js
    * viewer.model_data.count();
    * ```
    */
    count: function() {
      return model_data_store.size;
    },

    /**
    * @doc function
    * @name viewer.model_data:clear
    *
    * @description
    * Clear stored model data.
    *
    * ```js
    * viewer.model_data.clear();
    * ```
    */
    clear: function() {
      model_data_store.clear();
      if (viewer.annotations) viewer.annotations.reset();
      model_requests = Object.create(null);
      Object.keys(intensity_loads).forEach(cancelIntensityLoads);
    },

    /**
    * @doc function
    * @name viewer.model_data:forEach
    * @param {function} callback Callback function to which the
    * model descriptions will be passed.
    *
    * @description
    * Iterate over a set of model data and pass them to the provided callback
    * function. The function will receive the model description and the model name
    * as arguments.
    * ```js
    * viewer.model_data.forEach(function(model_data, model_name) {
    *   console.log(model_name, model_data.vertices.length);
    * });
    * ```
    */
    forEach: function(callback) {
      model_data_store.forEach(function(model, name) {
        callback(model, name);
      });
    }
  };

  /**
  * @doc function
  * @name viewer.loading:loadModelFromURL
  * @param {string} url URL of the model file to load.
  * @param {object} options Options for the color update, which include the following:
  *
  * * **name** An explicit model identifier, overriding the embedded name or filename.
  * * **format** The format of input file. Should be configured using
  *   BrainBrowser.config.
  * * **render_depth** Force rendering at the given depth (can help with transparency).
  * * **pick_ignore** Ignore this object when picking.
  * * **recenter** Shift object vertex positions to be relative to the centroid (can
  *   help with transparency).
  * * **parse** Parsing options to pass to the worker that will be used to parse the
  *   input file.
  *
  * @description
  * Load and parse a model from the specified URL.
  * ```js
  * viewer.loadModelFromURL(url, {
  *   format: "mniobj"
  * });
  * ```
  */
  viewer.loadModelFromURL = function(url, options) {
    load(loader.loadFromURL, url, loadModel, options, "model_types");
  };

  /**
  * @doc function
  * @name viewer.loading:loadModelFromFile
  * @param {DOMElement} file_input File input element representing the local file to load.
  * @param {object} options Options for the color update, which include the following:
  *
  * * **name** An explicit model identifier, overriding the embedded name or filename.
  * * **format** The format of input file. Should be configured using
  *   BrainBrowser.config.
  * * **render_depth** Force rendering at the given depth (can help with transparency).
  * * **pick_ignore** Ignore this object when picking.
  * * **recenter** Shift object vertex positions to be relative to the centroid (can
  *   help with transparency).
  * * **parse** Parsing options to pass to the worker that will be used to parse the
  *   input file.
  *
  * @description
  * Load and parse a model from a local file.
  * ```js
  * viewer.loadModelFromFile(file_input, {
  *   format: "mniobj"
  * });
  * ```
  */
  viewer.loadModelFromFile = function(file_input, options) {
    load(loader.loadFromFile, file_input, loadModel, options, "model_types");
  };

  /**
  * @doc function
  * @name viewer.loading:loadIntensityDataFromURL
  * @param {string} url URL of the intensity data file to load.
  * @param {object} options Options for the color update, which include the following:
  *
  * * **format** The format of input file. Should be configured using
  *   BrainBrowser.config.
  * * **min** Minimum value of the intensity.
  * * **max** Maximum value of the intensity.
  * * **model\_name** The name of a specific model to which this map will be applied.
  * * **shape\_name** The name of a specific shape to which this map will be applied.
  * * **name* Name to give the intensity data.
  * * **blend** Blend this data map with previously loaded data.
  * * **complete** Callback function to call when the color update is done.
  *
  * @description
  * Load a color map from the specified URL.
  * ```js
  * viewer.loadIntensityDataFromURL(url, {
  *   min: 1.0,
  *   max: 7.0,
  *   model_name: "brain.obj"
  * });
  * ```
  */
  viewer.loadIntensityDataFromURL = function(url, options) {
    load(loader.loadFromURL, url, loadIntensityData, options, "intensity_data_types");
  };


  /**
  * @doc function
  * @name viewer.loading:loadIntensityDataFromFile
  * @param {DOMElement} file_input File input element representing the local file to load.
  * @param {object} options Options for the color update, which include the following:
  *
  * * **format** The format of input file. Should be configured using
  *   BrainBrowser.config.
  * * **min** Minimum value of the intensity.
  * * **max** Maximum value of the intensity.
  * * **model\_name** The name of a specific model to which this map will be applied.
  * * **shape\_name** The name of a specific shape to which this map will be applied.
  * * **name* Name to give the intensity data.
  * * **blend** Blend this data map with previously loaded data.
  * * **complete** Callback function to call when the color update is done.
  *
  * @description
  * Load a color map from a local file.
  * ```js
  * viewer.loadIntensityDataFromFile(file_input, {
  *   min: 1.0,
  *   max: 7.0,
  *   model_name: "brain.obj"
  * });
  * ```
  */
  viewer.loadIntensityDataFromFile = function(file_input, options) {
    load(loader.loadFromFile, file_input, loadIntensityData, options, "intensity_data_types");
  };

  /**
  * @doc function
  * @name viewer.loading:loadColorMapFromURL
  * @param {string} url URL of the color map file to load.
  * @param {object} options Options are passed on to
  * **BrainBrowser.loader.loadColorMapFromURL()**
  *
  * @description
  * Load and parse color map data from the specified URL.
  * ```js
  * viewer.loadColorMapFromURL(url);
  * ```
  */
  viewer.loadColorMapFromURL  = function(url, options) {
    load(loader.loadColorMapFromURL, url, loadColorMap, options);
  };



  /**
  * @doc function
  * @name viewer.loading:loadColorMapFromFile
  * @param {DOMElement} file_input File input element representing the local file to load.
  * @param {object} options Options are passed on to
  * **BrainBrowser.loader.loadColorMapFromFile()**
  *
  * @description
  * Load and parse color map data from a local file.
  * ```js
  * viewer.loadColorMapFromFile(file_input);
  * ```
  */
  viewer.loadColorMapFromFile = function(file_input, options){
    load(loader.loadColorMapFromFile, file_input, loadColorMap, options);
  };

  /**
  * @doc function
  * @name viewer.loading:clearScreen
  * @description
  * Remove all loaded models on the screen.
  * ```js
  * viewer.clearScreen();
  * ```
  */
  viewer.clearScreen = function() {
    if (viewer.disposed) return;
    model_loads.abort();
    model_loads = new window.AbortController();
    viewer.model_signal = model_loads.signal;
    viewer.model_data.clear();
    viewer.triggerEvent("clearscreen");
  };


  ////////////////////////////////////
  // PRIVATE FUNCTIONS
  ////////////////////////////////////

  // Explicit names are known before download. Embedded names are known
  // only after parsing, when a newer model may already own the same name.
  function claimModel(name, options) {
    var previous = model_requests[name];
    var current = options.model_request;
    if (previous && previous.order > current.order) return false;
    model_requests[name] = current;
    if (previous && previous !== current) previous.controller.abort();
    return !options.signal.aborted;
  }

  function loadModel(data, filename, options) {
    options           = options        || {};
    var type          = options.format || "mniobj";
    var parse_options = options.parse  || {};

    // Parse model info based on the given file type.
    parseModel(data, type, parse_options, options.signal, function(model_data) {
      model_data.name = options.name || model_data.name || filename;
      if (!BrainBrowser.loader.checkCancel(options.cancel) && claimModel(model_data.name, options)) {
        displayModel(model_data, filename, options);
      }
    });
  }

  function cancelIntensityLoads(name) {
    var loads = intensity_loads[name];
    if (!loads) return;
    delete intensity_loads[name];
    loads.controller.abort();
  }

  function validScalars(values, count) {
    if (!numericArray(values) || values.length !== count) return false;
    // Array.every skips holes. Scalar values can retain Float64 precision.
    for (var i = 0; i < count; i++) {
      if (!Number.isFinite(values[i])) return false;
    }
    return true;
  }

  function loadIntensityData(text, filename, options) {
    var name           = options.name   || filename;
    var type           = options.format || "text";
    var blend          = options.blend;
    var model_name     = options.model_name;
    var model_data     = viewer.model_data.get(model_name);
    var loads = intensity_loads[model_name];
    if (options.order < loads.applied) return;

    SurfaceViewer.parseIntensityData(text, type, function(intensity_data) {
      if (options.order < loads.applied || viewer.model_data.get(model_name) !== model_data) return;
      var values = intensity_data && intensity_data.values;
      if (!model_data.vertices || !validScalars(values, model_data.vertices.length / 3) ||
          !Number.isFinite(intensity_data.min) || !Number.isFinite(intensity_data.max)) {
        viewer.triggerEvent("error", { message: "Expected one finite intensity value per surface vertex." });
        return;
      }

      var palette;
      if (intensity_data.colors) {
        try {
          palette = BrainBrowser.createColorMap(intensity_data.colors, { is_label: intensity_data.is_label });
        } catch (error) {
          viewer.triggerEvent("error", { message: "Invalid embedded surface colour map." });
          return;
        }
        loadColorMap(palette, filename, options, intensity_data.is_label);
        if (options.signal.aborted || options.order < loads.applied) return;
      }

      // Weights follow request order, including when a blend finishes
      // before its base. A replacement supersedes only earlier requests.
      var layers = model_data.intensity_data;
      var slot = layers.findIndex(function(layer) { return overlay_order.get(layer) > options.order; });
      if (slot < 0) slot = layers.length;
      var fixed = viewer.getAttribute("fix_color_range");
      var previous = fixed && slot > 0 && layers[0];
      intensity_data.name = name;
      intensity_data.range_min = previous ? previous.range_min : options.min === undefined ? intensity_data.min : options.min;
      intensity_data.range_max = previous ? previous.range_max : options.max === undefined ? intensity_data.max : options.max;
      overlay_order.set(intensity_data, options.order);
      assignPalette(intensity_data, palette);
      if (blend) {
        layers.splice(slot, 0, intensity_data);
      } else {
        loads.applied = options.order;
        layers.splice(0, slot, intensity_data);
      }
      if (options.shape_name) intensity_data.shape_name = options.shape_name;
      intensity_data.model_data = model_data;

      layers.forEach(function(layer) {
        layer.alpha = 1 / layers.length;
        // An earlier base may just have arrived after its blends.
        if (fixed && !slot) {
          layer.range_min = intensity_data.range_min;
          layer.range_max = intensity_data.range_max;
        }
      });
      viewer.updateColors({ model_name: model_name, intensity_data: intensity_data, complete: options.complete });

      viewer.triggerEvent("loadintensitydata", {
        model_data: model_data,
        intensity_data: intensity_data
      });
    }, viewer, options.signal);
  }

  // A late reply can supply a different label table for another mesh.
  // An explicit ramp still overrides every older palette.
  function assignPalette(layer, palette) {
    if (!viewer.color_map || !viewer.color_map.is_label) {
      delete layer.color_map;
    } else if (layer.is_label && layer.colors && overlay_order.get(layer) > scalar_map_order) {
      layer.color_map = palette;
    } else {
      layer.color_map = scalar_map;
    }
  }

  function loadColorMap(color_map, filename, options, is_label) {
    // A ramp requested before an embedded label table can still finish
    // after it. It belongs to the scalar layers waiting for that ramp.
    if (is_label) {
      if (options.order < color_map_order) return;
      if (!viewer.color_map || !viewer.color_map.is_label) scalar_map = viewer.color_map;
      color_map.is_label = true;
    } else {
      if (options.order < scalar_map_order) return;
      scalar_map_order = options.order;
      scalar_map = color_map;
    }
    if (options.order >= color_map_order) {
      color_map_order = options.order;
      viewer.color_map = color_map;
    }
    viewer.model_data.forEach(function(model) {
      model.intensity_data.forEach(function(layer) {
        assignPalette(layer, layer.color_map);
      });
    });

    viewer.triggerEvent("loadcolormap", {
      color_map: color_map
    });

    viewer.model_data.forEach(function(model_data) {
      if (model_data.intensity_data[0]) {
        viewer.updateColors({
          model_name: model_data.name
        });
      }
    });
  }

  ///////////////////////////////////////////
  // PARSE LOADED MODELS
  ///////////////////////////////////////////

  function numericArray(values) {
    return Array.isArray(values) || (ArrayBuffer.isView(values) && values.length !== undefined);
  }

  function floats(values, ...lengths) {
    if (!numericArray(values) || !lengths.includes(values.length)) return false;
    for (var i = 0; i < values.length; i++) {
      if (!Number.isFinite(values[i]) || !Number.isFinite(Math.fround(values[i]))) return false;
    }
    return true;
  }

  // Picks refer to the original vertex IDs. Do not draw a different point
  // at an expanded corner even if the attribute has the right length.
  function matchesCorners(values, source, ids, by_corner) {
    if (!numericArray(values) || values.length !== ids.length * 3) return false;
    for (var i = 0; i < ids.length; i++) {
      for (var j = 0; j < 3; j++) {
        if (values[i * 3 + j] !== Math.fround(source[(by_corner ? i : ids[i]) * 3 + j])) return false;
      }
    }
    return true;
  }

  // Check the complete worker reply before retiring a displayed model.
  // Indexed groups share their position and colour buffers. Overlapping
  // groups need independent copies of shared vertices for local transforms.
  function meshLayout(data, parsed) {
    var expanded = !!parsed;
    var vertices = data.vertices;
    if (!vertices || !vertices.length || vertices.length % 3 || !floats(vertices, vertices.length) ||
        !Array.isArray(data.shapes) || !!data.deindexed !== expanded) return;
    var count = vertices.length / 3;
    if (parsed && (count !== parsed.count || !!data.normals !== parsed.normals ||
        parsed.groups.length !== data.shapes.length)) return;
    if (data.normals != null && !floats(data.normals, vertices.length)) return;
    if (data.colors != null && !floats(data.colors, 4, 4 * count)) return;
    var owners;
    var shared = false, drawable = false;
    for (var g = 0; g < data.shapes.length; g++) {
      var shape = data.shapes[g];
      var ids = shape && shape.indices;
      if (!numericArray(ids) || ids.length % (data.type === "line" ? 2 : 3)) return;
      if (parsed && (ids.length !== parsed.groups[g].count ||
          !!shape.cornerNormals !== parsed.groups[g].corners)) return;
      if (shape.cornerNormals != null) {
        if (data.type === "line" || !floats(shape.cornerNormals, 3 * ids.length)) return;
        shared = true;
      }
      // Wavefront meshes can have an empty default group.
      if (!ids.length) continue;
      drawable = true;
      var color = shape.color;
      if (color != null && !floats(color, 4, 4 * count, 4 * ids.length)) return;
      // A corner palette can give one vertex different colours even in
      // a single group. An indexed buffer would keep only the last one.
      var by_corner = color && color.length === 4 * ids.length;
      if (!expanded && !owners && (by_corner || data.shapes.length > 1)) owners = new Uint32Array(count);
      for (var i = 0; i < ids.length; i++) {
        var id = ids[i];
        if (!Number.isSafeInteger(id) || id < 0 || id >= count) return;
        if (owners) {
          if (owners[id] && (by_corner || owners[id] !== g + 1)) shared = true;
          owners[id] = g + 1;
        }
      }
      if (expanded) {
        var group = shape.unindexed;
        if (!group || !matchesCorners(group.position, vertices, ids) || !floats(group.color, 4 * ids.length)) return;
        var normals = shape.cornerNormals || data.normals;
        if (normals ? !matchesCorners(group.normal, normals, ids, shape.cornerNormals) : group.normal != null) return;
      }
    }
    if (!drawable) return;
    if (expanded) return true;
    // Transfer detaches the input buffers. Keep just their layout so a
    // partial reply cannot silently remove a shape or its custom normals.
    return { shared: shared, count: count, normals: !!data.normals, groups: data.shapes.map(function(shape) {
      return { count: shape.indices.length, corners: !!shape.cornerNormals };
    }) };
  }

  function invalidModel() {
    viewer.triggerEvent("error", { message: "Invalid surface geometry or vertex attributes." });
  }

  function parseModel(data, type, options, signal, callback) {
    var error_message;

    var worker_url_type = type + "_model";

    if (!viewer.worker_urls[worker_url_type]) {
      error_message = "error in SurfaceViewer configuration.\n" +
        "Model worker URL for " + type + " not defined.\n" +
        "Use 'BrainBrowser.config.set(\"model_types." + type + ".worker\", ...)' to set it.";

      BrainBrowser.events.triggerEvent("error", { message: error_message });
      throw new Error(error_message);
    }

    viewer.runWorker(worker_url_type, {
      data: data, options: options, url: viewer.worker_import_url
    }, function(model_data) {
      var layout = meshLayout(model_data);
      if (!layout) return invalidModel();

      model_data.colors = model_data.colors || new Float32Array([0.7, 0.7, 0.7, 1.0]);

      if (BrainBrowser.WEBGL_UINT_INDEX_ENABLED && !layout.shared) {
        if (model_data.colors.length === 4) {
          model_data.colors = unrollColors(model_data.colors, model_data.vertices.length / 3);
        }
        ready(model_data);
      } else {
        // Each buffer must be transferable independently in both directions.
        var transfer = new Set();
        function collect(owner, key, Type) {
          var buffer = owner[key].buffer;
          if (!(buffer instanceof ArrayBuffer) || transfer.has(buffer)) owner[key] = new Type(owner[key]);
          transfer.add(owner[key].buffer);
        }
        collect(model_data, "vertices", Float32Array);
        if (model_data.normals) collect(model_data, "normals", Float32Array);
        collect(model_data, "colors", Float32Array);
        model_data.shapes.forEach(function(shape) {
          collect(shape, "indices", Uint32Array);
          if (shape.cornerNormals) collect(shape, "cornerNormals", Float32Array);
        });

        viewer.runWorker("deindex", model_data, function(result) {
          if (!meshLayout(result, layout)) return invalidModel();
          ready(result);
        }, { signal: signal, transfer: Array.from(transfer) });
      }
    }, { signal: signal });

    function ready(result) {
      findCentroid(result);
      callback(result);
    }
  }

  function unrollColors(color, num_verts) {
    var data_color_0, data_color_1, data_color_2, data_color_3;
    var unrolled_colors;
    var i, count;

    unrolled_colors = new Float32Array(num_verts * 4);

    data_color_0 = color[0];
    data_color_1 = color[1];
    data_color_2 = color[2];
    data_color_3 = color[3];

    for (i = 0, count = unrolled_colors.length; i < count; i += 4) {
      unrolled_colors[i]     = data_color_0;
      unrolled_colors[i + 1] = data_color_1;
      unrolled_colors[i + 2] = data_color_2;
      unrolled_colors[i + 3] = data_color_3;
    }

    return unrolled_colors;
  }

  ///////////////////////////////////////////
  // DISPLAY OF LOADED MODELS
  ///////////////////////////////////////////

  // Creates three.js objects based on the
  // description in **model_data** and
  // displays in on the viewer.
  function displayModel(model_data, filename, options) {
    options      = options || {};
    var complete = options.complete;

    var new_shapes = createModel(model_data, filename, options);
    if (!new_shapes) return;

    viewer.triggerEvent("displaymodel", {
      model:      viewer.model,
      model_data: model_data,
      new_shapes: new_shapes,
    });

    if (complete && !options.signal.aborted) complete();
  }

  // Create a model that may be composed of several
  // shapes. Each shape will get their own three.js
  // object, though they may share attributes and
  // buffers.
  function createModel(model_data, filename, options){
    var model         = viewer.model;
    var shapes        = model_data.shapes;
    var is_line       = model_data.type === "line";
    var render_depth  = options.render_depth;
    var pick_ignore   = options.pick_ignore;
    var recenter      = options.recenter || model_data.split;
    var new_shapes    = [];
    var shape, shape_data;
    var i, count;
    var object_description = {is_line: is_line};
    var position_buffer, normal_buffer, color_buffer;

    if (!model_data.deindexed) {

      position_buffer = new THREE.BufferAttribute(new Float32Array(model_data.vertices), 3);

      if (model_data.normals) {
        normal_buffer = new THREE.BufferAttribute(new Float32Array(model_data.normals), 3);
      }

      if (model_data.colors) {
        color_buffer = new THREE.BufferAttribute(new Float32Array(model_data.colors), 4);
      }
    }

    viewer.model_data.add(model_data.name, model_data);
    // A disposal listener on the previous model may have cleared the viewer.
    if (viewer.model_data.get(model_data.name) !== model_data) return;

    if (shapes) {
      for (i = 0, count = shapes.length; i < count; i++) {
        shape_data = model_data.shapes[i];

        if (shape_data.indices.length === 0) {
          continue;
        }

        if (!model_data.deindexed) {
          setShapeColors(color_buffer.array, shape_data.color, shape_data.indices);

          object_description = {
            position: position_buffer,
            source:   model_data.vertices,
            normal:   normal_buffer,
            color:    color_buffer,
            index:    new THREE.BufferAttribute(new Uint32Array(shape_data.indices), 1),
          };

        } else {

          position_buffer = normal_buffer = color_buffer = null;

          position_buffer = new THREE.BufferAttribute(new Float32Array(shape_data.unindexed.position), 3);

          if (shape_data.unindexed.normal) {
            normal_buffer = new THREE.BufferAttribute(new Float32Array(shape_data.unindexed.normal), 3);
          }

          if (shape_data.unindexed.color) {
            color_buffer = new THREE.BufferAttribute(new Float32Array(shape_data.unindexed.color), 4);
          }

          object_description = {
            position: position_buffer,
            normal:   normal_buffer,
            color:    color_buffer
          };

        }

        object_description.is_line  = is_line;
        object_description.centroid = shape_data.centroid;
        object_description.recenter = recenter;

        shape      = createShape(object_description);
        viewer.trackShape(shape);
        shape.name = shape_data.name || (options.name || filename) + "_" + (i + 1);
        if (model_data.split) shape.name = i === 0 ? "left" : "right";

        shape.userData.model_name = model_data.name;

        shape.userData.original_data = {
          deindexed: !!model_data.deindexed,
          vertices: model_data.vertices,
          indices:  shape_data.indices,
          normals:  model_data.normals,
          colors:   model_data.colors,
        };

        shape.userData.pick_ignore = pick_ignore;

        if (render_depth) {
          shape.renderDepth = render_depth;
        }

        new_shapes.push(shape);
        model.add(shape);
      }
    }

    return new_shapes;
  }

  // Create a three.js object to represent
  // a shape from the model data 'shapes'
  // array.
  function createShape(object_description) {
    var position       = object_description.position;
    var position_array = position.array;
    var normal         = object_description.normal;
    var color          = object_description.color;
    var index          = object_description.index;
    var centroid       = object_description.centroid;
    var is_line        = object_description.is_line;
    var recenter       = object_description.recenter;

    var geometry = new THREE.BufferGeometry();
    var index_array, source, position_index;
    var material, shape;
    var i, count;

    geometry.dynamic = true;

    if (recenter) {
      if (index) {
        index_array = index.array;
        // Repeated corners must always use the untouched source coordinates.
        source = object_description.source;
        for (i = 0, count = index_array.length; i < count; i++) {
          position_index = index_array[i] * 3;
          position_array[position_index]     = source[position_index]     - centroid.x;
          position_array[position_index + 1] = source[position_index + 1] - centroid.y;
          position_array[position_index + 2] = source[position_index + 2] - centroid.z;
        }
      } else {
        for (i = 0, count = position_array.length; i < count; i += 3) {
          position_array[i]     -= centroid.x;
          position_array[i + 1] -= centroid.y;
          position_array[i + 2] -= centroid.z;
        }
      }
    }

    geometry.addAttribute("position", position);

    if (index) {
      geometry.addAttribute("index", index);
    }

    if (normal) {
      geometry.addAttribute("normal", normal);
    } else {
      geometry.computeVertexNormals();
    }

    if(color) {
      geometry.addAttribute("color", color);
    }

    if (is_line) {
      material = new THREE.LineBasicMaterial({vertexColors: THREE.VertexColors});
      shape    = new THREE.Line(geometry, material, THREE.LinePieces);
    } else {
      material = new THREE.MeshPhongMaterial({color: 0xFFFFFF, ambient: 0xFFFFFF, specular: 0x101010, shininess: 150, vertexColors: THREE.VertexColors});
      shape    = new THREE.Mesh(geometry, material);
      shape.userData.has_wireframe = true;
    }

    shape.userData.centroid = centroid;

    if (recenter) {
      shape.userData.recentered = true;
      shape.position.set(centroid.x, centroid.y, centroid.z);
    }

    return shape;
  }

  // Both rendering paths expose bounds in the original coordinate system.
  function findCentroid(model_data) {
    function bounds(box) {
      return {
        min_x: box.min.x, min_y: box.min.y, min_z: box.min.z,
        max_x: box.max.x, max_y: box.max.y, max_z: box.max.z
      };
    }
    var model = new THREE.Box3();
    var point = new THREE.Vector3();
    model_data.shapes.forEach(function(shape) {
      var ids = shape.indices;
      if (!ids.length) return;
      var group = new THREE.Box3();
      for (var i = 0; i < ids.length; i++) {
        group.expandByPoint(point.fromArray(model_data.vertices, ids[i] * 3));
      }
      var center = group.center();
      shape.centroid = { x: center.x, y: center.y, z: center.z };
      shape.bounding_box = bounds(group);
      model.expandByPoint(group.min);
      model.expandByPoint(group.max);
    });
    var size = model.size();
    model_data.bounding_box = bounds(model);
    model_data.size = { x: size.x, y: size.y, z: size.z };
  }

  // Used for indexed models.
  // Will adjust the color buffer by putting shape
  // colors at the right positions.
  function setShapeColors(model_colors, shape_colors, indices) {
    if (!shape_colors) {
      return;
    }

    var mono_color = shape_colors.length === 4;
    // Shape palettes matching the corner count are already in face order.
    // A full vertex palette otherwise uses the model's original vertex IDs.
    var by_corner = shape_colors.length === indices.length * 4;
    var r, g, b, a;
    var i, ic, count;

    r = shape_colors[0];
    g = shape_colors[1];
    b = shape_colors[2];
    a = shape_colors[3];

    for (i = 0, count = indices.length; i < count; i++) {
      if (!mono_color) {
        ic = (by_corner ? i : indices[i]) * 4;
        r = shape_colors[ic];
        g = shape_colors[ic + 1];
        b = shape_colors[ic + 2];
        a = shape_colors[ic + 3];
      }

      ic = indices[i] * 4;

      model_colors[ic]     = r;
      model_colors[ic + 1] = g;
      model_colors[ic + 2] = b;
      model_colors[ic + 3] = a;
    }
  }

  // Color maps may span models. A clear aborts only the model's own work.
  function load(read, source, callback, options, config_base) {
    if (viewer.disposed) return;
    options = Object.assign({}, options);
    options.order = ++sequence;
    var signal = config_base ? viewer.model_signal : viewer.signal;
    options.signal = options.signal ? window.AbortSignal.any([signal, options.signal]) : signal;
    var format = options.format || "mniobj";
    var format_config = config_base && BrainBrowser.config.get(config_base + "." + format);

    if (format_config && format_config.binary) {
      options.result_type = options.result_type || "arraybuffer";
    }

    if (options.signal.aborted) return;
    if (config_base === "model_types") {
      var request = { order: options.order, controller: new window.AbortController() };
      options.model_request = request;
      options.signal = window.AbortSignal.any([options.signal, request.controller.signal]);
      if (options.name && !claimModel(options.name, options)) return;
    } else if (config_base === "intensity_data_types") {
      // Resolve the default once so the transfer and parser share one owner.
      var name = options.model_name || model_data_store.keys().next().value;
      if (!model_data_store.has(name)) {
        viewer.triggerEvent("error", { message: "Load a surface before applying vertex data." });
        return;
      }
      options.model_name = name;
      if (!intensity_loads[name]) intensity_loads[name] = { controller: new window.AbortController(), applied: 0 };
      options.signal = window.AbortSignal.any([options.signal, intensity_loads[name].controller.signal]);
    }
    read.call(loader, source, function(data, filename) {
      if (!options.signal.aborted) callback(data, filename, options);
    }, options);
  }

};

