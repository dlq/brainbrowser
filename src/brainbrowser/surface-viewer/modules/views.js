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

BrainBrowser.SurfaceViewer.modules.views = function(viewer) {
  "use strict";

  var THREE = BrainBrowser.SurfaceViewer.THREE;

  // View change functions
  var views = {
    medialView: function(model_data) {
      var model = viewer.model;

      if(model_data.split) {
        moveHalves(model_data, 100, Math.PI / 2);
        model.rotation.x -= Math.PI / 2;
      }
      else {
        model.rotation.x += Math.PI / 2;
        model.rotation.y += Math.PI;
        model.rotation.z += Math.PI / 2;
      }
    },

    lateralView: function(model_data) {
      var model = viewer.model;
      if(model_data.split) {
        moveHalves(model_data, 100, Math.PI / 2);
        model.rotation.x += Math.PI / 2;
        model.rotation.y += Math.PI;
      }
      else {
        model.rotation.x += Math.PI / 2;
        model.rotation.y += Math.PI;
        model.rotation.z -= Math.PI / 2;
      }
    },

    inferiorView: function() {
      viewer.model.rotation.y += Math.PI;
    },

    anteriorView: function() {
      viewer.resetView();
      viewer.model.rotation.x -= Math.PI / 2;
      viewer.model.rotation.z += Math.PI;
    },

    posteriorView : function() {
      viewer.resetView();
      viewer.model.rotation.x -= Math.PI / 2;
    }
  };

  /**
  * @doc function
  * @name viewer.views:setTransparency
  * @param {number} alpha The value to set the opacity to (between 0 and 1).
  * @param {objects} options currently the only supported option is **shape_name**
  *   which causes the transparency to apply only to the shape with the given name.
  *
  * @description
  * Change the opacity of an object in the scene.
  * ```js
  * viewer.setTransparency(0.5, {
  *   shape_name: "shape1"
  * });
  * ```
  */
  viewer.setTransparency = function(alpha, options) {
    options = options || {};

    var shape_name = options.shape_name;
    var shape = viewer.model.getObjectByName(shape_name);
    var shapes, material, wireframe;

    if (shape) {
      shapes = [shape];
    } else {
      shapes = viewer.model.children || [];
    }

    shapes.forEach(function(shape) {
      material = shape.material;
      material.opacity = alpha;

      if ((alpha === 1) || (alpha > 1)) {
        material.transparent = false;
      } else {
        material.transparent = true;
      }

      wireframe = shape.getObjectByName("__WIREFRAME__");
      if (wireframe) {
        wireframe.material.opacity = material.opacity;
        wireframe.material.transparent = material.transparent;
      }
    });

    viewer.updated = true;
  };

  /**
  * @doc function
  * @name viewer.views:setWireframe
  * @param {boolean} is_wireframe Is the viewer in wireframe mode?
  * @param {objects} options Options, which include the following:
  * * **shape_name**: which causes only the wireframe shape with the given name to be toggled.
  * * **keep_surface**: if true keep the surface when wireframe is toogled.
  * @description
  * Toggle/Untoggle the wireframe.
  * ```js
  * viewer.setWireframe(true, {
  *   shape_name: "shape1"
  * });
  * ```
  */
  viewer.setWireframe = function(is_wireframe, options) {
    if (viewer.disposed) return;
    options      = options || {};
    var keep_surface = options.keep_surface !== true ? false : true;

    var shape_name = options.shape_name;
    var shape = viewer.model.getObjectByName(shape_name);
    var shapes, wireframe;

    if (shape) {
      shapes = [shape];
    } else {
      shapes = viewer.model.children || [];
    }

    shapes.forEach(function(shape) {
      wireframe = shape.getObjectByName("__WIREFRAME__");
      if (wireframe) {
        toggleWireframe(shape, wireframe, is_wireframe, keep_surface);
      } else if (shape.userData.has_wireframe) {
        // Respect toggles made while this shape is waiting for its result.
        shape.userData.wireframe_visible = is_wireframe;
        shape.userData.keep_surface = keep_surface;
        if (is_wireframe && !shape.userData.creating_wireframe) createWireframe(shape);
      }
    });
  };

  /**
  * @doc function
  * @name viewer.views:setView
  * @param {string} view_name The name of the view to change to.
  * @param {string} model_name If more than one model file has been loaded, refer to the appropriate model
  * @description
  * Change to a given view of a split data set. (**Note:** this is
  * only effective for a split dataset, e.g. two hemispheres of a brain).
  * ```js
  * viewer.setView("lateral");
  * ```
  */
  viewer.setView = function(view_name, model_name) {
    var method_name = view_name + "View";
    var model_data = viewer.model_data.get(model_name);

    viewer.resetView();

    if(model_data && BrainBrowser.utils.isFunction(views[method_name])) {
      views[method_name](model_data);
    }

    viewer.updated = true;
  };

  /**
  * @doc function
  * @name viewer.views:separateHalves
  * @param {number} increment Amount of space to put between halves.
  * @description
  * Add space between two halves of a split dataset. (**Note:** this is
  * only effective for a split dataset, e.g. two hemispheres of a brain).
  * ```js
  * viewer.separateHalves(1.5);
  * ```
  *
  * If more than one model file has been loaded, refer to the appropriate
  * model using the **model_name** option:
  * ```js
  * viewer.separateHalves(1.5, { model_name: "brain.obj" });
  * ```
  */
  viewer.separateHalves = function(increment, options) {
    increment = increment || 1;
    options = options || {};
    var model_data = viewer.model_data.get(options.model_name);

    if (model_data && model_data.split) moveHalves(model_data, increment, 0);

    viewer.updated = true;
  };

  ////////////////////////////////////
  // PRIVATE FUNCTIONS
  ////////////////////////////////////

  function moveHalves(model_data, distance, angle) {
    viewer.model.children.forEach(function(shape) {
      if (shape.userData.model_name !== model_data.name) return;
      if (shape.name !== "left" && shape.name !== "right") return;
      var sign = shape.name === "left" ? -1 : 1;
      shape.position.x += sign * distance;
      shape.rotation.z += sign * angle;
    });
    if (viewer.annotations) viewer.annotations.reposition(model_data.name);
  }

  function createWireframe(shape) {
    var geometry = shape.geometry.attributes;
    var index = shape.geometry.index || geometry.index;
    var message = index ?
      { indices: index.array } :
      { positions: geometry.position.array, colors: geometry.color.array };
    // A replacement may remove this shape without clearing other models.
    var lifetime = new window.AbortController();
    function cancel() { lifetime.abort(); }
    shape.addEventListener("removed", cancel);
    shape.userData.creating_wireframe = true;
    viewer.runWorker("wireframe", message, function(data) {
      if (shape.parent !== viewer.model) return;
      var wire_geometry = new THREE.BufferGeometry();
      var material, wireframe;
      var position_buffer, color_buffer;

      if (data.positions) {
        position_buffer = new THREE.BufferAttribute(data.positions, 3);
      } else {
        position_buffer = geometry.position;
      }

      if (data.colors) {
        color_buffer = new THREE.BufferAttribute(data.colors, 4);
      } else {
        color_buffer = geometry.color;
      }

      wire_geometry.addAttribute("position", position_buffer);
      wire_geometry.addAttribute("color", color_buffer);

      if (data.indices) {
        wire_geometry.addAttribute("index", new THREE.BufferAttribute(data.indices, 1));
      }

      wire_geometry.attributes.color.needsUpdate = true;

      material = new THREE.LineBasicMaterial({ vertexColors: THREE.VertexColors });
      wireframe = new THREE.Line(wire_geometry, material, THREE.LinePieces);

      wireframe.name = "__WIREFRAME__";
      wireframe.material.visible = false;
      viewer.trackShape(wireframe);
      shape.add(wireframe);
      toggleWireframe(shape, wireframe, shape.userData.wireframe_visible, shape.userData.keep_surface);
    }, {
      signal: window.AbortSignal.any([viewer.model_signal, lifetime.signal]),
      release: function() {
        shape.removeEventListener("removed", cancel);
        shape.userData.creating_wireframe = false;
      }
    });
  }

  function toggleWireframe(shape, wireframe, is_wireframe, keep_surface) {
    shape.material.visible = keep_surface || !is_wireframe;
    wireframe.material.visible = is_wireframe;
    viewer.updated = true;
  }

};

