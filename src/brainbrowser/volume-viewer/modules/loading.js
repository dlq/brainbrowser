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
*/

BrainBrowser.VolumeViewer.modules.loading = function(viewer) {
  "use strict";

  var VolumeViewer = BrainBrowser.VolumeViewer;
  var default_color_map = null;
  var default_panel_width = 256;
  var default_panel_height = 256;
  var axes = ["xspace", "yspace", "zspace"];
  var maps = Object.create(null);
  var installing = new WeakMap();
  var batch = newBatch();

  function newBatch() {
    return {
      next: 0,
      controller: window.AbortController && new window.AbortController()
    };
  }

  viewer.addEventListener("eventmodelcleanup", function() {
    viewer.clearVolumes();
    replaceMapRequest("default");
    default_color_map = null;
  });

  /**
  * @doc function
  * @name viewer.loading:loadVolumes
  * @param {object} options Description of volumes to load:
  * * **volumes** {array} An array of volume descriptions.
  * * **overlay** {boolean|object} Set to true to display an overlay of
  *   the loaded volumes without any interface, or provide and object
  *   containing a description of the template to use for the UI (see below).
  * * **complete** {function} Callback invoked once all volumes are loaded.
  *
  * @description
  * Replace the current volumes, cancelling unfinished loads. To append a
  * single volume use loadVolume(). Usage:
  * ```js
  * viewer.loadVolumes({
  *   volumes: [
  *     {
  *       type: "minc",
  *       header_url: "volume1.mnc?minc_headers=true",
  *       raw_data_url: "volume1.mnc?raw_data=true",
  *       template: {
  *         element_id: "volume-ui-template",
  *         viewer_insert_class: "volume-viewer-display"
  *       }
  *     },
  *     {
  *       type: "minc",
  *       header_file: document.getElementById("header-file"),
  *       raw_data_file: document.getElementById("raw-data-file"),
  *       template: {
  *         element_id: "volume-ui-template",
  *         viewer_insert_class: "volume-viewer-display"
  *       }
  *     }
  *   ],
  *   overlay: {
  *     template: {
  *       element_id: "overlay-ui-template",
  *       viewer_insert_class: "overlay-viewer-display"
  *     }
  *   }
  * });
  * ```
  * The volume viewer can use the following parameters to describe the volumes to be loaded:
  * * **type** The type of volume. This should map to one of the volume loaders.
  * * **template** (optional) Object containing information about the template to use
  *   to produce the UI for each volume. Its properties include **element\_id**,
  *   the id of the element containing the template, and
  *   **viewer\_insert\_class**, the class of the element within the template
  *   in which to insert the volume's display panels.
  *
  * Other parameters may be required for given volume types.
  */
  viewer.loadVolumes = function(options) {
    if (viewer.disposed) return;
    options = options || {};
    var overlay_options = options.overlay && typeof options.overlay === "object" ? options.overlay : {};
          
    var volume_descriptions = options.volumes;
    var num_descriptions = options.volumes.length;
    var complete = options.complete;
    var num_loaded = 0;
    var request = replaceBatch();

    function finish() {
      if (BrainBrowser.utils.isFunction(complete)) complete();
      if (batch === request) viewer.triggerEvent("volumesloaded");
    }

    volume_descriptions.forEach(function(description) {
      if (batch !== request) return;
      viewer.loadVolume(description, function() {
        if (++num_loaded < num_descriptions) return;
        if (options.overlay && num_descriptions > 1) {
          viewer.createOverlay(overlay_options, finish);
        } else {
          finish();
        }
      });
    });
  };

  /**
  * @doc function
  * @name viewer.loading:loadVolumeColorMapFromURL
  * @param {number} vol_id Index of the volume to be updated.
  * @param {string} url URL of the color map file.
  * @param {string} cursor_color Color to be used for the cursor.
  * @param {function} callback Callback to which the color map object will be passed
  *   after loading.
  *
  * @description
  * Load a color map for the specified volume.
  * ```js
  * viewer.loadVolumeColorMapFromURL(vol_id, url, "#FF0000", function(volume, color_map) {
  *   // Manipulate volume or color map.
  * });
  * ```
  */
  viewer.loadVolumeColorMapFromURL = function(vol_id, url, cursor_color, callback) {
    loadMap(BrainBrowser.loader.loadColorMapFromURL, url, vol_id, cursor_color, callback);
  };

  /**
  * @doc function
  * @name viewer.loading:loadDefaultColorMapFromURL
  * @param {string} url URL of the color map file.
  * @param {string} cursor_color Color to be used for the cursor.
  * @param {function} callback Callback to which the color map object will be passed
  *   after loading.
  *
  * @description
  * Load a default color map for the viewer. Used when a given volume
  *   doesn't have its color map set.
  * ```js
  * viewer.loadDefaultColorMapFromURL(url, "#FF0000", function(color_map) {
  *   // Manipulate color map.
  * });
  * ```
  */
  viewer.loadDefaultColorMapFromURL = function(url, cursor_color, callback) {
    loadMap(BrainBrowser.loader.loadColorMapFromURL, url, "default", cursor_color, callback);
  };

  /**
  * @doc function
  * @name viewer.loading:loadVolumeColorMapFromFile
  * @param {number} vol_id Index of the volume to be updated.
  * @param {DOMElement} file_input File input element representing the color map file to load.
  * @param {string} cursor_color Color to be used for the cursor.
  * @param {function} callback Callback to which the color map object will be passed
  *   after loading.
  *
  * @description
  * Load a color map for the specified volume.
  * ```js
  * viewer.loadVolumeColorMapFromFile(vol_id, file_input_element, "#FF0000", function(volume, color_map) {
  *   // Manipulate volume or color map.
  * });
  * ```
  */
  viewer.loadVolumeColorMapFromFile = function(vol_id, file_input, cursor_color, callback) {
    loadMap(BrainBrowser.loader.loadColorMapFromFile, file_input, vol_id, cursor_color, callback);
  };

  /**
  * @doc function
  * @name viewer.loading:loadDefaultColorMapFromFile
  * @param {DOMElement} file_input File input element representing the color map file to load.
  * @param {string} cursor_color Color to be used for the cursor.
  * @param {function} callback Callback to which the color map object will be passed
  *   after loading.
  *
  * @description
  * Load a default color map for the viewer. Used when a given volume
  *   doesn't have its color map set.
  * ```js
  * viewer.loadDefaultColorMapFromFile(file_input_element, "#FF0000", function(color_map) {
  *   // Manipulate color map.
  * });
  * ```
  */
  viewer.loadDefaultColorMapFromFile = function(file_input, cursor_color, callback) {
    loadMap(BrainBrowser.loader.loadColorMapFromFile, file_input, "default", cursor_color, callback);
  };

  /**
  * @doc function
  * @name viewer.loading:setVolumeColorMap
  * @param {number} vol_id Index of the volume to be updated.
  * @param {object} color_map Color map to use for the indicated volume.
  *
  * @description
  * Set the color map for the indicated volume using an actual color map
  *   object.
  * ```js
  * viewer.setVolumeColorMap(vol_id, color_map));
  * ```
  */
  viewer.setVolumeColorMap = function(vol_id, color_map) {
    if (viewer.disposed) return;
    viewer.volumes[vol_id].color_map = color_map;
    replaceMapRequest(vol_id);
  };

  /**
  * @doc function
  * @name viewer.loading:loadVolume
  * @param {object} volume_description Description of the volume to be loaded.
  *   Must contain at least a **type** property that maps to the volume loaders in
  *   **BrainBrowser.volume_loaders.** May contain a **template** property that
  *   indicates the template to be used for the volume's UI. Optional **views**
  *   lists one or more distinct spatial axes. An optional **onError** callback
  *   receives asynchronous reader and initial display failures while this load is current.
  * @param {function} callback Callback to which the new volume object will be passed
  *   after loading.
  *
  * @description
  * Load a new volume.
  * ```js
  * // Load over the network.
  * viewer.loadVolume({
  *   type: "minc",
  *   header_url: "volume1.mnc?minc_headers=true",
  *   raw_data_url: "volume1.mnc?raw_data=true",
  *   template: {
  *     element_id: "volume-ui-template",
  *     viewer_insert_class: "volume-viewer-display"
  *   }
  * });
  *
  * // Load from local files.
  * viewer.loadVolume({
  *   type: "minc",
  *   header_file: document.getElementById("header-file"),
  *   raw_data_file: document.getElementById("raw-data-file"),
  *   template: {
  *     element_id: "volume-ui-template",
  *     viewer_insert_class: "volume-viewer-display"
  *   }
  * });
  * ```
  */
  viewer.loadVolume = function(volume_description, callback) {
    if (!viewer.disposed) appendVolume(volume_description, callback);
  };

  /**
  * @doc function
  * @name viewer.loading:clearVolumes
  *
  * @description
  * Clear all loaded volumes.
  * ```js
  * viewer.clearVolumes();
  * ```
  */
  viewer.clearVolumes = function() {
    if (batch) replaceBatch();
  };

  // Publish the new batch before aborting the previous one. An abort or
  // cleanup listener can synchronously start another replacement.
  function replaceBatch() {
    var old = batch;
    var volumes = viewer.volumes;
    var containers = viewer.containers;
    var request = viewer.disposed ? null : newBatch();
    batch = request;
    viewer.volumes = [];
    viewer.containers = [];
    viewer.active_panel = null;

    // Do not cancel maps started by an abort listener for the next batch.
    var previous = maps;
    maps = Object.create(null);
    if (previous.default) maps.default = previous.default;
    Object.keys(previous).forEach(function(key) {
      if (key !== "default" && previous[key].abort) previous[key].abort();
    });
    if (old.controller) old.controller.abort();
    volumes.forEach(function(volume, id) {
      releaseVolume(volume, containers[id]);
    });
    return request;
  }

  function releaseVolume(volume, container) {
    if (volume) volume.disposeEventModel();
    if (container && container.parentNode) container.parentNode.removeChild(container);
  }

  /**
  * @doc function
  * @name viewer.loading:createOverlay
  * @param {object} volume_description Optional **template**, cancellation
  *   **signal** and **onError** callback as for loadVolume().
  * @param {function} callback Callback to which the new overlay volume object
  *   will be passed after loading.
  *
  * @description
  * Create an overlay of the currently loaded scans, excluding other overlays.
  * Scans in their initial draw contribute only if that draw succeeds.
  * ```js
  * viewer.createOverlay({
  *   template: {
  *     element_id: "overlay-ui-template",
  *     viewer_insert_class: "overlay-viewer-display"
  *   }
  * });
  * ```
  */
  viewer.createOverlay = function(description, callback) {

    description = description || {};

    viewer.loadVolume({
        // Keep the viewer's stable IDs out of the blend denominator. Cancelled
        // requests can leave gaps between scans, and overlays reuse those scans.
        volumes: viewer.volumes.filter(function(volume) { return volume.type !== "overlay"; }),
        type: "overlay",
        signal: description.signal,
        onError: description.onError,
        template: description.template
      },
      callback
    );
  };

  /**
  * @doc function
  * @name viewer.loading:setDefaultPanelSize
  * @param {number} width Panel width.
  * @param {number} height Panel height.
  *
  * @description
  * Set the default size for panel canvases.
  * ```js
  * viewer.setDefaultPanelSize(512, 512);
  * ```
  */
  viewer.setDefaultPanelSize = function(width, height) {
    default_panel_width = width;
    default_panel_height = height;
  };

  viewer.syncPosition = function(panel, volume, axis_name) {
    // A host can hold a panel reference across a batch or panel replacement.
    if (!viewer.volumes.includes(volume) || (panel && volume.display.getPanel(axis_name) !== panel)) return;
    var wc = volume.getWorldCoords();
    viewer.volumes.forEach(function(synced_volume) {
      if (synced_volume !== volume) {
        var synced_panel = synced_volume.display.getPanel(axis_name);
        synced_volume.setWorldCoords(wc.x, wc.y, wc.z);
        // Even on the same axis a different origin or frame can change the raster.
        synced_volume.display.forEach(function(panel) {
          if (panel !== synced_panel || panel.slice_unavailable ||
              !synced_volume.matchesSlice || !synced_volume.matchesSlice(panel.slice)) {
            panel.updateSlice();
          } else {
            panel.updated = true;
          }
        });
      }
    });
  };

  ///////////////////////////
  // Private Functions
  ///////////////////////////

  // Each requested panel must produce exactly one initial slice.
  function panelAxes(views) {
    if (!Array.isArray(views) || !views.length || views.length > axes.length) {
      throw new RangeError("Expected one to three volume views");
    }
    for (var i = 0; i < views.length; i++) {
      if (axes.indexOf(views[i]) < 0 || views.indexOf(views[i]) !== i) {
        throw new RangeError("Expected distinct spatial axes");
      }
    }
    return views.slice();
  }

  // Reserve the slot when a load starts so out-of-order replies preserve
  // insertion order. Batch identity also protects against non-abortable loaders.
  function appendVolume(description, callback) {
    var loader = VolumeViewer.volume_loaders[description.type];
    if (!loader) {
      var message = "Unsupported Volume Type";
      BrainBrowser.events.triggerEvent("error", { message: message });
      throw new Error(message);
    }

    var request = batch;
    var caller = description.signal;
    var signal = caller;
    var forwardAbort;
    if (signal && signal.aborted) return;
    var requested = description.views && panelAxes(description.views);
    if (request.controller) {
      if (!signal) {
        signal = request.controller.signal;
      } else if (window.AbortSignal && window.AbortSignal.any) {
        signal = window.AbortSignal.any([signal, request.controller.signal]);
      } else {
        // Older browsers must still cancel the transport on either signal.
        var combined = new window.AbortController();
        forwardAbort = function() { combined.abort(); };
        signal.addEventListener("abort", forwardAbort);
        request.controller.signal.addEventListener("abort", forwardAbort);
        signal = combined.signal;
      }
    }
    var onError = description.onError;
    var options = Object.assign({}, description, { signal: signal, onError: failed });
    var vol_id = request.next++;
    var pending = true;
    var starting = true;
    var finishDisplay;
    if (signal) signal.addEventListener("abort", discard);
    try {
      // A decoded scan is present in viewer.volumes during its first draw.
      // Reserve the overlay's slot now, but only blend scans that finish.
      var layers = options.type === "overlay" && options.volumes;
      if (layers && layers.some(function(layer) { return installing.has(layer); })) {
        Promise.all(layers.map(function(layer) { return installing.get(layer) || layer; })).then(function(scans) {
          if (!awaitingReply()) return;
          options.volumes = scans.filter(Boolean);
          if (!options.volumes.length) return discard();
          loader(options, loaded);
        }).catch(failed);
      } else {
        loader(options, loaded);
      }
    } catch (error) {
      discard();
      throw error;
    } finally {
      starting = false;
    }

    function settle(volume) {
      pending = false;
      if (volume) installing.delete(volume);
      if (finishDisplay) {
        finishDisplay(volume);
        finishDisplay = null;
      }
      if (signal) signal.removeEventListener("abort", discard);
      if (forwardAbort) {
        caller.removeEventListener("abort", forwardAbort);
        request.controller.signal.removeEventListener("abort", forwardAbort);
      }
    }

    // A loader can fail before replying or while installing the display.
    // Reclaim a trailing reservation without renumbering later volumes.
    function discard() {
      if (!pending) return;
      settle();
      if (batch !== request) return;
      var volume = viewer.volumes[vol_id];
      var container = viewer.containers[vol_id];
      if (request.next === vol_id + 1) request.next--;
      [viewer.volumes, viewer.containers].forEach(function(items) {
        if (items.length === vol_id + 1) items.pop();
        else delete items[vol_id];
      });
      if (viewer.active_panel && viewer.active_panel.volume === volume) viewer.active_panel = null;
      replaceMapRequest(vol_id);
      releaseVolume(volume, container);
    }

    function awaitingReply() {
      return pending && batch === request && !(signal && signal.aborted) && !viewer.volumes[vol_id];
    }

    function failed(error) {
      if (!awaitingReply()) return;
      discard();
      if (batch === request && BrainBrowser.utils.isFunction(onError)) onError(error);
    }

    // Once a loader supplies a volume its transport no longer owns the
    // failure. Release the half-installed UI before notifying a retry.
    function displayFailed() {
      if (!pending || batch !== request) return;
      discard();
      if (batch !== request) return;
      var message = "Unable to initialize volume display.";
      BrainBrowser.events.triggerEvent("error", { message: message });
      if (batch === request && BrainBrowser.utils.isFunction(onError)) onError(new Error(message));
    }

    function loaded(volume) {
      if (!awaitingReply()) return;
      try {
        install(volume);
      } catch (error) {
        if (!pending || batch !== request) return;
        if (!starting && BrainBrowser.utils.isFunction(onError)) return displayFailed();
        discard();
        throw error;
      }
    }

    function install(volume) {
      var slices_loaded = 0;
      // A format may supply a default after decoding, e.g. one PNG slice.
      var views = requested || (options.views ? panelAxes(options.views) : axes);
      function current() {
        return pending && batch === request && viewer.volumes[vol_id] === volume;
      }

      BrainBrowser.events.addEventModel(volume);
      volume.display = VolumeViewer.createDisplay();
      volume.addEventListener("eventmodelcleanup", function() {
        volume.display.disposeEventModel();
      });
      volume.propagateEventTo("*", viewer);
      volume.display.propagateEventTo("*", volume);
      viewer.volumes[vol_id] = volume;
      installing.set(volume, new Promise(function(resolve) { finishDisplay = resolve; }));
      volume.color_map = default_color_map;

      axes.forEach(function(axis) {
        volume.position[axis] = Math.floor(volume.header[axis].space_length / 2);
      });

      createVolumeDisplay(viewer.dom_element, vol_id, options, views, current);

      // A template or UI listener can synchronously clear or dispose the viewer.
      if (!current()) return;
      volume.display.forEach(function(panel) {
        panel.updateSlice(function() {
          if (current() && ++slices_loaded === views.length) {
            settle(volume);
            viewer.triggerEvent("volumeloaded", { volume: volume });
            if (batch === request && BrainBrowser.utils.isFunction(callback)) {
              callback(volume);
            }
          }
        }, displayFailed);
      });
    }
  }

  function replaceMapRequest(key, next) {
    var previous = maps[key];
    if (next) maps[key] = next;
    else delete maps[key];
    if (previous && previous.abort) previous.abort();
  }

  function loadMap(loader, source, key, cursor_color, callback) {
    if (viewer.disposed) return;
    var request = window.AbortController ? new window.AbortController() : {};
    replaceMapRequest(key, request);
    if (maps[key] !== request) return;
    try {
      loader(source, loaded, { scale: 255, signal: request.signal, onError: failed });
    } catch (error) {
      failed();
      throw error;
    }

    function failed() {
      if (maps[key] === request) replaceMapRequest(key);
    }

    function loaded(color_map) {
      if (maps[key] !== request) return;
      delete maps[key];
      color_map.cursor_color = cursor_color;
      if (key === "default") {
        default_color_map = color_map;
        viewer.volumes.forEach(function(volume) {
          volume.color_map = volume.color_map || color_map;
        });
        if (BrainBrowser.utils.isFunction(callback)) callback(color_map);
      } else if (viewer.volumes[key]) {
        viewer.volumes[key].color_map = color_map;
        if (BrainBrowser.utils.isFunction(callback)) callback(viewer.volumes[key], color_map);
      }
    }
  }

  function getTemplate(dom_element, vol_id, template_id, viewer_insert_class) {
    var template = document.getElementById(template_id).innerHTML.replace(/\{\{VOLID\}\}/gm, vol_id);
    var temp = document.createElement("div");
    temp.innerHTML = template;
    
    var template_elements = temp.childNodes;
    var viewer_insert = temp.getElementsByClassName(viewer_insert_class)[0];

    var i, count;
    var node;

    for (i = 0, count = dom_element.childNodes.length; i < count; i++) {
      node = dom_element.childNodes[i];
      if (node.nodeType === 1) {
        viewer_insert.appendChild(node);
        i--;
        count--;
      }
    }

    return template_elements;
  }

  // Create canvases and add mouse interface.
  function createVolumeDisplay(dom_element, vol_id, volume_description, views, current) {
    var container = document.createElement("div");
    var volume = viewer.volumes[vol_id];
          
    var display = volume.display;
    var template_options = volume_description.template || {};
    var template;

    container.classList.add("volume-container");
    
    for (var i = 0; i < views.length; i++) {
      var axis_name = views[i];
      var canvas = document.createElement("canvas");
      canvas.tabIndex = 0;
      canvas.setAttribute("aria-label", axis_name + " slice");
      canvas.width = default_panel_width;
      canvas.height = default_panel_height;
      canvas.classList.add("slice-display");
      canvas.style.backgroundColor = "#000000";
      container.appendChild(canvas);
      var panel = VolumeViewer.createPanel({
        volume: volume,
        volume_id: vol_id,
        axis: axis_name,
        canvas: canvas,
        image_center: { x: canvas.width / 2, y: canvas.height / 2 }
      });
      // Initial rendering calls host colour maps before the display owns
      // the panel. If replaced there, release the panel here.
      if (!current()) {
        panel.disposeEventModel();
        return;
      }
      display.setPanel(axis_name, panel);
    }

    if (template_options.element_id && template_options.viewer_insert_class) {
      template = getTemplate(container, vol_id, template_options.element_id, template_options.viewer_insert_class);
      if (!current()) return;

      if (typeof template_options.complete === "function") {
        template_options.complete(volume, template);
        if (!current()) return;
      }

      Array.prototype.forEach.call(template, function(node) {
        if (node.nodeType === 1) {
          container.appendChild(node);
        }
      });
    }
  
    display.forEach(bindPanelControls);

    viewer.containers[vol_id] = container;

    /* See if a subsequent volume has already been loaded. If so we want
     * to be sure that this container is inserted before the subsequent
     * container. This guarantees the ordering of elements.
     */
    var containers = viewer.containers;
    var next_id;
    for (next_id = vol_id + 1; next_id < containers.length; next_id++) {
      if (next_id in containers) {
        dom_element.insertBefore(container, containers[next_id]);
        break;
      }
    }
    if (next_id === containers.length) {
      dom_element.appendChild(container);
    }
    // A custom element can replace the batch in connectedCallback.
    if (!current()) return;
    viewer.triggerEvent("volumeuiloaded", {
      container: container,
      volume: volume,
      volume_id: vol_id
    });
  }

  // Mouse drags can leave the canvas. Touch events stay on their initial
  // target, so a contact on another panel must not end this gesture.
  function bindPanelControls(panel, axis_name) {
    var canvas = panel.canvas;
    var volume = panel.volume;
    var listen = BrainBrowser.utils.listen;
    var gesture = [];
    var touching = false;
    var previous_pointer;
    var last_touch_distance = null;

    function duringGesture(target, event_name, handler) {
      var options = event_name === "touchmove" ? { passive: false } : false;
      gesture.push(listen(panel, target, event_name, handler, options));
    }

    function endGesture(event) {
      while (gesture.length) gesture.pop()();
      touching = false;
      last_touch_distance = null;
      // The canvas tracker has already recorded a new press. Otherwise
      // release its buttons even if the mouseup never reached the canvas.
      if (!event || event.type !== "mousedown") {
        panel.mouse.left = panel.mouse.middle = panel.mouse.right = false;
      }
      panel.anchor = null;
      panel.updated = true;
    }

    function beginGesture(event) {
      event.preventDefault();
      endGesture(event);
      canvas.focus();
      if (viewer.active_panel !== panel || (event.type === "touchstart" && !panel.touches.length)) return false;
      duringGesture(window, "blur", endGesture);
      duringGesture(document, "visibilitychange", endGesture);
      return true;
    }

    // Use the event itself for the first press. CSS size and canvas pixels
    // can differ, and there need not have been a preceding mousemove.
    function canvasPoint(pointer) {
      var rect = canvas.getBoundingClientRect();
      return {
        x: (pointer.clientX - rect.left) * canvas.width / (rect.width || 1),
        y: (pointer.clientY - rect.top) * canvas.height / (rect.height || 1)
      };
    }

    function moveCursor(pointer) {
      if (panel.updateVolumePosition(pointer.x, pointer.y) === false) return;
      volume.display.forEach(function(other_panel) {
        if (panel !== other_panel) other_panel.updateSlice();
      });
      if (viewer.synced) viewer.syncPosition(panel, volume, axis_name);
    }

    function startDrag(pointer, shift_key, ctrl_key) {
      previous_pointer = pointer;
      if (!shift_key) moveCursor(pointer);
      if (ctrl_key && !shift_key) panel.startMeasurement();
      panel.updated = true;
    }

    function forSyncedPanels(callback) {
      if (!viewer.synced) return;
      viewer.volumes.forEach(function(other) {
        if (volume === other) return;
        var synced_panel = other.display.getPanel(axis_name);
        if (synced_panel) callback(synced_panel);
      });
    }

    function drag(pointer, shift_key) {
      if (shift_key) {
        var delta = panel.followPointer(pointer, previous_pointer);
        forSyncedPanels(function(other) {
          other.translateImage(delta.dx, delta.dy);
        });
      } else {
        moveCursor(pointer);
      }
      previous_pointer = pointer;
      panel.updated = true;
    }

    function zoom(delta) {
      panel.zoom = Math.max(0.25, panel.zoom * (delta < 0 ? 1 / 1.05 : 1.05));
      panel.updateVolumePosition();
      panel.updateSlice();
      forSyncedPanels(function(other) {
        other.zoom = panel.zoom;
        other.updateVolumePosition();
        other.updateSlice();
      });
    }

    function touchZoom(event) {
      if (event.target !== canvas || panel.touches.length !== 2) return;
      var dx = panel.touches[0].x - panel.touches[1].x;
      var dy = panel.touches[0].y - panel.touches[1].y;
      var distance = Math.sqrt(dx * dx + dy * dy);
      event.preventDefault();
      if (last_touch_distance !== null && distance !== last_touch_distance) zoom(distance - last_touch_distance);
      last_touch_distance = distance;
    }

    listen(panel, canvas, "focus", function() {
      viewer.active_panel = panel;
      panel.updated = true;
    });
    listen(panel, canvas, "blur", function(event) {
      if (viewer.active_panel === panel) viewer.active_panel = null;
      // Keyboard focus follows the latest contact. A finger already on
      // this canvas still belongs here when another panel takes focus.
      var next = event.relatedTarget;
      if (touching && next && next.matches && next.matches("canvas.slice-display")) return;
      endGesture();
    });
    panel.addEventListener("eventmodelcleanup", function() {
      if (viewer.active_panel === panel) viewer.active_panel = null;
      endGesture();
    });

    listen(panel, canvas, "mousedown", function(event) {
      if (!beginGesture(event)) return;
      duringGesture(document, "mousemove", function(move) {
        if (move.target !== canvas) return;
        move.preventDefault();
        drag(canvasPoint(move), move.shiftKey);
      });
      duringGesture(document, "mouseup", endGesture);
      startDrag(canvasPoint(event), event.shiftKey, event.ctrlKey);
    });

    listen(panel, canvas, "touchstart", function(event) {
      if (!beginGesture(event)) return;
      touching = true;
      duringGesture(canvas, "touchend", endGesture);
      duringGesture(canvas, "touchcancel", endGesture);
      if (panel.touches.length === 2) {
        touchZoom(event);
        duringGesture(canvas, "touchmove", touchZoom);
      } else {
        duringGesture(canvas, "touchmove", function(move) {
          if (move.target !== canvas || !panel.touches.length) return;
          move.preventDefault();
          drag(canvasPoint((move.targetTouches || move.touches)[0]), panel.touches.length === 3);
        });
        startDrag(canvasPoint((event.targetTouches || event.touches)[0]), panel.touches.length === 3, true);
      }
    });
    BrainBrowser.utils.listenForZoom(panel, canvas, zoom);
  }
};
