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

BrainBrowser.SurfaceViewer.modules.annotations = function(viewer) {
  "use strict";

  // Model identifiers are arbitrary strings. Keep one entry per original
  // vertex, independent of display names and object property names.
  var annotations = new Map();
  var marker_radius = 0.5;
  var marker_on_color = 0x00FF00;
  var marker_off_color = 0xFF0000;

  viewer.annotations = {
    /**
    * @doc function
    * @name viewer.annotations:add
    * @param {number} vertex The vertex number to be annotated.
    * @param {any} data Arbitrary data to be associated with the vertex.
    * @param {object} options Other options.
    *
    * @description
    * Add an annotation or replace the existing one at this model and vertex.
    * ```js
    * viewer.annotations.add(1234, { hello: true });
    * ```
    *
    * If more than one model has been loaded, a **model_name**
    * option can be provided to specify the model the vertex is 
    * associated with.
    * ```js
    * viewer.annotations.add(1234, { hello: true }, {
    *   model_name: "brain.obj"
    * });
    * ```
    */
    add: function(vertex, data, options) {
      var model = viewer.model_data.get(options && options.model_name);
      var vertices = model && model.vertices;
      vertex = vertexIndex(vertex);
      if (viewer.disposed || !vertices || vertex === null) return;
      // Three.js r69 silently turns missing or NaN coordinates into zero.
      var start = vertex * 3;
      if (!Number.isFinite(vertices[start]) || !Number.isFinite(vertices[start + 1]) ||
          !Number.isFinite(vertices[start + 2])) return;
      var name = model.name;
      var position = viewer.getVertex(vertex, { model_name: name });
      var pick = model.split && viewer.pickByVertex(vertex, { model_name: name });
      var marker = viewer.drawDot(position.x, position.y, position.z, marker_radius, marker_off_color);
      var note = { data: data, model_name: name, vertex: vertex, position: position, marker: marker };
      marker.userData.model_name = name;
      marker.userData.annotation_info = note;
      var notes = annotations.get(name);
      if (!notes) annotations.set(name, notes = new Map());
      var previous = notes.get(vertex);
      var entry = { note: note, shape: pick && pick.object };
      align(entry);
      notes.set(vertex, entry);
      if (!options || options.activate !== false) activate(note);
      // A disposal listener may edit this vertex again or clear the scene.
      if (previous) release(previous);
    },

    /**
    * @doc function
    * @name viewer.annotations:get
    * @param {number} vertex The vertex number of the annotation to be
    * retrieved.
    * @param {object} options Other options.
    *
    * @description
    * Retrieve a previously added annotation.
    * ```js
    * viewer.annotations.get(1234);
    * ```
    *
    * If more than one model has been loaded, a **model_name**
    * option can be provided to specify the model the vertex is 
    * associated with.
    * ```js
    * viewer.annotations.get(1234, {
    *   model_name: "brain.obj"
    * });
    * ```
    */
    get: function(vertex, options) {
      var notes = annotations.get(getModelName(options));
      var entry = notes && notes.get(vertexIndex(vertex));
      if (!entry) return null;
      if (!options || options.activate !== false) activate(entry.note);
      return entry.note;
    },

    /**
    * @doc function
    * @name viewer.annotations:remove
    * @param {number} vertex The vertex number of the annotation to be
    * removed.
    * @param {object} options Other options.
    *
    * @description
    * Remove a previously added annotation.
    * ```js
    * viewer.annotations.remove(1234);
    * ```
    *
    * If more than one model has been loaded, a **model_name**
    * option can be provided to specify the model the vertex is 
    * associated with.
    * ```js
    * viewer.annotations.remove(1234, {
    *   model_name: "brain.obj"
    * });
    * ```
    */
    remove: function(vertex, options) {
      var name = getModelName(options);
      var notes = annotations.get(name);
      vertex = vertexIndex(vertex);
      var entry = notes && notes.get(vertex);
      if (!entry) return null;
      notes.delete(vertex);
      if (!notes.size) annotations.delete(name);
      release(entry);
      return entry.note;
    },

    /**
    * @doc function
    * @name viewer.annotations:reset
    *
    * @description
    * Remove all previously added annotations, optionally limited to a model_name.
    * ```js
    * viewer.annotations.reset();
    * ```
    */
    reset: function(options) {
      if (options && options.model_name) {
        var notes = annotations.get(options.model_name);
        annotations.delete(options.model_name);
        if (notes) notes.forEach(release);
      } else {
        var old = annotations;
        annotations = new Map();
        old.forEach(function(entries) { entries.forEach(release); });
      }
    },

    // Split views rotate each hemisphere around its own centroid.
    reposition: function(model_name) {
      var notes = annotations.get(model_name);
      if (notes) notes.forEach(align);
    },

    /**
    * @doc function
    * @name viewer.annotations:activate
    * @param {number} vertex The vertex number of the 
    * annotation to activate.
    *
    * @description
    * Activate an annotation (color it with the "on"
    * color).
    * ```js
    * viewer.annotations.activate(1234);
    * ```
    * If more than one model has been loaded, a **model_name**
    * option can be provided to specify the model the vertex is 
    * associated with.
    * ```js
    * viewer.annotations.activate(1234, {
    *   model_name: "brain.obj"
    * });
    * ```
    */
    activate: function(vertex, options) {
      var notes = annotations.get(getModelName(options));
      var entry = notes && notes.get(vertexIndex(vertex));
      if (entry) activate(entry.note);
    },

    /**
    * @doc function
    * @name viewer.annotations:forEach
    * @param {function} callback Callback function to which
    * the annotations will be passed.
    *
    * @description
    * Iterate over annotations and pass them to a callback function.
    * ```js
    * viewer.annotations.forEach(function(annotation) {
    *   console.log(annotation.data);
    * });
    * ```
    */
    forEach: function(callback) {
      // Visit a snapshot so replacing a note in the callback cannot extend
      // the iteration indefinitely.
      var snapshot = [];
      annotations.forEach(function(notes) {
        notes.forEach(function(entry) { snapshot.push(entry.note); });
      });
      snapshot.forEach(function(note) { if (note.marker) callback(note); });
    },

    /**
    * @doc function
    * @name viewer.annotations:setMarkerOnColor
    * @param {number} color Hex number representing color for 
    * active annotation markers.
    *
    * @description
    * Set the color to be used for active annotation markers.
    * ```js
    * viewer.annotations.setMarkerOnColor(0xFF0000);
    * ```
    */
    setMarkerOnColor: function(color) {
      marker_on_color = color;
    },

    /**
    * @doc function
    * @name viewer.annotations:setMarkerOffColor
    * @param {number} color Hex number representing color for 
    * non-active annotation markers.
    *
    * @description
    * Set the color to be used for non-active annotation markers.
    * ```js
    * viewer.annotations.setMarkerOnColor(0x00FF00);
    * ```
    */
    setMarkerOffColor: function(color) {
      marker_off_color = color;
    },

    /**
    * @doc function
    * @name viewer.annotations:setMarkerRadius
    * @param {number} radius The radius to use for annotation
    * markers.
    *
    * @description
    * Set the radius to use for annotation markers.
    * ```js
    * viewer.annotations.setMarkerRadius(0.2);
    * ```
    */
    setMarkerRadius: function(radius) {
      marker_radius = radius;
    }
  };

  // Private functions

  function vertexIndex(value) {
    if (typeof value === "string" && /^\d+$/.test(value)) value = Number(value);
    return Number.isSafeInteger(value) && value >= 0 ? value : null;
  }

  function align(entry) {
    var shape = entry.shape;
    var note = entry.note;
    if (shape) {
      note.marker.position.copy(note.position).sub(shape.userData.centroid)
        .applyQuaternion(shape.quaternion).add(shape.position);
    }
  }

  function release(entry) {
    var marker = entry.note.marker;
    entry.note.marker = null;
    delete marker.userData.annotation_info;
    viewer.removeShape(marker);
    viewer.updated = true;
  }

  function activate(active) {
    viewer.annotations.forEach(function(note) {
      note.marker.material.color.setHex(note === active ? marker_on_color : marker_off_color);
    });
    viewer.updated = true;
  }

  function getModelName(options) {
    if (options && options.model_name) return options.model_name;
    // Replacing a model changes the scene order. Follow getVertex instead.
    var model = viewer.model_data.get();
    return model && model.name;
  }

};

