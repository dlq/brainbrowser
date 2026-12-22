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
* @author: Nicolas Kassis
* @author: Tarek Sherif
*/

(function() {
  "use strict";

  self.addEventListener("message", function(e) {
    try {
      var result = parse(e.data.data, e.data.options || {});
      var transfer = [result.vertices.buffer, result.colors.buffer];
      if (result.normals) transfer.push(result.normals.buffer);
      result.shapes.forEach(function(shape) { transfer.push(shape.indices.buffer); });
      self.postMessage(result, transfer);
    } catch (error) {
      self.postMessage({ error: true, error_message: error.message || "Invalid MNI OBJ data." });
    }
  });

  function parse(data, options) {
    // Count first to validate sizes before allocation, without retaining one
    // string per coordinate, colour or index for the lifetime of the parse.
    if (typeof data !== "string") throw new Error("Invalid MNI OBJ data.");
    var tokens = /\S+/g;
    var remaining = 0;
    while (tokens.test(data)) remaining++;

    function token() {
      if (!remaining) throw new Error("Truncated MNI OBJ data.");
      remaining--;
      return tokens.exec(data)[0];
    }

    function number(integral) {
      var text = token();
      if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(text)) {
        throw new Error("Invalid MNI OBJ number.");
      }
      // Check nonzero fractional digits before Number can round an ID.
      if (integral && /[.eE]/.test(text)) {
        var parts = text.split(/[eE]/);
        var places = (parts[0].split(".")[1] || "").length - Number(parts[1] || 0);
        if (places > 0 && /[1-9]/.test(parts[0].replace(".", "").slice(-places))) {
          throw new Error("Invalid MNI OBJ count or index.");
        }
      }
      var value = +text;
      if (!integral && !Number.isFinite(value)) throw new Error("Invalid MNI OBJ number.");
      return value;
    }

    function integer(min, max) {
      var value = number(true);
      if (!Number.isSafeInteger(value) || value < min || value > max) {
        throw new Error("Invalid MNI OBJ count or index.");
      }
      return value;
    }

    function floats(count) {
      if (count > remaining) throw new Error("Truncated MNI OBJ data.");
      var array = new Float32Array(count);
      for (var n = 0; n < count; n++) {
        array[n] = number();
        if (!Number.isFinite(array[n])) throw new Error("MNI OBJ number out of range.");
      }
      return array;
    }

    var kind = token();
    var polygon = kind === "P" || kind === "polygon";
    if (!polygon && kind !== "L" && kind !== "line") {
      throw new Error("Expected an MNI polygon or line object.");
    }

    var properties = polygon ? {
      ambient: number(), diffuse: number(), specular_reflectance: number(),
      specular_scattering: number(), transparency: number()
    } : { width: number() };
    var vertexCount = integer(1, remaining);
    var vertices = floats(vertexCount * 3);
    var normals = polygon ? floats(vertexCount * 3) : undefined;
    var items = integer(1, remaining);
    var flag = integer(0, 2);
    var colors = floats(4 * [1, items, vertexCount][flag]);

    // Each end index is the cumulative count of vertex IDs through this item.
    var count = remaining - items;
    if (count < items * (polygon ? 3 : 2)) throw new Error("Incomplete MNI OBJ indices.");
    var ends = new Uint32Array(items);
    var start = 0, i, j;
    for (i = 0; i < items; i++) {
      var end = integer(start + (polygon ? 3 : 2), count);
      if (polygon && end !== start + 3) throw new Error("Expected MNI OBJ triangles.");
      ends[i] = end;
      start = end;
    }
    if (start !== count) throw new Error("Incorrect MNI OBJ index count.");
    var indices = new Uint32Array(count);
    for (i = 0; i < count; i++) indices[i] = integer(0, vertexCount - 1);
    var itemColors, cornerColors;
    if (flag === 1) {
      itemColors = colors;
      colors = vertexColors(colors, ends, indices, vertexCount, !polygon);
    }

    if (!polygon) {
      // Emit adjacent pairs inside each line, never across line boundaries.
      var pairs = new Uint32Array(2 * (count - items));
      // Keep file vertex IDs. Only expand the render palette when two
      // polylines assign different colours to the same vertex.
      if (!colors) cornerColors = new Float32Array(pairs.length * 4);
      var out = 0;
      start = 0;
      for (i = 0; i < items; i++) {
        for (j = start + 1; j < ends[i]; j++) {
          if (cornerColors) {
            cornerColors.set(itemColors.subarray(i * 4, i * 4 + 4), out * 4);
            cornerColors.set(itemColors.subarray(i * 4, i * 4 + 4), (out + 1) * 4);
          }
          pairs[out++] = indices[j - 1];
          pairs[out++] = indices[j];
        }
        start = ends[i];
      }
      indices = pairs;
      // The classic loader already expands shape-local corner palettes.
      // A neutral model palette avoids inventing a unique colour for a
      // vertex that belongs to differently coloured lines.
      if (cornerColors) colors = new Float32Array([0.7, 0.7, 0.7, 1]);
    }

    var split = polygon && !!options.split;
    if (split && items % 2) throw new Error("Expected two equal groups of MNI OBJ triangles.");
    return {
      type: polygon ? "polygon" : "line",
      surface_properties: properties,
      vertices: vertices,
      normals: normals,
      colors: colors,
      split: split,
      shapes: split ? [
        { indices: indices.slice(0, count / 2) },
        { indices: indices.slice(count / 2) }
      ] : [cornerColors ? { indices: indices, color: cornerColors } : { indices: indices }]
    };
  }

  // Indexed rendering has one colour per vertex. Do not silently overwrite
  // a shared vertex when its incident faces have incompatible colours.
  function vertexColors(colors, ends, indices, count, allowCorners) {
    var result = new Float32Array(count * 4);
    var assigned = new Uint8Array(count);
    var cursor = 0;
    for (var i = 0; i < ends.length; i++) {
      while (cursor < ends[i]) {
        var vertex = indices[cursor++];
        for (var c = 0; c < 4; c++) {
          var value = colors[4 * i + c];
          var offset = 4 * vertex + c;
          if (assigned[vertex] && result[offset] !== value) {
            if (allowCorners) return null;
            throw new Error("Conflicting per-item colours at a shared MNI OBJ vertex.");
          }
          result[offset] = value;
        }
        assigned[vertex] = 1;
      }
    }
    return result;
  }
})();
