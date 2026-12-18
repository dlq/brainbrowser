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
    var data = e.data;
    var shapes = data.shapes;
    var verts = data.vertices;
    var norms = data.normals;
    var colors = data.colors;
    var transfer = [verts.buffer];
    var i, count;
    var shape;

    for (i = 0, count = shapes.length; i < count; i++) {
      shape = shapes[i];
      transfer.push(shape.indices.buffer);
      // Wavefront files can begin with an empty default group.
      if (!shape.indices.length) continue;
      try {
        shape.unindexed = deindex(data, shape);
      } catch (error) {
        self.postMessage({ error: true, error_message: "Invalid indexed mesh." });
        return;
      }
      transfer.push(shape.unindexed.position.buffer, shape.unindexed.color.buffer);
      if (shape.unindexed.normal) transfer.push(shape.unindexed.normal.buffer);
    }

    if (norms) {
      transfer.push(norms.buffer);
    }

    if (colors) {
      transfer.push(colors.buffer);
    }

    data.deindexed = true;

    self.postMessage(data, transfer);
  });

  function deindex(data, shape) {
    var indices = shape.indices;
    var verts = data.vertices;
    var norms = data.normals;
    var colors = shape.color || data.colors;
    var corners = shape.cornerNormals;
    var count = indices.length;
    var vertices = verts.length / 3;
    var by_corner = shape.color && colors.length === count * 4;
    var min = [Infinity, Infinity, Infinity];
    var max = [-Infinity, -Infinity, -Infinity];
    var i, c, vertex, color, value;

    if (!Number.isInteger(vertices) || count % (data.type === "line" ? 2 : 3) ||
        (norms && norms.length && norms.length !== verts.length) ||
        (corners && (!ArrayBuffer.isView(corners) || corners.length !== count * 3 || !corners.every(Number.isFinite))) ||
        (!by_corner && colors.length !== 4 && colors.length !== vertices * 4)) {
      throw new Error("Invalid mesh attribute count.");
    }

    var result = {
      position: new Float32Array(count * 3),
      normal: corners || (norms && norms.length ? new Float32Array(count * 3) : null),
      color: new Float32Array(count * 4)
    };

    // Expand each corner once, including the two ends of line segments.
    // Only a shape-local palette can supply one RGBA tuple per corner.
    for (i = 0; i < count; i++) {
      vertex = indices[i];
      if (!Number.isSafeInteger(vertex) || vertex < 0 || vertex >= vertices) {
        throw new Error("Invalid mesh index.");
      }
      for (c = 0; c < 3; c++) {
        value = verts[vertex * 3 + c];
        min[c] = Math.min(min[c], value);
        max[c] = Math.max(max[c], value);
        result.position[i * 3 + c] = value;
        if (result.normal && !corners) result.normal[i * 3 + c] = norms[vertex * 3 + c];
      }
      color = colors.length === 4 ? 0 : (by_corner ? i : vertex) * 4;
      for (c = 0; c < 4; c++) result.color[i * 4 + c] = colors[color + c];
    }

    shape.centroid = {
      x: (min[0] + max[0]) / 2,
      y: (min[1] + max[1]) / 2,
      z: (min[2] + max[2]) / 2
    };
    return result;
  }
})();
