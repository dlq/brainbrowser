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
* Author: Nicolas Kassis
* Author: Tarek Sherif <tsherif@gmail.com> (http://tareksherif.ca/)
*/

(function() {
  "use strict";

  /**
  * @doc function
  * @name BrainBrowser.static methods:createColorMap
  * @param {string} data The color map data as a string.
  * @param {object} options Options for the color map.
  * Options include the following:
  *
  * * **clamp** {boolean} Should values be clamped to range?
  * * **flip** {boolean} Invert mapping?
  * * **scale** {number} Scale to use (usually 1 or 255).
  * * **contrast** {number} Color contrast.
  * * **brightness** {number} Extra intensity for colors.
  *
  * @returns {object} Color map object.
  *
  * @description
  * Factory function to produce color map object from a string of data. A given
  * color map is a set of colors to which intensity data can be mapped for display.
  * ```js
  * BrainBrowser.createColorMap(data);
  * ```
  */
  BrainBrowser.createColorMap = function(data, options) {
    options = options || {};

    var clamp      = options.clamp === undefined ? true : options.clamp;
    var flip       = options.flip       || false;
    var scale      = options.scale      || 1;
    var contrast   = options.contrast === undefined ? 1 : options.contrast;
    var brightness = options.brightness || 0;

    // Check the entire table before replacing a working map. Keep sparse
    // label IDs, optional names after RGBA and short legacy header lines.
    var color_map_colors = [];
    // Embedded GIFTI labels use signed keys. Store just the supplied rows,
    // even when two adjacent entries span the full Int32 range.
    var label_offsets = options.is_label ? new Map() : null;
    var offset = 0;
    (data || "").split("\n").forEach(function(line) {
      var color = line.replace(/#.*/, "").trim().split(/\s+/, 5);
      if (color.length < 3) return;
      if (color.length === 5) {
        var label = Number(color.shift());
        if (!Number.isSafeInteger(label) || (label < 0 && !label_offsets)) throw new Error("Invalid colour map label.");
        if (label_offsets) label_offsets.set(label, offset);
        else offset = label * 4;
      }
      // All four channels must fit within JavaScript array indices.
      if (offset + 3 >= 0xFFFFFFFF) throw new Error("Colour map label out of range.");
      if (color.length === 3) color.push("1");
      for (var j = 0; j < 4; j++) {
        var value = Number(color[j]);
        if (!Number.isFinite(value)) throw new Error("Invalid colour map channel.");
        color_map_colors[offset++] = value;
      }
    });
    if (!color_map_colors.length) throw new Error("Empty colour map.");

    /**
    * @doc object
    * @name color_map
    *
    * @description
    * Object representing the currently loaded color map.
    */
    var color_map = {
      colors: color_map_colors,
      clamp: clamp,
      flip: flip,
      scale: scale,
      contrast: contrast,
      brightness: brightness,

      /**
      * @doc function
      * @name color_map.color_map:mapColors
      * @param {array} values Original intensity values.
      * @param {object} options Options for the color mapping.
      * Options include the following:
      *
      * * **min** {number} Minimum intensity value.
      * * **max** {number} Maximum intensity value.
      * * **clamp** {boolean} Should values be clamped to range (overrides color map default)?
      * * **flip** {boolean} Invert mapping (overrides color map default)?
      * * **scale** {number} Scale to use (usually 1 or 255, overrides color map default).
      * * **contrast** {number} Color contrast (overrides color map default).
      * * **brightness** {number} Extra intensity for colors (overrides color map default).
      * * **default_colors** {array} Colors to use if value is out of range.
      * * **destination** {array} Array to write the colors to (instead of creating
      *   a new array).
      *
      * @returns {array} Colors modified based on options.
      *
      * @description
      * Create a color map of the input values modified based on the options given.
      * ```js
      * color_map.mapColors(data, {
      *   min: 0,
      *   max: 7.0
      * });
      * ```
      */
      mapColors: function(intensity_values, options) {
        options = options || {};
        var min = options.min === undefined ? 0 : options.min;
        var max = options.max === undefined ? 255 : options.max;
        var default_colors = options.default_colors || [0, 0, 0, 1];
        var destination = options.destination || new Float32Array(intensity_values.length * 4);

        var color_map_colors = color_map.colors;
        var color_map_length = color_map.colors.length / 4;

        var scale = options.scale === undefined ? color_map.scale : options.scale;
        var clamp = options.clamp === undefined ? color_map.clamp : options.clamp;
        var flip = options.flip === undefined ? color_map.flip : options.flip;
        var brightness = options.brightness === undefined ? color_map.brightness : options.brightness;
        var contrast = options.contrast === undefined ? color_map.contrast : options.contrast;

        var increment = color_map_length / (max - min);
        brightness *= scale;
        contrast *= scale;

        for (var i = 0; i < intensity_values.length; i++) {
          var ic = i * 4;
          var index = getColorMapIndex(Number(intensity_values[i]), min, max, increment, clamp, flip, color_map_length);
          var table = color_map_colors;
          if (index < 0 || table[index] === undefined) {
            // A missing measurement or sparse label is transparent in a
            // volume. Surfaces can supply a colour per vertex instead.
            if (index !== -1 && !options.default_colors) {
              destination[ic] = destination[ic + 1] = destination[ic + 2] = destination[ic + 3] = 0;
              continue;
            }
            table = default_colors;
            index = table.length === 4 ? 0 : ic;
          }
          destination[ic]     = contrast * table[index]     + brightness;
          destination[ic + 1] = contrast * table[index + 1] + brightness;
          destination[ic + 2] = contrast * table[index + 2] + brightness;
          destination[ic + 3] = scale    * table[index + 3];
        }

        return destination;
      },

      /**
      * @doc function
      * @name color_map.color_map:colorFromValue
      * @param {number} value Value to convert.
      * @param {object} options Options for the color mapping.
      * Options include the following:
      *
      * * **format** {string} Can be **float** for 0-1 range rgb array,
      *   **255** for 0-255 range rgb array, or "hex" for a hex string.
      * * **min** {number} Minimum intensity value.
      * * **max** {number} Maximum intensity value.
      * * **clamp** {boolean} Should values be clamped to range (overrides color map default)?
      * * **flip** {boolean} Invert mapping (overrides color map default)?
      * * **scale** {number} Scale to use (usually 1 or 255, overrides color map default).
      * * **contrast** {number} Color contrast (overrides color map default).
      * * **brightness** {number} Extra intensity for colors (overrides color map default).
      *
      * @returns {array|string} Color parsed from the value given.
      *
      * @description
      * Convert an intensity value to a color.
      * ```js
      * color_map.colorFromValue(value, {
      *   format: "float",
      *   min: 0,
      *   max: 7.0
      * });
      * ```
      */
      colorFromValue: function(value, options) {
        options = options || {};
        var hex = options.hex || options.format === "hex";
        var scale = options.scale === undefined ? color_map.scale : options.scale;
        if (options.format === "float") scale = 1;
        if (options.format === "255") scale = 255;
        var color = color_map.mapColors([value], Object.assign({}, options, {
          scale: 1, destination: []
        }));
        for (var i = 0; i < 3; i++) {
          var channel = Math.max(0, Math.min(color[i], 1));
          color[i] = hex ? ("0" + Math.floor(channel * 255).toString(16)).slice(-2) : scale * channel;
        }
        if (hex) return color.slice(0, 3).join("");
        color[3] *= scale;
        return color;
      },

      /**
      * @doc function
      * @name color_map.color_map:createElement
      * @param {number} min Min value of the color data.
      * @param {number} max Max value of the color data.
      *
      * @description
      * Create an element representing the color map.
      * ```js
      * color_map.createElement(0.0, 7.0);
      * ```
      */
      createElement: function(min, max) {
        var canvas;
        var context;
        var range = max - min;

        canvas = createCanvas(20, 40, min, max);
        context = canvas.getContext("2d");

        context.fillStyle = "#FFA000";

        // Min mark
        context.fillRect(0.5, 20, 1, 10);
        context.fillText(min.toPrecision(3), 0.5, 40);

        // Quarter mark
        context.fillRect(canvas.width / 4, 20, 1, 10);
        context.fillText((min + 0.25 * range).toPrecision(3), 0.25 * canvas.width, 40);

        // Middle mark
        context.fillRect(canvas.width / 2, 20, 1, 10);
        context.fillText((min + 0.5 * range).toPrecision(3), 0.5 * canvas.width, 40);

        // Three-quarter mark
        context.fillRect(3 * canvas.width / 4, 20, 1, 10);
        context.fillText((min + 0.75 * range).toPrecision(3), 0.75 * canvas.width, 40);


        // Max mark
        context.fillRect(canvas.width - 0.5, 20, 1, 10);
        context.fillText(max.toPrecision(3), canvas.width - 20, 40);

        return canvas;
      }
    };

    // Map a single value to a color.
    function getColorMapIndex(value, min, max, increment, clamp, flip, color_map_length) {
      if (!Number.isFinite(value)) return -2;
      if ((value < min || value > max) && !clamp) return -1;
      if (label_offsets) {
        var offset = label_offsets.get(value);
        if (offset === undefined) return -2;
        return flip ? 4 * (color_map_length - 1) - offset : offset;
      }
      var position;
      if (min === max) {
        // A constant acquisition uses the middle colour at its only value.
        position = value < min ? 0 : value > max ? color_map_length : color_map_length / 2;
      } else if (increment === 0) {
        // Avoid overflow in the difference of finite opposite endpoints.
        position = (value / 2 - min / 2) / (max / 2 - min / 2) * color_map_length;
      } else if (!Number.isFinite(increment)) {
        position = (value - min) / (max - min) * color_map_length;
      } else {
        position = (value - min) * increment;
      }
      var index = Math.floor(Math.max(0, Math.min(position, color_map_length - 1)));
      return 4 * (flip ? color_map_length - 1 - index : index);
    }

    // Creates a canvas with the color_map of colors
    // from low(left) to high(right) values
    //   color_height: height of the color bar
    //   full_height: height of the canvas
    function createCanvas(color_height, full_height, min, max) {
      var canvas = document.createElement("canvas");
      var value_array  = new Array(256);
      var i;
      var context;

      canvas.width  = 256;
      canvas.height = full_height;

      for (i = 0; i < 256; i++) {
        value_array[i] = label_offsets ? Math.round(min + (max - min) * i / 255) : i;
      }

      var colors = color_map.mapColors(value_array, label_offsets ? { scale: 255, min: min, max: max } : { scale: 255 });

      context = canvas.getContext("2d");
      for (i = 0; i < 256; i++) {
        context.fillStyle = "rgb(" + Math.floor(colors[i*4]) + ", " +
                                     Math.floor(colors[i*4+1]) + ", " +
                                     Math.floor(colors[i*4+2]) + ")";
        context.fillRect(i, 0, 1, color_height);
      }

      return canvas;
    }



    return color_map;

  };

})();
