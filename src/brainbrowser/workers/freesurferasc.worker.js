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
    var result;
    try {
      result = parse(e.data.data);
    } catch (error) {
      self.postMessage({ error: true, error_message: "Invalid FreeSurfer ASCII mesh." });
      return;
    }
    var transfer = [
      result.vertices.buffer,
      result.shapes[0].indices.buffer
    ];

    self.postMessage(result, transfer);
  });
  
  function integer(token) {
    var value = Number(token);
    if (!Number.isSafeInteger(value) || !/^\+?\d+$/.test(token)) throw new Error("Invalid integer.");
    return value;
  }

  function parse(data) {
    var vertices, indices;
    var counts;
    var vertex_count;
    var face_count;
    var line;
    var i, j, index;
    
    var result = {};

    data = data.trimEnd().split("\n");
    
    counts = data[1].trim().split(/\s+/);
    vertex_count = integer(counts[0]);
    face_count = integer(counts[1]);
    // Each vertex and triangle occupies one row, with an optional fourth field.
    if (vertex_count < 1 || face_count < 1 || vertex_count + face_count !== data.length - 2) {
      throw new Error("Invalid vertex or triangle count.");
    }

    vertices = new Float32Array(vertex_count * 3);
    indices = new Uint32Array(face_count * 3);

    for (i = 0; i < vertex_count; i++) {
      line = data[i+2].trim().split(/\s+/);

      for (j = 0; j < 3; j++) {
        vertices[i * 3 + j] = Number(line[j]);
        if (!Number.isFinite(vertices[i * 3 + j]) || !/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(line[j])) {
          throw new Error("Invalid vertex.");
        }
      }
    }
    
    for (i = 0; i < face_count; i++) {
      line = data[i + vertex_count + 2].trim().split(/\s+/);
      
      for (j = 0; j < 3; j++) {
        index = integer(line[j]);
        if (index >= vertex_count) {
          throw new Error("Invalid triangle index.");
        }
        indices[i * 3 + j] = index;
      }
    }
    
    result.type = "polygon";
    result.vertices = vertices;
    result.shapes = [
      {
        indices: indices
      }
    ];

    return result;
  }
})();

