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

(function() {
  "use strict";

  var spaces = ["xspace", "yspace", "zspace"];
  var permutations = [
    [0, 1, 2], [0, 2, 1], [1, 0, 2],
    [1, 2, 0], [2, 0, 1], [2, 1, 0]
  ];

  function length(matrix, c) {
    return Math.hypot(matrix[0][c], matrix[1][c], matrix[2][c]);
  }

  // Each column of C is a MINC direction cosine. Solve [C | I] with
  // pivoting, including for nonorthogonal directions. Only invertible,
  // well-conditioned physical grids can support a cursor.
  function inverseDirections(header) {
    var axes = spaces.map(function(name) { return header[name]; });
    var rows = [0, 1, 2].map(function(i) {
      return axes.map(function(axis) { return axis.direction_cosines[i]; })
        .concat([+(i === 0), +(i === 1), +(i === 2)]);
    });
    var norm = 0;
    var inverse_norm = 0;
    var c, r, j;
    for (r = 0; r < 3; r++) {
      norm = Math.max(norm, Math.abs(rows[r][0] * axes[0].step) +
        Math.abs(rows[r][1] * axes[1].step) + Math.abs(rows[r][2] * axes[2].step));
    }
    for (c = 0; c < 3; c++) {
      var pivot = c;
      for (r = c + 1; r < 3; r++) {
        if (Math.abs(rows[r][c]) > Math.abs(rows[pivot][c])) pivot = r;
      }
      var row = rows[pivot];
      rows[pivot] = rows[c];
      rows[c] = row;
      var divisor = row[c];
      if (!isFinite(divisor) || divisor === 0) return null;
      for (j = c; j < 6; j++) row[j] /= divisor;
      for (r = 0; r < 3; r++) {
        if (r === c) continue;
        var factor = rows[r][c];
        for (j = c; j < 6; j++) rows[r][j] -= factor * row[j];
      }
    }
    // As in the typed reader, bound the condition of the full linear
    // transform, including the spacing of each stored axis.
    rows = rows.map(function(row, i) {
      var sum = Math.abs(row[3]) + Math.abs(row[4]) + Math.abs(row[5]);
      inverse_norm = Math.max(inverse_norm, sum / Math.abs(axes[i].step));
      return row.slice(3);
    });
    return isFinite(norm * inverse_norm) && norm * inverse_norm <= 1e12 ? rows : null;
  }

  // The transform is already in panel order. World = C * (start + step * voxel).
  function transformToMinc(transform, header) {
    spaces.forEach(function(name, c) {
      var axis = header[name];
      axis.step = length(transform, c) * (transform[c][c] < 0 ? -1 : 1);
      axis.direction_cosines = [0, 1, 2].map(function(r) { return transform[r][c] / axis.step; });
    });
    var inverse = inverseDirections(header);
    return inverse && inverse.every(function(row, i) {
      var start = row[0] * transform[0][3] + row[1] * transform[1][3] + row[2] * transform[2][3];
      header[spaces[i]].start = start;
      return isFinite(start) && isFinite(start / header[spaces[i]].step);
    });
  }

  // Assign the three stored axes together. Selecting the largest component
  // independently can overwrite a column of a valid oblique transform.
  function setPanelAxes(matrix, header, sizes) {
    if (!matrix) return false;
    var lengths = [0, 1, 2].map(function(c) { return length(matrix, c); });
    var candidates = permutations.map(function(columns) {
      var values = columns.map(function(c, r) { return Math.abs(matrix[r][c]) / lengths[c]; });
      return { columns: columns, score: values[0] + values[1] + values[2], min: Math.min.apply(null, values) };
    });
    candidates.sort(function(a, b) { return b.score - a.score; });
    var best = candidates[0];
    var ordered = matrix.slice(0, 3).map(function(row) {
      return best.columns.map(function(c) { return row[c]; }).concat(row[3]);
    });
    if (!transformToMinc(ordered, header)) return false;
    header.v2w = ordered;
    // Tied panels still need a layout. Keep their full physical transform,
    // but do not treat the layout as a unique RAS voxel orientation.
    header.orientation_ambiguous = best.score - candidates[1].score <= 1e-6 || best.min <= 1e-6;
    best.columns.forEach(function(c, r) { header.order[c] = spaces[r]; });
    var stride = 1;
    header.order.forEach(function(name, c) {
      header[name].space_length = sizes[c];
      header[name].offset = stride;
      stride *= sizes[c];
    });
    if (header.time) header.time.offset = stride;
    header.nvoxels = stride * (header.time ? header.time.space_length : 1);
    return true;
  }

  // Classic NIfTI and MGH store an unbroken scalar sequence with the
  // first file axis varying fastest. Only the header and scaling differ.
  var native_little_endian = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1;

  function createScalarLoader(format) {
    var prefix = format.prefix || "";
    return function(description, callback) {
      var options = {
        result_type: "arraybuffer", signal: description.signal,
        maxDecodedBytes: description.maxDecodedBytes, onError: description.onError
      };
      if (options.signal && options.signal.aborted) return;
      var url = description[prefix + "url"];
      var file = description[prefix + "file"];
      if (url) {
        BrainBrowser.loader.loadFromURL(url, decode, options);
      } else if (file) {
        BrainBrowser.loader.loadFromFile(file, decode, options);
      } else if (description[prefix + "source"]) {
        decode(description[prefix + "source"]);
      } else {
        fail("Expected " + prefix + "url, " + prefix + "file or " + prefix + "source.");
      }

      function fail(message) {
        // FileReader and XHR handlers report asynchronous failures.
        if (!url && !file) BrainBrowser.events.triggerEvent("error", { message: message });
        throw new Error(message);
      }

      function decode(bytes) {
        if (options.signal && options.signal.aborted) return;
        var limit = options.maxDecodedBytes;
        if (limit !== undefined && (!Number.isSafeInteger(limit) || limit < 0 || bytes.byteLength > limit)) {
          throw new RangeError("Invalid or exceeded decoded byte limit");
        }
        var header = format.header(bytes, fail);
        var Type = format.types[header.datatype];
        if (!Type) fail("Unsupported data type: " + header.datatype);
        var width = Type.BYTES_PER_ELEMENT;
        var count = header.nvoxels;
        var offset = header.vox_offset;
        var length = count * width;
        if (header.bytes_per_voxel !== undefined && header.bytes_per_voxel !== width) {
          throw new RangeError("NIfTI datatype and bitpix disagree");
        }
        if (!Number.isSafeInteger(length) || length > bytes.byteLength - offset) {
          throw new RangeError("Truncated " + format.name + " voxel data");
        }
        // Swap a private copy of just the declared samples. Neither trailing
        // bytes nor a scan footer contribute to the range or frame count.
        header.must_swap_data = width > 1 && header.little_endian !== native_little_endian;
        if (header.must_swap_data) {
          bytes = bytes.slice(offset, offset + length);
          BrainBrowser.VolumeViewer.utils.swapn(new Uint8Array(bytes), width);
          offset = 0;
        }
        var data = new Type(bytes, offset, count);
        if (format.scale) data = format.scale(header, data);
        BrainBrowser.VolumeViewer.utils.scanDataRange(data, header);
        var volume = BrainBrowser.VolumeViewer.createVolume(header, data);
        volume.type = format.name;
        volume.intensity_min = header.voxel_min;
        volume.intensity_max = header.voxel_max;
        volume.saveOriginAndTransform(header, header.v2w);
        if (BrainBrowser.utils.isFunction(callback)) callback(volume);
      }
    };
  }

  BrainBrowser.VolumeViewer.utils = {
    createScalarLoader: createScalarLoader,
    // Only pass a private, complete sequence of scalar samples.
    swapn: function(bytes, width) {
      if (!Number.isSafeInteger(width) || width < 1 || bytes.length % width) {
        throw new RangeError("Invalid byte-swap width or sample count");
      }
      for (var start = 0; start < bytes.length; start += width) {
        for (var lo = start, hi = start + width - 1; lo < hi; lo++, hi--) {
          var tmp = bytes[lo];
          bytes[lo] = bytes[hi];
          bytes[hi] = tmp;
        }
      }
    },

    inverseDirections: inverseDirections,
    transformToMinc: transformToMinc,
    setPanelAxes: setPanelAxes,

    // Choose the smallest lossless floating-point representation before
    // allocating, so promotion never needs two full scaled volumes at once.
    scaledData: function(count, read) {
      var FloatType = Float32Array;
      var d, value, scaled;
      for (d = 0; d < count; d++) {
        value = read(d);
        if (isFinite(value) && Math.fround(value) !== value) {
          FloatType = Float64Array;
          break;
        }
      }
      scaled = new FloatType(count);
      for (d = 0; d < count; d++) {
        scaled[d] = read(d);
      }
      return scaled;
    },

    // Reflections preserve size. Allow for roundoff at whole pixels,
    // e.g. 0.72 * (1 / 0.72) is just below one at native resolution.
    sliceExtent: function(size, step, zoom) {
      var pixels = size * Math.abs(step * zoom);
      return Math.max(1, Math.floor(pixels + Number.EPSILON * pixels));
    },

    /**
    * @doc function
    * @name VolumeViewer.utils.nearestNeighbor
    *
    * @param {array} source Source image data.
    * @param {number} width Width of source image.
    * @param {number} height Height of source image.
    * @param {number} target_width Width of scaled image.
    * @param {number} target_height Height of scaled image.
    * @param {object} options Extra options:
    * * **block_size** The size of each unit for scaling (default: 1). 
    * * **ArrayType** Constructor for the result array type (default: Uint8ClampedArray). 
    * 
    * @returns {array} The scaled image array.
    *
    * @description
    * Scale an image using nearest neighbor interpolation.
    * ```js
    * BrainBrowser.VolumeViewer.utils.nearestNeighbor(image_data, 256, 256, 512, 512);
    * ```
    */
    nearestNeighbor: function(source, width, height, target_width, target_height, options) {
      options = options || {};

      var block_size = options.block_size || 1;
      var ArrayType = options.array_type || Uint8ClampedArray;

      var x_ratio, y_ratio;
      var source_y_offset, source_block_offset;
      var target;
      var target_x, target_y;
      var target_y_offset, target_block_offset;
      var k;

      //Do nothing if size is the same
      if(width === target_width && height === target_height) {
        return source;
      }
      
      target = new ArrayType(target_width * target_height * block_size);
      x_ratio   = width / target_width;
      y_ratio   = height / target_height;
      for (target_y = 0; target_y < target_height; target_y++) {
        source_y_offset = Math.floor(target_y * y_ratio) * width;
        target_y_offset = target_y * target_width;

        for (target_x = 0; target_x < target_width; target_x++)  {
          source_block_offset = (source_y_offset + Math.floor(target_x * x_ratio)) * block_size;
          target_block_offset = (target_y_offset + target_x) * block_size;

          for (k = 0; k < block_size; k++) {
            target[target_block_offset+ k] = source[source_block_offset + k];
          }
        }
      }
      
      return target;
    },

    /**
    * @doc function
    * @name VolumeViewer.utils.flipArray
    *
    * @param {array} source Source image data.
    * @param {number} width Width of source image.
    * @param {number} height Height of source image.
    * @param {object} options Extra options:
    * * **flipx** Whether or not to flip along the x axis (default: false). 
    * * **flipy** Whether or not to flip along the y axis (default: false). 
    * * **block_size** The size of each unit for scaling (default: 1). 
    * 
    * @returns {array} The flipped image array.
    *
    * @description
    * Flip an image array along either the x or y axis.
    * ```js
    * BrainBrowser.VolumeViewer.utils.flipArray(image_data, 256, 256, { flipx: true });
    * ```
    */
    flipArray: function(source, width, height, options) {
      options = options || {};

      var flipx = options.flipx || false;
      var flipy = options.flipy || false;
      var block_size = options.block_size || 1;
      var target = new source.constructor(source.length);
      var i, j, k;
      var x, y;
      var target_row_offset, target_offset;
      var source_row_offset, source_offset;

      if (!flipx && !flipy) {
        for (i = 0, j = source.length; i < j; i++) {
          target[i] = source[i];
        }
        return target;
      }

      for (j = 0; j < height; j++) {
        target_row_offset = j * width;
        y = flipy ? height - j - 1 : j;
        source_row_offset = y * width;

        for (i = 0; i < width; i++) {
          target_offset = (target_row_offset + i) * block_size;
          x = flipx ? width - i - 1 : i;
          source_offset = (source_row_offset + x) * block_size;
          
          for (k = 0; k < block_size; k++) {
            target[target_offset + k] = source[source_offset + k];
          }
        }
      }
      
      return target;
    }
    
  };
    
})();



