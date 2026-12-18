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
* Author: Paul Mougel
*/

/**
* @doc object
* @name panel
* @property {object} volume The volume being displayed.
* @property {string} axis The name of the axis being displayed (xspace, yspace or zspace).
* @property {object} slice The slice currently being displayed.
* @property {object} canvas Reference to the canvas area used for drawing.
* @property {object} context The 2D context of the canvas. 
* @property {object} image_center The **x** and **y** coordinates of the
*   center of the slice currently being displayed.
* @property {number} zoom The current zoom level of the panel. 
* @property {object} cursor The current **x** and **y** coordinates of the cursor. 
* @property {object} mouse The current **x** and **y** coordinates of the mouse. 
* @description
* Object representing an individual canvas panel.
*/
(function() {
  "use strict";

  /**
  * @doc function
  * @name VolumeViewer.static methods:createPanel
  * @param {object} options Options used to create the panel.
  *  Options can include:
  *
  * * **volume** The volume being displayed on the panel.
  * * **volume_id** The ID of the volume being displayed on the panel.
  * * **axis** The axis being displayed on the panel (xspace, yspace or zspace).
  * * **canvas** The canvas on which to draw slices.
  * * **image_center** An object containing the starting **x** and **y** positions of 
  *     the slice image center.
  * * **updated** Boolean value indicating whether the panel should be redrawn.
  *
  * @returns {object} Panel object used to control display of a slice.
  * @description
  * Factory function to produce the panel object used to control the 
  * display of a slice.
  * ```js
  * BrainBrowser.VolumeViewer.createPanel({
  *   volume: volume,
  *   axis: "xspace",
  *   canvas: canvas,
  *   image_center: {
  *     x: canvas.width / 2,
  *     y: canvas.height / 2
  *   }
  * });
  * ```
  * Handlers can be attached to the  **panel** object to listen
  * for certain events occuring over the panel's lifetime. Currently, the
  * following panel events can be listened for:
  *
  * * **sliceupdate** The slice being displayed has been updated.
  * * **cursorupdate** The cursor has moved.
  * * **zoom** The zoom level has changed on the panel.
  * * **draw** The panel is being re-drawn.
  *
  * To listen for an event, simply use the viewer's **addEventListener()** method with
  * with the event name and a callback funtion:
  *
  * ```js
  *    viewer.addEventListener("sliceupdate", function() {
  *      console.log("Slice updated!");
  *    });
  *
  * ```
  */
  /**
  * @doc object
  * @name VolumeViewer.Panel Events:sliceupdate
  *
  * @description
  * Triggered when the slice being displayed is updated. 
  * The following information will be passed in the event object:
  *
  * * **event.volume**: the volume on which the slice was updated.
  * * **event.slice**: the new slice.
  *
  * ```js
  *    panel.addEventListener("sliceupdate", function(event) {
  *      console.log("New slice!");
  *    });
  * ```
  */
  /**
  * @doc object
  * @name VolumeViewer.Panel Events:cursorupdate
  *
  * @description
  * Triggered when the user changes the cursor's position in the panel.
  * The following information will be passed in the event object:
  *
  * * **event.volume**: the volume for which the cursor moved.
  * * **event.cursor**: an object representing the cursor position.
  *
  * ```js
  *    panel.addEventListener("cursorupdate", function(event) {
  *      console.log("New cursor position:", event.cursor.x, event.cursor.y);
  *    });
  * ```
  */
  /**
  * @doc object
  * @name VolumeViewer.Panel Events:zoom
  *
  * @description
  * Triggered when the user changes the zoom level of the panel (scroll or touch events).
  * The following information will be passed in the event object:
  *
  * * **event.volume**: the volume on which the slice was updated.
  * * **event.zoom**: the new zoom level.
  *
  * ```js
  *    panel.addEventListener("zoom", function(event) {
  *      console.log("New zoom level:", event.zoom);
  *    });
  * ```
  */
  /**
  * @doc object
  * @name VolumeViewer.Panel Events:draw
  *
  * @description
  * Triggered when the panel is redrawn.
  * The following information will be passed in the event object:
  *
  * * **event.canvas**: the panel drawing canvas.
  * * **event.context**: the panel canvas 2D drawing context.
  * * **event.volume**: the volume on which the slice was updated.
  * * **event.cursor**: an object representing the cursor position.
  *
  * ```js
  *    panel.addEventListener("draw", function(event) {
  *      console.log("Panel refresh!");
  *    });
  * ```
  */
  BrainBrowser.VolumeViewer.createPanel = function(options) {

    options = options || {};

    var old_zoom_level = 0;
    
    // Where the cursor used to be.
    var old_cursor_position = {
      x: 0,
      y: 0
    };

    // Where the mouse or touch used to be.
    var old_pointer_position = {
      x: 0,
      y: 0
    };

    var update_timeout = null;
    var disposed = false;
    var failed = false;
    var image_zoom;

    // Because slice updates can be interrupted, keep
    // callbacks in an array to be executed at the end.
    var update_callbacks = [];

    var panel = {
      image_center: {
        x: 0,
        y: 0
      },
      zoom: 1,
      contrast: 1,
      brightness: 0,
      updated: true,
      /**
      * @doc function
      * @name panel.panel:setSize
      * @param {number} width Width of the panel canvas.
      * @param {number} height Height of the panel canvas.
      * @description
      * Set the size of the panel canvas.
      * ```js
      * panel.setSize(512, 512);
      * ```
      */
      setSize: function(width, height, options) {
        options = options || {};
        width = width > 0 ? width : 0;
        height = height > 0 ? height : 0;

        panel.canvas.width = width;
        panel.canvas.height = height;

        if (options.scale_image && width && height) {
          // Preserve relative zoom through aspect changes and hidden panels.
          var relative = panel.default_zoom ? panel.zoom / panel.default_zoom : 1;
          panel.default_zoom = panel.volume.getPreferredZoom(width, height);
          panel.zoom = relative * panel.default_zoom;
          panel.image_center.x = width / 2;
          panel.image_center.y = height / 2;
          panel.updateSlice();
        }

        panel.updated = true;
      },

      /**
      * @doc function
      * @name panel.panel:followPointer
      * @param {object} pointer The pointer to follow.
      * @returns {object} Object containing properties **dx** and **dy** indicating
      * how much the image moved.
      *
      * @description
      * Will translate the image by the same amount that the pointer has moved since
      * this method was last called.
      * ```js
      * panel.followPointer({
      *   x: 100,
      *   y: 125
      * });
      * ```
      */
      followPointer: function(pointer, previous) {
        previous = previous || old_pointer_position;
        var dx = pointer.x - previous.x;
        var dy = pointer.y - previous.y;

        panel.translateImage(dx, dy);

        old_pointer_position.x = pointer.x;
        old_pointer_position.y = pointer.y;

        return {
          dx: dx,
          dy: dy
        };
      },

      /**
      * @doc function
      * @name panel.panel:translateImage
      * @param {number} dx The **x** component of the translation vector.
      * @param {number} dy The **y** component of the translation vector.
      *
      * @description
      * Translates the slice image by **dx** and **dy**.
      * ```js
      * panel.translateImage(10, 40));
      * ```
      */
      translateImage: function(dx, dy) {
        panel.image_center.x += dx;
        panel.image_center.y += dy;

        panel.updated = true;
      },

      /**
      * @doc function
      * @name panel.panel:reset
      * @description
      * Reset image to it's original position and zoom level.
      * ```js
      * panel.reset();
      * ```
      */
      reset: function() {
        if (panel.zoom !== panel.default_zoom) panel.updateSlice();
        panel.zoom = panel.default_zoom;
        panel.image_center.x = panel.canvas.width / 2;
        panel.image_center.y = panel.canvas.height / 2;
        panel.updated = true;
      },

      /**
      * @doc function
      * @name panel.panel:getCursorPosition
      * @description
      * Get the current position of the cursor.
      * ```js
      * panel.getCursorPosition();
      * ```
      */
      getCursorPosition: function(anchor) {
        var volume = panel.volume;
        var slice = panel.slice;
        var image = panel.slice_image;
        var origin = getDrawingOrigin(panel);
        var width = slice.width_space.space_length;
        var height = slice.height_space.space_length;
        if (volume.type === "overlay") {
          var world = anchor ? anchor.world : volume.getWorldCoords();
          return {
            x: origin.x + Math.round(image.width / 2 + world[slice.width_space.name[0]] * image_zoom),
            y: origin.y + Math.round(image.height / 2 - world[slice.height_space.name[0]] * image_zoom)
          };
        }
        var position = anchor ? anchor.position : volume.position;
        var x = position[slice.width_space.name];
        var y = position[slice.height_space.name];
        return {
          x: origin.x + voxelCenter(x, width, image.width),
          y: origin.y + voxelCenter(height - y - 1, height, image.height)
        };
      },

      get slice_unavailable() {
        return disposed || failed || !panel.slice;
      },

      // Anchor at the picked sample even when the pointer is off centre.
      // Its world point measures distance and its grid position follows zoom.
      startMeasurement: function() {
        if (panel.slice_unavailable) return;
        panel.anchor = {
          world: panel.volume.getWorldCoords(),
          position: Object.assign({}, panel.volume.position)
        };
      },

      /**
      * @doc function
      * @name panel.panel:updateVolumePosition
      * @param {number} x The x coordinate of the canvas position.
      * @param {number} y The y coordinate of the canvas position.
      * @description
      * Update the volume position based on the given x and y
      * coordinates on the panel. Can be used without arguments
      * which will update based only on the zoom level.
      * ```js
      * panel.updateVolumePosition(x, y);
      * ```
      */
      updateVolumePosition: function(x, y) {
        if (panel.slice_unavailable) return false;
        panel.updated = true;
        // Changing zoom alone must preserve the selected voxel, even when
        // the image has fewer display pixels than samples.
        if (x === undefined || y === undefined) return;
        var origin = getDrawingOrigin(panel);
        var image = panel.slice_image;
        var volume = panel.volume;
        var slice = panel.slice;
        var width = slice.width_space.space_length;
        var height = slice.height_space.space_length;
        var col = Math.floor(x) - origin.x;
        var row = Math.floor(y) - origin.y;

        if (volume.type === "overlay") {
          // Match the overlay sampler. Only each native layer rounds a voxel.
          var world = volume.getWorldCoords();
          world[slice.width_space.name[0]] = (col - image.width / 2) / image_zoom;
          world[slice.height_space.name[0]] = (image.height / 2 - row) / image_zoom;
          volume.setWorldCoords(world.x, world.y, world.z);
        } else {
          // Match nearestNeighbor's sampling of the actual integer raster.
          volume.position[slice.width_space.name] = Math.floor(col * (width / image.width));
          volume.position[slice.height_space.name] = height - 1 - Math.floor(row * (height / image.height));
        }
      },

      /**
      * @doc function
      * @name panel.panel:updateSlice
      * @param {function} callback A callback function to call after
      * the update is complete.
      * @param {function} onError An optional callback for a failed slice update.
      * @description
      * Update the current slice being drawn based
      * on the current volume position. This function
      * is asynchronous.
      * ```js
      * panel.updateSlice();
      * ```
      */
      updateSlice: function(callback, onError) {
        if (disposed) return;
        clearTimeout(update_timeout);
        if (BrainBrowser.utils.isFunction(callback) || BrainBrowser.utils.isFunction(onError)) {
          update_callbacks.push({ done: callback, failed: onError });
        }

        update_timeout = setTimeout(function() {
          var volume = panel.volume;
          var slice;
          var callbacks;
          update_timeout = null;
          function notify(key, value) {
            var handled = false;
            callbacks.forEach(function(pair) {
              var callback = pair[key];
              if (!disposed && BrainBrowser.utils.isFunction(callback)) {
                handled = true;
                callback(value);
              }
            });
            return handled;
          }
          try {
            slice = volume.slice(panel.axis);
            if (!setSlice(slice)) return;
          } catch (error) {
            if (disposed || update_timeout !== null) return;
            // The volume may already point to a different plane or frame.
            // Never show or pick the old raster under the new readout.
            failed = true;
            callbacks = update_callbacks.splice(0);
            panel.anchor = null;
            panel.context.clearRect(0, 0, panel.canvas.width, panel.canvas.height);
            if (!notify("failed", error)) {
              panel.triggerEvent("error", { message: "Unable to update volume slice." });
            }
            return;
          }

          failed = false;
          callbacks = update_callbacks.splice(0);
          panel.triggerEvent("sliceupdate", {
            volume: volume,
            slice: slice
          });

          panel.updated = true;

          notify("done", slice);

        }, 0);
      },

      /**
      * @doc function
      * @name panel.panel:draw
      * @param {string} cursor_color The color of the cursor.
      * @param {boolean} active Whether this panel is active or not (i.e.
      * highlighted in red).
      * @description
      * Draw the current slice to the canvas.
      * ```js
      * panel.draw();
      * ```
      */
      draw: function(cursor_color, active) {
        if (panel.slice_unavailable) return;
        var cursor = panel.getCursorPosition();

        if (old_cursor_position.x !== cursor.x || old_cursor_position.y !== cursor.y) {
          old_cursor_position.x = cursor.x;
          old_cursor_position.y = cursor.y;
          panel.updated = true;
          panel.triggerEvent("cursorupdate", {
            volume: panel.volume,
            cursor: cursor
          });
          if (disposed) return;
        }

        if (old_zoom_level !== panel.zoom) {
          old_zoom_level = panel.zoom;
          panel.updated = true;
          panel.triggerEvent("zoom", {
            volume: panel.volume,
            zoom: panel.zoom
          });
          if (disposed) return;
        }

        if (panel.touches[0]) {
          old_pointer_position.x = panel.touches[0].x;
          old_pointer_position.y = panel.touches[0].y;
        } else {
          old_pointer_position.x = panel.mouse.x;
          old_pointer_position.y = panel.mouse.y;
        }

        if (!panel.updated) {
          return;
        }

        var canvas = panel.canvas;
        var context = panel.context;
        var frame_width = 4;
        var half_frame_width = frame_width / 2;
        
        context.globalAlpha = 255;
        context.clearRect(0, 0, canvas.width, canvas.height);

        drawSlice(panel);
        
        panel.triggerEvent("draw", {
          volume: panel.volume,
          cursor: cursor,
          canvas: canvas,
          context: context
        });
        if (disposed) return;
        
        drawCursor(panel, cursor_color);

        if (active) {
          context.save();
          context.strokeStyle = "#EC2121";
          context.lineWidth = frame_width;
          context.strokeRect(
            half_frame_width,
            half_frame_width,
            canvas.width - frame_width,
            canvas.height - frame_width
          );
          context.restore();
        }

        panel.updated = false;
      }
    };

    Object.keys(options).forEach(function(k) {
      if (!BrainBrowser.utils.isFunction(panel[k])) {
        panel[k] = options[k];
      }
    });

    BrainBrowser.events.addEventModel(panel);
    panel.addEventListener("eventmodelcleanup", function() {
      disposed = true;
      clearTimeout(update_timeout);
      update_callbacks.length = 0;
    });

    if (panel.volume) {
      var volume = panel.volume;
      panel.default_zoom = volume.getPreferredZoom(panel.canvas.width, panel.canvas.height);
      panel.zoom = panel.default_zoom;
      setSlice(volume.slice(panel.axis));
    }

    if (panel.canvas && BrainBrowser.utils.isFunction(panel.canvas.getContext)) {
      panel.context = panel.canvas.getContext("2d");
      panel.mouse = BrainBrowser.utils.captureMouse(panel.canvas, panel);
      panel.touches = BrainBrowser.utils.captureTouch(panel.canvas, panel);
    }

    return panel;

    function setSlice(slice) {
      // A colour map can schedule a replacement while sampling. Leave callbacks
      // queued for that request and keep picks tied to the last complete raster.
      var zoom = panel.zoom;
      var image = panel.volume.getSliceImage(slice, zoom, panel.contrast, panel.brightness);
      if (disposed || update_timeout !== null) return false;
      panel.slice = slice;
      panel.slice_image = image;
      image_zoom = zoom;
      return true;
    }
  };

  ///////////////////////
  // Private functions
  ///////////////////////

  // Draw the cursor at its current position on the canvas.
  function drawCursor(panel, color) {
    var context = panel.context;
    var cursor = panel.getCursorPosition();
    var zoom = panel.zoom;
    var length = 8 * (zoom / panel.default_zoom);
    var x, y, space;
    color = color || "#FF0000";
    
    context.save();
    
    context.strokeStyle = color;
    context.fillStyle = color;

    space = 1;
    x = cursor.x;
    y = cursor.y;

    context.lineWidth = space * 2;
    context.beginPath();
    context.moveTo(x, y - length);
    context.lineTo(x, y - space);
    context.moveTo(x, y + space);
    context.lineTo(x, y + length);
    context.moveTo(x - length, y);
    context.lineTo(x - space, y);
    context.moveTo(x + space, y);
    context.lineTo(x + length, y);
    context.stroke();

    if (panel.anchor) {
      var start = panel.anchor.world;
      var end = panel.volume.getWorldCoords();
      var anchor = panel.getCursorPosition(panel.anchor);
      var label = Math.hypot(end.x - start.x, end.y - start.y, end.z - start.z).toFixed(2);
      context.font = "bold 12px arial";
      context.textAlign = "left";
      context.textBaseline = "middle";
      var available = Math.max(1, panel.canvas.width - 8);
      var width = Math.min(available, context.measureText(label).width);
      x = cursor.x + length;
      if (x + width > panel.canvas.width - 4) x = cursor.x - length - width;
      y = cursor.y < length + 10 ? cursor.y + length : cursor.y - length;
      // Panning or zooming can move either endpoint off the canvas.
      x = Math.max(4, Math.min(x, panel.canvas.width - 4 - width));
      y = Math.max(10, Math.min(y, panel.canvas.height - 10));
      context.fillText(label, x, y, available);

      context.lineWidth = 1;
      context.beginPath();
      context.arc(anchor.x, anchor.y, 2 * space, 0, 2 * Math.PI);
      context.fill();
      context.moveTo(anchor.x, anchor.y);
      context.lineTo(cursor.x, cursor.y);
      context.stroke();

    }

    context.restore();


  }

  // Draw the current slice to the canvas.
  function drawSlice(panel) {
    var image = panel.slice_image;

    if (image) {
      var origin = getDrawingOrigin(panel);
      panel.context.putImageData(image, origin.x, origin.y);
    }

  }

  // Invert nearestNeighbor's floor(pixel * ratio), including when its
  // floating-point product falls just short of an integer boundary.
  function voxelCenter(index, count, pixels) {
    var ratio = count / pixels;
    function boundary(i) {
      var x = Math.ceil(i * pixels / count);
      return x * ratio < i ? x + 1 : x;
    }
    var start = boundary(index);
    var end = boundary(index + 1);
    // A keyboard selection can land on a voxel omitted during downsampling.
    return start === end ? (index + 0.5) / ratio : (start + end) / 2;
  }

  // putImageData truncates its destination coordinates to integers.
  function getDrawingOrigin(panel) {
    return {
      x: Math.trunc(panel.image_center.x - panel.slice_image.width / 2),
      y: Math.trunc(panel.image_center.y - panel.slice_image.height / 2)
    };
  }

})();

