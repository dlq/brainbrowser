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
    var parsed;
    try {
      parsed = parse(e.data.data);
    } catch (error) {
      self.postMessage({ error: true, error_message: "Invalid Wavefront OBJ mesh." });
      return;
    }
    self.postMessage(parsed.result, parsed.transfer);
  });

  function coordinate(token) {
    var value = Math.fround(Number(token));
    if (!Number.isFinite(value) || !/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(token)) {
      throw new Error("Invalid coordinate.");
    }
    return value;
  }

  function index(token, count) {
    var value = Number(token);
    if (!Number.isSafeInteger(value) || !/^[+-]?\d+$/.test(token) || value === 0 || value < -count) {
      throw new Error("Invalid OBJ index.");
    }
    // Negative references are relative to the records at this face.
    // Check positive references once the full object has been read.
    return value < 0 ? count + value : value - 1;
  }

  // A missing normal on one face must not borrow an authored normal from
  // another face sharing the vertex. Use the triangle's winding instead.
  function faceNormal(vertices, ids, start, normals) {
    var a = ids[start] * 3, b = ids[start + 1] * 3, c = ids[start + 2] * 3;
    var ux = vertices[b] - vertices[a], vx = vertices[c] - vertices[a];
    var uy = vertices[b + 1] - vertices[a + 1], vy = vertices[c + 1] - vertices[a + 1];
    var uz = vertices[b + 2] - vertices[a + 2], vz = vertices[c + 2] - vertices[a + 2];
    var x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    var length = Math.hypot(x, y, z) || 1;
    var id = normals.length / 3;
    normals.push(Math.fround(x / length), Math.fround(y / length), Math.fround(z / length));
    return id;
  }

  function parse(data) {
    var current_shape;
    var vertices = [];
    var texture_coords = [];
    var texture_count = 0;
    var wavefront_normals = [];
    var wavefront_shapes = [];
    var normals;
    var line;
    var line_marker;
    var line_length;
    var i, n, k, count;
   
    var result = {};
    var transfer = [];
    result.shapes = [];


    function corner(token) {
      var fields = token.split("/");
      if (fields.length > 3) throw new Error("Invalid face element.");
      current_shape.indices.push(index(fields[0], vertices.length / 3));
      current_shape.texture_indices.push(fields[1] ? index(fields[1], texture_count) : null);
      current_shape.normal_indices.push(fields[2] ? index(fields[2], wavefront_normals.length / 3) : null);
    }

    data = data.split("\n");
    current_shape = {indices: [], texture_indices:[], normal_indices: []};
    wavefront_shapes.push(current_shape);
    for(i = 0, count = data.length; i < count; i++) {
      line = data[i].split("#", 1)[0].trim().split(/\s+/);
      line_marker = line[0];
      line_length = line.length;
  
      switch(line_marker) {
        case "o":
        case "g":
          current_shape = {name: line[1], indices: [], texture_indices:[], normal_indices: []};
          wavefront_shapes.push(current_shape);
          break;
        case "v":
          vertices.push(coordinate(line[1]), coordinate(line[2]), coordinate(line[3]));
          break;
        case "vt":
          if (line_length < 2) throw new Error("Missing texture coordinates.");
          texture_count++;
          for(n = 1; n < line_length; n++){
            texture_coords.push(coordinate(line[n]));
          }
          break;
        case "vn":
          wavefront_normals.push(coordinate(line[1]), coordinate(line[2]), coordinate(line[3]));
          break;
        case "f":
          if (line_length < 4) throw new Error("Incomplete face.");
          for (k = 2; k < line_length - 1; k++){
            corner(line[1]);
            corner(line[k]);
            corner(line[k + 1]);
          }
          break;
      }
    }
  
    if (!vertices.length) throw new Error("Missing vertices.");
    result.type = "polygon";
    result.vertices = new Float32Array(vertices);
    transfer.push(result.vertices.buffer);

    // Unreferenced vn records leave Three.js free to generate normals.
    // Only file records may satisfy references, even after filling gaps.
    var declared = wavefront_normals.length / 3;
    if (wavefront_shapes.some(function(group) {
      return group.normal_indices.some(function(id) { return id !== null; });
    })) {
      normals = new Float32Array(vertices.length);
    }

    wavefront_shapes.forEach(function(wavefront_shape) {
      var shape = {};
      var vi, ni;

      if (wavefront_shape.indices.some(function(id) { return id >= vertices.length / 3; }) ||
          wavefront_shape.normal_indices.some(function(id) { return id !== null && id >= declared; }) ||
          wavefront_shape.texture_indices.some(function(id) { return id !== null && id >= texture_count; })) {
        throw new Error("OBJ index outside its attribute array.");
      }
      shape.indices = new Uint32Array(wavefront_shape.indices);
      transfer.push(shape.indices.buffer);

      if (normals) {
        var ids = wavefront_shape.normal_indices;
        for (i = 0, count = ids.length; i < count; i++) {
          if (ids[i] === null) {
            var start = i - i % 3;
            var generated = faceNormal(vertices, wavefront_shape.indices, start, wavefront_normals);
            for (var j = i; j < start + 3; j++) {
              if (ids[j] === null) ids[j] = generated;
            }
          }
          vi = wavefront_shape.indices[i] * 3;
          ni = ids[i] * 3;
          normals[vi] = wavefront_normals[ni];
          normals[vi + 1] = wavefront_normals[ni + 1];
          normals[vi + 2] = wavefront_normals[ni + 2];
        }
      }

      if (wavefront_shape.texture_indices.some(function(id) { return id !== null; })) {
        shape.texture_indices = new Uint32Array(wavefront_shape.texture_indices);
        transfer.push(shape.texture_indices.buffer);
      }

      result.shapes.push(shape);
    });

    if (normals) {
      // OBJ positions and normals have independent indices. Keep the usual
      // vertex array when it represents every corner. On a hard edge, carry
      // the affected shape's own normals without changing any vertex IDs.
      wavefront_shapes.forEach(function(group, g) {
        var seam = group.normal_indices.some(function(id, corner) {
          var v = group.indices[corner] * 3, n = id * 3;
          return normals[v] !== wavefront_normals[n] || normals[v + 1] !== wavefront_normals[n + 1] ||
            normals[v + 2] !== wavefront_normals[n + 2];
        });
        if (!seam) return;
        var corners = new Float32Array(group.indices.length * 3);
        group.normal_indices.forEach(function(id, corner) {
          for (var c = 0; c < 3; c++) corners[3 * corner + c] = wavefront_normals[3 * id + c];
        });
        result.shapes[g].cornerNormals = corners;
        transfer.push(corners.buffer);
      });
      result.normals = normals;
      transfer.push(result.normals.buffer);
    }

    if (texture_coords.length > 0) {
      result.texture_coords = new Float32Array(texture_coords);
      transfer.push(result.texture_coords.buffer);
    }

    return {
      result: result,
      transfer: transfer
    };
  }
})();

