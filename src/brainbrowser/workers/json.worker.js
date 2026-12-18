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
* @author: Tarek Sherif
*/

(function() {
  "use strict";

  self.addEventListener("message", function(e) {
    var parsed;
    try {
      parsed = parseData(JSON.parse(e.data.data));
    } catch (error) {
      self.postMessage({ error: true, error_message: "Invalid JSON mesh." });
      return;
    }
    self.postMessage(parsed.result, parsed.transfer);
  });

  // A flat array or a group of complete tuples is valid. Never let a
  // short row borrow a coordinate or a vertex ID from its neighbour.
  function checkRows(data, width) {
    if (!Array.isArray(data)) throw new Error("Expected a mesh array.");
    var count = 0;
    for (var i = 0; i < data.length; i++) {
      if (Array.isArray(data[i])) {
        if (count % width) throw new Error("Incomplete mesh row.");
        checkRows(data[i], width);
      } else {
        count++;
      }
    }
    if (count % width) throw new Error("Incomplete mesh row.");
  }

  function vectors(data, normals) {
    checkRows(data, 3);
    var values = data.flat(Infinity);
    var i, result;
    // The legacy DBS mesh encodes missing normals as three "_NaN_" strings.
    if (normals) {
      for (i = 0; i < values.length; i += 3) {
        if (values[i] === "_NaN_" && values[i + 1] === "_NaN_" && values[i + 2] === "_NaN_") {
          values.fill(0, i, i + 3);
        }
      }
    }
    if (!values.length || !values.every(Number.isFinite)) {
      throw new Error("Invalid mesh coordinates.");
    }
    result = new Float32Array(values);
    if (!result.every(Number.isFinite)) throw new Error("Coordinate outside Float32 range.");
    return result;
  }

  function colors(data, vertices, corners) {
    var values = data.flat(Infinity);
    var result;
    if (values.length === 3 || (!corners && values.length === 3 * vertices)) {
      checkRows(data, 3);
      result = insertColorAlpha(values);
    } else if (values.length === 4 || values.length === 4 * vertices || values.length === 4 * corners) {
      checkRows(data, 4);
      result = new Float32Array(values);
    } else {
      throw new Error("Invalid colour count.");
    }
    if (!values.every(Number.isFinite) || !result.every(Number.isFinite)) throw new Error("Invalid colour.");
    return result;
  }

  function parseData(data) {
    var result = { name: data.name, type: data.type, shapes: [] };
    var transfer = [];

    result.vertices = vectors(data.vertices);
    transfer.push(result.vertices.buffer);

    data.colors = data.colors || data.color;

    if (data.colors) {
      result.colors = colors(data.colors, result.vertices.length / 3);
      transfer.push(result.colors.buffer);
    }

    if (data.normals) {
      result.normals = vectors(data.normals, true);
      if (result.normals.length !== result.vertices.length) throw new Error("Invalid normal count.");
      transfer.push(result.normals.buffer);
    }

    if (data.shapes === undefined) {
      data.shapes = [];
    }

    if (data.indices) {
      data.shapes.push({ indices: data.indices, one_indexed: data.one_indexed });
    }

    data.shapes.forEach(function(shape) {
      if (![undefined, false, true, 0, 1].includes(shape.one_indexed)) {
        throw new Error("Invalid mesh index base.");
      }
      checkRows(shape.indices, data.type === "line" ? 2 : 3);
      var values = shape.indices.flat(Infinity);
      var base = shape.one_indexed ? 1 : 0;
      var i, indices;

      for (i = 0; i < values.length; i++) {
        // Validate before Uint32 conversion can wrap or truncate the index.
        if (!Number.isSafeInteger(values[i]) || values[i] < base || values[i] >= result.vertices.length / 3 + base) {
          throw new Error("Invalid mesh index.");
        }
        values[i] -= base;
      }
      indices = new Uint32Array(values);
      transfer.push(indices.buffer);

      shape.color = shape.color || shape.colors;

      if (shape.color) {
        shape.color = colors(shape.color, result.vertices.length / 3, indices.length);
        transfer.push(shape.color.buffer);
      }
      
      result.shapes.push({ name: shape.name, indices: indices, color: shape.color });
    });

    return {
      result: result,
      transfer: transfer
    };
  }

  function insertColorAlpha(data_colors) {
    var colors;
    var i, ri, count;

    colors = new Float32Array(data_colors.length * 4 / 3);
    i = ri = 0;
    count = data_colors.length;

    while (i < count) {
      colors[ri++] = data_colors[i++];
      colors[ri++] = data_colors[i++];
      colors[ri++] = data_colors[i++];
      colors[ri++] = 1.0;
    }

    return colors;
  }

})();

