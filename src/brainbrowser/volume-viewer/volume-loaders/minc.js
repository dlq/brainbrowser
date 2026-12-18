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

  var VolumeViewer = BrainBrowser.VolumeViewer;

  VolumeViewer.volume_loaders.minc = function(description, callback) {
    var options = {
      signal: description.signal, maxDecodedBytes: description.maxDecodedBytes, onError: description.onError
    };
    if (options.signal && options.signal.aborted) return;
    var binary = Object.assign({ result_type: "arraybuffer" }, options);
    if (!description.header_file && description.raw_data_file) {
      BrainBrowser.loader.loadFromFile(description.raw_data_file, readContainer, binary);
    } else if (!description.header_url && description.raw_data_url) {
      BrainBrowser.loader.loadFromURL(description.raw_data_url, readContainer, binary);
    } else if (description.header_url && description.raw_data_url) {
      readPair(BrainBrowser.loader.loadFromURL, description.header_url, description.raw_data_url);
    } else if (description.header_file && description.raw_data_file) {
      readPair(BrainBrowser.loader.loadFromFile, description.header_file, description.raw_data_file);
    } else if (description.header_source && description.raw_data_source) {
      createMincVolume(parseHeader(description.header_source, fail), description.raw_data_source, callback);
    } else {
      fail("Expected a MINC file, URL or matching header and data sources.");
    }

    function fail(message) {
      // File and URL readers already report decode failures.
      if (!description.raw_data_file && !description.raw_data_url) {
        BrainBrowser.events.triggerEvent("error", { message: message });
      }
      throw new Error(message);
    }

    function readContainer(bytes) {
      var result = VolumeViewer.utils.hdf5Loader(bytes, options.maxDecodedBytes);
      createMincVolume(parseHeader(result.header_text, fail), result.raw_data, callback);
    }

    function readPair(reader, text, data) {
      reader(text, function(header_text) {
        var header = parseHeader(header_text, fail);
        reader(data, function(raw_data) { createMincVolume(header, raw_data, callback); }, binary);
      }, options);
    }
  };

  // The same zero-based reflection converts between storage and display
  // indices in either direction. Keep cursor positions in sync with slice().
  function displayIndex(space, index) {
    return space.step > 0 ? index : space.space_length - 1 - index;
  }

  function dot(row, x, y, z) {
    return row[0] * x + row[1] * y + row[2] * z;
  }

  function nearHalf(value) {
    return Math.abs(value - (Math.floor(value) + 0.5)) <= 1e-10;
  }

  // Match geometry/sampling.mts in the standalone classic viewer. At a
  // boundary, project the displacement from the nearby grid point separately.
  // Adding it to a half index can discard the very bit that selects a voxel.
  function roundBoundary(voxel, world, forward, inverse) {
    var reference = voxel.map(function(value) {
      var grid = Math.round(2 * value) / 2;
      if (Math.abs(grid - value) <= 1e-10) return grid;
      var fraction = Math.fround(value);
      return Math.abs(fraction - value) <= 1e-10 ? fraction : null;
    });
    var point = reference.map(function(v, i) { return v === null ? voxel[i] : v; });
    var residual = forward.map(function(row, i) {
      return world[i] - (dot(row, point[0], point[1], point[2]) + row[3]);
    });
    return voxel.map(function(value, i) {
      if (!nearHalf(value)) return Math.round(value) + 0;
      var delta = 0, magnitude = 0;
      for (var j = 0; j < 3; j++) {
        if (!inverse[i][j] || !residual[j]) continue;
        // An arbitrary companion coordinate may itself have inverse error.
        for (var k = 0; k < 3; k++) {
          if (forward[j][k] && reference[k] === null) {
            var tolerance = Math.min(1e-10, 4 * Number.EPSILON * Math.max(1, Math.abs(value)));
            return Math.floor(value) + (Math.floor(value) + 0.5 - value > tolerance ? 0 : 1);
          }
        }
        var part = inverse[i][j] * residual[j];
        delta += part;
        magnitude += Math.abs(part);
      }
      return Math.floor(value) + (delta < -4 * Number.EPSILON * magnitude ? 0 : 1);
    });
  }

  /*
   * Create a volume object given a header and some byte data that
   * represents the voxels. Format-specific functions have to be
   * used to create the header and byte_data, but this function
   * combines the information into the generic data structure used
   * elsewhere in the volume viewer.
   */
  VolumeViewer.createVolume = function(header, native_data) {
    var image_creation_context = document.createElement("canvas").getContext("2d");
    var cached_slices = {};

    // Populate the header with the universal fields.
    finishHeader(header);
    var panels = ["xspace", "yspace", "zspace"];
    var panelIndex = header.order.map(function(axis) { return panels.indexOf(axis); });

    var volume = {
      position: {},
      current_time: 0,
      data: native_data,
      header: header,
      intensity_min: 0,
      intensity_max: 255,
      // Compare against the cached native plane without fetching another
      // slice. Position and playback may already be ahead of the raster.
      matchesSlice: function(slice) {
        var frames = cached_slices[slice.axis];
        var planes = frames && frames[volume.current_time || 0];
        return !!planes && planes[volume.position[slice.axis]] === slice;
      },
      slice: function(axis, slice_num, time) {
        slice_num = slice_num === undefined ? volume.position[axis] : slice_num;
        time = time === undefined ? volume.current_time : time;

        var header = volume.header;

        if(header.order === undefined ) {
          return null;
        }

        time = time || 0;

        cached_slices[axis] = cached_slices[axis] || [];
        cached_slices[axis][time] =  cached_slices[axis][time] || [];

        if(cached_slices[axis][time][slice_num] !== undefined) {
          return cached_slices[axis][time][slice_num];
        }

        var time_offset = header.time ? time * header.time.offset : 0;

        var axis_space = header[axis];
        var width_space = axis_space.width_space;
        var height_space = axis_space.height_space;

        var width = axis_space.width;
        var height = axis_space.height;

        var axis_space_offset = axis_space.offset;
        var width_space_offset = width_space.offset;
        var height_space_offset = height_space.offset;

        // Calling the volume data's constructor guarantees that the
        // slice data buffer has the same type as the volume.
        //
        var slice_data = new volume.data.constructor(width * height);

        var slice;

        // Rows and colums of the result slice.
        var row, col;

        // Indexes into the volume, relative to the slice.
        // NOT xspace, yspace, zspace coordinates!!!
        var x, y, z;

        // Linear offsets into volume considering an
        // increasing number of axes: (t) time,
        // (z) z-axis, (y) y-axis, (x) x-axis.
        var tz_offset, tzy_offset, tzyx_offset;

        // Whether the dimension steps positively or negatively.
        var x_positive = width_space.step  > 0;
        var y_positive = height_space.step > 0;

        // iterator for the result slice.
        var i = 0;

        z = displayIndex(axis_space, slice_num);
        if (z >= 0 && z < axis_space.space_length) {
          tz_offset = time_offset + z * axis_space_offset;

          for (row = height - 1; row >= 0; row--) {
            y = y_positive ? row : height - row - 1;
            tzy_offset = tz_offset + y * height_space_offset;

            for (col = 0; col < width; col++) {
              x = x_positive ? col : width - col - 1;
              tzyx_offset = tzy_offset + x * width_space_offset;

              slice_data[i++] = volume.data[tzyx_offset];
            }
          }
        }

        slice = {
          axis: axis,
          data: slice_data,
          width_space: width_space,
          height_space: height_space,
          width: width,
          height: height
        };

        cached_slices[axis][time][slice_num] = slice;

        return slice;
      },

      // With direction columns C, world = C * (start + step * voxel).
      // Recover each axis as (C^-1 * world - start) / step. The transpose
      // only works for orthonormal columns, which excludes sheared grids.
      saveOriginAndTransform: function(header, matrix) {
        var rows = VolumeViewer.utils.inverseDirections(header);
        if (!rows) throw new RangeError("Invalid or ill-conditioned volume transform");
        var x = header.xspace, y = header.yspace, z = header.zspace;
        var origin = [x, y, z].map(function(axis, i) {
          var coordinate = matrix ? matrix[i][3] : x.start * x.direction_cosines[i] + y.start * y.direction_cosines[i] +
            z.start * z.direction_cosines[i];
          rows[i] = rows[i].map(function(component) { return component / axis.step; });
          rows[i].push(-axis.start / axis.step);
          if (!isFinite(coordinate) || !rows[i].every(isFinite)) {
            throw new RangeError("Invalid volume origin or step");
          }
          return coordinate;
        });
        header.voxel_origin = { x: origin[0], y: origin[1], z: origin[2] };
        header.w2v = rows;
        // Preserve original NIfTI and MGH columns. Reconstructing them from
        // normalized directions can shift a half voxel by a rounding error.
        header.v2w = matrix || origin.map(function(t, i) {
          return [x.step * x.direction_cosines[i], y.step * y.direction_cosines[i],
            z.step * z.direction_cosines[i], t];
        });
      },

      getSliceImage: function(slice, zoom, contrast, brightness) {
        zoom = zoom || 1;

        var color_map = volume.color_map;
        var error_message;

        if (!color_map && volume.header.datatype !== "rgb8") {
          error_message = "No color map set for this volume. Cannot render slice.";
          volume.triggerEvent("error", error_message);
          throw new Error(error_message);
        }

        var xstep = slice.width_space.step;
        var ystep = slice.height_space.step;
        var target_width = VolumeViewer.utils.sliceExtent(slice.width, xstep, zoom);
        var target_height = VolumeViewer.utils.sliceExtent(slice.height, ystep, zoom);
        var source_image = image_creation_context.createImageData(slice.width, slice.height);
        var target_image = image_creation_context.createImageData(target_width, target_height);

        if (volume.header.datatype === 'rgb8') {
          var tmp = new Uint8ClampedArray(slice.data.buffer);
          source_image.data.set(tmp, 0);
        }
        else {
          color_map.mapColors(slice.data, {
            min: volume.intensity_min,
            max: volume.intensity_max,
            contrast: contrast,
            brightness: brightness,
            destination: source_image.data
          });
        }

        target_image.data.set(
          VolumeViewer.utils.nearestNeighbor(
            source_image.data,
            source_image.width,
            source_image.height,
            target_width,
            target_height,
            {block_size: 4}
          )
        );

        return target_image;
      },

      getIntensityValue: function(i, j, k, time) {
        var header = volume.header;
        var vc = volume.getVoxelCoords();
        i = i === undefined ? vc.i : i;
        j = j === undefined ? vc.j : j;
        k = k === undefined ? vc.k : k;
        time = time === undefined ? volume.current_time : time;

        if (i < 0 || i >= header[header.order[0]].space_length ||
            j < 0 || j >= header[header.order[1]].space_length ||
            k < 0 || k >= header[header.order[2]].space_length) {
          return 0;
        }
        var time_offset = header.time ? time * header.time.offset : 0;
        var xyzt_offset = (i * header[header.order[0]].offset +
                           j * header[header.order[1]].offset +
                           k * header[header.order[2]].offset +
                           time_offset);
        return volume.data[xyzt_offset];
      },

      getVoxelCoords: function() {
        var header = volume.header;
        var order = header.order;
        return {
          i: displayIndex(header[order[0]], volume.position[order[0]]),
          j: displayIndex(header[order[1]], volume.position[order[1]]),
          k: displayIndex(header[order[2]], volume.position[order[2]])
        };
      },

      setVoxelCoords: function(i, j, k) {
        var order = volume.header.order;
        volume.position[order[0]] = displayIndex(volume.header[order[0]], i);
        volume.position[order[1]] = displayIndex(volume.header[order[1]], j);
        volume.position[order[2]] = displayIndex(volume.header[order[2]], k);
      },

      getWorldCoords: function() {
        var voxel = volume.getVoxelCoords();

        return volume.voxelToWorld(voxel.i, voxel.j, voxel.k);
      },

      setWorldCoords: function(x, y, z) {
        var voxel = volume.worldToVoxel(x, y, z);

        volume.setVoxelCoords(voxel.i, voxel.j, voxel.k);
      },

      // The matrices use panel X,Y,Z. The cursor and samples use header.order.
      voxelToWorld: function(i, j, k) {
        var point = [];
        point[panelIndex[0]] = i;
        point[panelIndex[1]] = j;
        point[panelIndex[2]] = k;
        function project(row) { return dot(row, point[0], point[1], point[2]) + row[3]; }
        return { x: project(header.v2w[0]), y: project(header.v2w[1]), z: project(header.v2w[2]) };
      },

      worldToVoxel: function(x, y, z) {
        var rows = header.w2v;
        var origin = header.voxel_origin;
        var dx = x - origin.x, dy = y - origin.y, dz = z - origin.z;
        var a = dot(rows[0], dx, dy, dz);
        var b = dot(rows[1], dx, dy, dz);
        var c = dot(rows[2], dx, dy, dz);
        var point = nearHalf(a) || nearHalf(b) || nearHalf(c) ?
          roundBoundary([a, b, c], [x, y, z], header.v2w, rows) :
          [Math.round(a) + 0, Math.round(b) + 0, Math.round(c) + 0];
        return { i: point[panelIndex[0]], j: point[panelIndex[1]], k: point[panelIndex[2]] };
      },
      getVoxelMin: function() {
        return volume.header.voxel_min;
      },
      getVoxelMax: function() {
        return volume.header.voxel_max;
      },
      /* given a width and height (from the panel), this function returns the "best"
       * single zoom level that will guarantee that the image fits exactly into the
       * current panel.
       */
      getPreferredZoom: function(width, height) {
        var header = volume.header;
        var x_fov = header.xspace.space_length * Math.abs(header.xspace.step);
        var y_fov = header.yspace.space_length * Math.abs(header.yspace.step);
        var z_fov = header.zspace.space_length * Math.abs(header.zspace.step);
        var xw = width / x_fov;
        var yw = width / y_fov;
        var yh = height / y_fov;
        var zh = height / z_fov;
        return Math.min(yw, xw, zh, yh);
      }
    };
    return volume;
  };

  VolumeViewer.utils.scanDataRange = function(native_data, header) {
    var d = 0;
    var n_min = +Infinity;
    var n_max = -Infinity;

    for (d = 0; d < native_data.length; d++) {
      var value = native_data[d];
      if (value > n_max)
        n_max = value;
      if (value < n_min)
        n_min = value;
    }
    header.voxel_min = n_min;
    header.voxel_max = n_max;
  };

  var minc_types = {
    int8: Int8Array, int16: Int16Array, int32: Int32Array,
    uint8: Uint8Array, uint16: Uint16Array, uint32: Uint32Array,
    float32: Float32Array, float64: Float64Array,
    rgb8: Uint32Array // One packed colour per voxel.
  };

  function createMincData(header, raw_data) {
    var DataType = minc_types[header.datatype];
    var native_data = new DataType(raw_data);
    var frames = header.time ? header.time.space_length : 1;
    var count = header.xspace.space_length * header.yspace.space_length * header.zspace.space_length * frames;
    if (native_data.length < count) {
      throw new RangeError("Truncated MINC voxel data");
    }
    VolumeViewer.utils.scanDataRange(native_data, header);
    return native_data;
  }

  function createMincVolume(header, raw_data, callback){
    var volume = VolumeViewer.createVolume(header,
                                           createMincData(header, raw_data));
    volume.type = "minc";

    volume.saveOriginAndTransform(header);
    volume.intensity_min = header.voxel_min;
    volume.intensity_max = header.voxel_max;
    if (BrainBrowser.utils.isFunction(callback)) {
      callback(volume);
    }
  }

  /*
   * Creates common fields all headers must contain.
   */
  function finishHeader(header) {
    header.xspace.name = "xspace";
    header.yspace.name = "yspace";
    header.zspace.name = "zspace";

    header.xspace.width_space  = header.yspace;
    header.xspace.width        = header.yspace.space_length;
    header.xspace.height_space = header.zspace;
    header.xspace.height       = header.zspace.space_length;

    header.yspace.width_space  = header.xspace;
    header.yspace.width        = header.xspace.space_length;
    header.yspace.height_space = header.zspace;
    header.yspace.height       = header.zspace.space_length;

    header.zspace.width_space  = header.xspace;
    header.zspace.width        = header.xspace.space_length;
    header.zspace.height_space = header.yspace;
    header.zspace.height       = header.yspace.space_length;

    if (header.voxel_min === undefined)
      header.voxel_min = 0;
    if (header.voxel_max === undefined)
      header.voxel_max = 255;
  }

  // Keep accepting decimal strings. Require the whole value so a
  // partial field cannot silently change a stride or world coordinate.
  function number(value) {
    if (typeof value === "string" && /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(value.trim())) {
      value = Number(value);
    }
    if (!Number.isFinite(value)) throw new RangeError("Invalid MINC dimension value");
    return value;
  }

  function readLength(axis) {
    var size = axis && number(axis.space_length);
    if (!Number.isSafeInteger(size) || size < 1) throw new RangeError("Invalid MINC dimension length");
    axis.space_length = size;
  }

  function parseHeader(header_text, fail) {
    var header;
    try {
      header = JSON.parse(header_text);
    } catch (error) {
      fail("Invalid MINC header JSON.");
    }

    var spatial = ["xspace", "yspace", "zspace"];
    var order = header && header.order;
    if (Array.isArray(order) && order[0] === "time" && header.time) order = order.slice(1);
    if (!Array.isArray(order) || order.length !== 3 || !spatial.every(function(name) { return order.includes(name); })) {
      throw new RangeError("Invalid MINC dimension order");
    }
    header.order = order;

    header.datatype = header.datatype || "uint8";
    if (typeof header.datatype !== "string" || !Object.prototype.hasOwnProperty.call(minc_types, header.datatype)) {
      fail("Unsupported MINC data type.");
    }

    spatial.forEach(function(name, index) {
      var axis = header[name];
      readLength(axis);
      axis.start = number(axis.start);
      axis.step = number(axis.step);
      var direction = axis.direction_cosines;
      if (direction === undefined) {
        direction = [0, 0, 0];
        direction[index] = 1;
      }
      if (!Array.isArray(direction) || direction.length !== 3) throw new RangeError("Invalid MINC direction");
      axis.direction_cosines = direction.map(number);
    });

    /* Incrementation offsets for each dimension of the volume.
     * Note that this somewhat format-specific, so it does not
     * belong in the generic "createVolume()" code.
     */
    header[header.order[0]].offset = header[header.order[1]].space_length * header[header.order[2]].space_length;
    header[header.order[1]].offset = header[header.order[2]].space_length;
    header[header.order[2]].offset = 1;

    if (header.time != null) {
      readLength(header.time);
      if (header.time.start !== undefined) header.time.start = number(header.time.start);
      if (header.time.step !== undefined) header.time.step = number(header.time.step);
      header.time.offset = header.xspace.space_length * header.yspace.space_length * header.zspace.space_length;
    }

    return header;
  }

}());
