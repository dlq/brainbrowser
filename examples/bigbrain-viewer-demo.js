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
* Author: Lindsay B. Lewis <lindsayblewis@gmail.com>
* Author: Tarek Sherif  <tsherif@gmail.com> (http://tareksherif.ca/)
* Author: Nicolas Kassis
*/

/*jshint loopfunc: true */
/*jshint evil:true */

// This script is meant to be a demonstration of how to
// use most of the functionality available in the
// BrainBrowser Surface Viewer.
$(function() {
  "use strict";

  var THREE = BrainBrowser.SurfaceViewer.THREE;

  // Hide or display loading icon.
  var loading_div = $("#loading");
  function showLoading() { loading_div.show(); }
  function hideLoading() { loading_div.hide(); }

  // Make sure WebGL is available.
  if (!BrainBrowser.WEBGL_ENABLED) {
    $("#brainbrowser").html(BrainBrowser.utils.webGLErrorMessage());
    return;
  }

  /////////////////////////////////////
  // Start running the Surface Viewer
  /////////////////////////////////////
  window.viewer = BrainBrowser.SurfaceViewer.start("brainbrowser", function(viewer) {

    var picked_object = null;
    var picked_coords;
    var shapes = [];
    var active_model;
    var model_files = new WeakMap();
    var selection, focus;
    var marker, grid, grid_bounds;
    var bgcolor = "black";
    var axes_length = 100;
    var grid_length = 100;
    var grid_partitions = 10;
    var custom_length = false;
    var custom_scale = false;
    var grid_auto = true;
    var planes = { XY: true, XZ: true, YZ: true };

    viewer.addEffect("AnaglyphEffect");
    BrainBrowser.events.addEventListener("error", hideLoading);

    // Keep each control attached to its actual mesh. The scene also
    // contains temporary markers and grids, and skips empty file groups.
    viewer.addEventListener("displaymodel", function(event) {
      var model = event.model_data;
      var number = viewer.model_data.count();
      var groups = model.shapes.filter(function(group) { return group.indices.length; });

      if (number === 1) {
        var select_div = $("<div class=\"select-cell\"><div id=\"select\" class=\"box-bottom full-box \">" +
          "<h3>Select a point on the surface<BR>(shift-click or touch)</h3>" +
          "<div>Shape name: <span id=\"pick-name\" class=\"pick-data\"></span></div>" +
          "<div>Shape number: <span id=\"pick-shape-number\" class=\"pick-data\"></span></div>" +
          "<div>X: <span id=\"pick-x\" class=\"pick-data\"></span></div>" +
          "<div>Y: <span id=\"pick-y\" class=\"pick-data\"></span></div>" +
          "<div>Z: <span id=\"pick-z\" class=\"pick-data\"></span></div>" +
          "<div>Vertex number: <span id=\"pick-index\" class=\"pick-data\"></span></div><br>" +
          "<span id=\"focus-shape\" class=\"button\">Focus / Unfocus This Shape</span>" +
          "<div style=\"margin-top:20px;\">" +
          "<div class=\"ui-widget\">" +
          "<input id=\"searchshapes\" type=\"text\" placeholder=\"Search Shapes\">" +
          "</div>" +
          "<div class=\"button-row\">" +
          "<span id=\"gosearch\" class=\"button\">Go!</span>  " +
          "<span id=\"clearsearch\" class=\"button\">Clear</span>" +
          "</div>" +
          "</div>" +
          "</div></div>");
        select_div.appendTo("#views");
        $('<ul class="tabs" id="shape-tab-titles"></ul><div id="shape-wrap"></div>').appendTo("#select");
        $("#gosearch").click(searchShapes);
        $("#clearsearch").click(clearSearch);
        $("#focus-shape").click(toggleFocus);
      }

      var tab = $('<li class="tab-link"></li>').attr("id", "tabid-" + number)
        .attr("data-tab", "shapes-" + number).data("model", model).text(model.name)
        .appendTo("#shape-tab-titles");
      var panel = $('<div class="tab-content"></div>').attr("id", "shapes-" + number).appendTo("#shape-wrap");
      tab.click(function() {
        $("#shape-tab-titles li, #shape-wrap .tab-content").removeClass("current");
        tab.add(panel).addClass("current");
        active_model = model;
        showVertexRanges();
      });
      tab.trigger("click");

      var toggle = $('<input type="checkbox" class="icon">').attr("id", "hidetab-" + number);
      var label = $('<label><img src="img/toggle_opacity_icon_onoff.png"></label>').attr("for", toggle.attr("id"));
      $('<p class="alignright" title="Show/Hide Opacity for all of this tab"></p>').append(toggle, label).appendTo(panel);
      groups.forEach(function(group, index) {
        shapes.push(addShape(group, event.new_shapes[index], panel, tab, number, toggle[0]));
      });

      toggle.change(function() {
        if (this.checked) {
          // Draw other transparent meshes after the hidden model.
          shapes.forEach(function(item) {
            if (item.tab !== tab) item.mesh.renderDepth = 1;
          });
        }
        refreshOpacity();
      });

      $("#searchshapes").autocomplete({
        source: Array.from(new Set(shapes.map(function(item) { return item.label; })))
      }).autocomplete("widget").addClass("fixed-height");

      if (grid) custom_scale = custom_length = false;
    });

    function addShape(group, mesh, panel, tab, number, tab_toggle) {
      var index = shapes.length;
      var label = group.name || mesh.name;
      mesh.name = group.name = label + "-" + index;
      mesh.model = number;
      // Preserve the demo's culling margin when rotating about another shape.
      mesh.geometry.computeBoundingSphere();
      mesh.geometry.boundingSphere.radius *= 5;

      var row = $('<div class="shape">' +
        '<h4><p class="alignleft"></p></h4>' +
        '<div class="top" style="visibility: hidden"><p class="alignright">' +
        '<input type="button" value="back to top"></p></div>' +
        '<div style="clear: both;">Name: <span class="shape-name"></span><br>' +
        '<p class="alignleft">Opacity: </p></div></div>').attr("id", "shape-" + index).appendTo(panel);
      row.find(".shape-name").text(label);
      row.find(".top").attr("id", "top-" + index);
      row.find("input").click(function() {
        window.location.hash = panel.attr("id");
        window.location.hash = "#views";
      });
      var button = $('<button type="button" class="on-off-button">On</button>')
        .attr("id", "individualtoggleopacity-" + index).appendTo($('<p class="alignright"></p>').appendTo(row));
      var color = group.color || [0, 0, 0];
      var rgb = [0, 1, 2].map(function(i) { return Math.round(255 * color[i]); });
      var slider = $('<div class="opacity-slider aligncenter slider"></div>')
        .attr("id", "opacity-slider-" + index).attr("data-shape-name", mesh.name)
        .css("background", "rgb(" + rgb.join(",") + ")").appendTo(row);
      var item = { mesh: mesh, group: group, label: label, tab: tab, row: row,
        slider: slider, button: button, enabled: true, tab_toggle: tab_toggle, index: index };
      slider.slider({
        value: 100, min: 0, max: 100,
        slide: function(event, ui) {
          applyOpacity(item, ui.value);
          redrawGrid();
        }
      });
      button.click(function() {
        item.enabled = !item.enabled;
        refreshOpacity();
      });
      return item;
    }

    function applyOpacity(item, value) {
      var alpha = value / 100;
      viewer.setTransparency(alpha, { shape_name: item.mesh.name });
      if (marker && item.mesh === picked_object) {
        viewer.setTransparency(alpha, { shape_name: "marker" });
        marker.renderDepth = 1;
      }
    }

    // Derive visibility from the current controls. Restoring a snapshot of
    // another temporary mode can bring back a cleared search or a hidden tab.
    function refreshOpacity() {
      var all = $("#toggleopacitycustom").is(":checked");
      shapes.forEach(function(item) {
        var full = all || (focus === "search" && item === selection);
        var visible = all || (!item.tab_toggle.checked && (!focus || item === selection) && (item.enabled || full));
        if (full && item.custom === undefined) {
          item.custom = item.slider.slider("value");
          item.slider.slider("value", 100);
        } else if (!full && item.custom !== undefined) {
          item.slider.slider("value", item.custom);
          item.custom = undefined;
        }
        item.button.text(visible ? "On" : "Off").css("background-color", visible ? "green" : "red");
        item.slider.css("visibility", visible ? "visible" : "hidden");
        applyOpacity(item, visible ? item.slider.slider("value") : 0);
      });
      redrawGrid();
    }

    function highlight(item) {
      selection = item;
      shapes.forEach(function(other) {
        other.row.css("background-color", other === item ? "#1E8FFF" : "#333333");
        other.row.find(".top").css("visibility", other === item ? "visible" : "hidden");
      });
      if (!item) return;
      window.location.hash = item.row.attr("id");
      window.location.hash = "#views";
    }

    function toggleFocus() {
      if (!selection) return;
      focus = focus ? null : "shape";
      if (!focus) custom_scale = custom_length = false;
      refreshOpacity();
    }

    function clearMarker() {
      if (marker) viewer.removeShape(marker);
      marker = null;
    }

    function showSelection(item, point) {
      highlight(item);
      picked_coords = point;
      var offset = viewer.model.userData.model_center_offset || new THREE.Vector3();
      custom_scale = custom_length = false;
      viewer.changeCenterRotation(new THREE.Vector3().subVectors(point, offset));
      if (picked_object) {
        marker = viewer.drawDot(point.x, point.y, point.z, 0.3);
        marker.name = "marker";
        viewer.setTransparency(item.mesh.material.opacity, { shape_name: "marker" });
      }
    }

    function searchShapes() {
      var term = $("#searchshapes").val();
      if (!term || !active_model) return;
      clearMarker();
      var item;
      if (/^\d+$/.test(term)) {
        item = pick(viewer.pickByVertex(term, { model_name: active_model.name }));
        if (!item) return;
        showSelection(item, picked_coords);
      } else {
        item = shapes.find(function(shape) {
          return shape.mesh.userData.model_name === active_model.name && shape.label === term;
        });
        if (!item) return;
        picked_object = null;
        $(".pick-data").empty();
        $("#pick-shape-number").text(item.index + 1);
        $("#pick-name").text(term);
        showSelection(item, item.group.centroid);
      }
      focus = "search";
      refreshOpacity();
    }

    function clearSearch() {
      clearMarker();
      $("#searchshapes").val("");
      $(".pick-data").empty();
      highlight(null);
      focus = null;
      window.location.hash = "#surface-choice";
      refreshOpacity();
    }

    viewer.addEventListener("clearscreen", function() {
      shapes = [];
      active_model = selection = picked_object = picked_coords = marker = null;
      focus = null;
      disposeAxes();
      grid_bounds = null;
      custom_scale = custom_length = false;
      $("#toggle-axes, #toggleopacitycustom").prop("checked", false);
      $(".select-cell, .per_vertex_class").remove();
      $("#objfile").val("");
    });

    function showSpectrum(intensity_data) {
      if (!intensity_data || !viewer.color_map) return;
      var canvas = viewer.color_map.createElement(intensity_data.range_min, intensity_data.range_max);
      canvas.id = "spectrum-canvas";
      $("#color-bar").html(canvas);
    }

    viewer.addEventListener("changeintensityrange", function(event) {
      if (event.model_data === active_model) showSpectrum(event.intensity_data);
    });
    viewer.addEventListener("updatecolors", function(event) {
      if (event.model_data === active_model) showSpectrum(event.model_data.intensity_data[0]);
    });
    viewer.addEventListener("loadintensitydata", function(event) {
      if (event.model_data === active_model) showVertexRanges();
    });

    // Each model tab owns its ranges. Rebuild the controls for its layers.
    function showVertexRanges() {
      var model_data = active_model;
      var data_set = model_data.intensity_data;
      $(".data-range-class").toggle(data_set.length > 0);
      if (!data_set.length) return;
      if (!$(".data-range-class").length) setupVertexRange();
      var container = $("#data-range");
      var controls = "";
      var i, count;

      for(i = 0, count = data_set.length; i < count; i++) {
        controls += '<div id="data-file' + i + '" class="box range-controls"><div style=\"clear: both;\"><p class=\"alignleft\">';
        controls += '<label>Min: <input class="range-box" type="text" name="range_min" size="3"></label></p></div><p class="alignright">';
        controls += '<label>Max: <input class="range-box" type="text" name="range_max" size="3"></label></p>';
        controls += '<div id="range-slider' + i + '" data-blend-index="' + i + '" class="aligncenter slider"></div>';
        controls += '<label><input type="checkbox" class="button" name="fix_range">Fix Range</label>';
        controls += '<label><input type="checkbox" class="button" name="clamp">Clamp range</label>';
        controls += '<label><input type="checkbox" class="button" name="flip">Flip Colors</label>';
        controls += '</div>';
      }
      window.SurfaceDemoUI.intensityTabs(container, data_set, controls);
      $("#data-range-box").show();
      container.find("#data-range-multiple").tabs();
      container.find("[name=fix_range]").prop("checked", !!viewer.getAttribute("fix_color_range"));
      container.find("[name=clamp]").prop("checked", !!(viewer.color_map && viewer.color_map.clamp));
      container.find("[name=flip]").prop("checked", !!(viewer.color_map && viewer.color_map.flip));

      container.find(".range-controls").each(function(index) {
        var controls = $(this);
        var intensity_data = data_set[index];

        var data_min = intensity_data.min;
        var data_max = intensity_data.max;
        var range_min = intensity_data.range_min;
        var range_max = intensity_data.range_max;
        var min_input = controls.find("[name=range_min]").val(range_min);
        var max_input = controls.find("[name=range_max]").val(range_max);
        var slider = controls.find(".slider");

        slider.slider({
          range: true,
          min: data_min,
          max: data_max,
          values: [range_min, range_max],
          step: (range_max - range_min) / 100.0,
          slide: function(event, ui) {
            var min = ui.values[0];
            var max = ui.values[1];
            min_input.val(min);
            max_input.val(max);
            viewer.setIntensityRange(intensity_data, min, max);
          }
        });

        controls.find(".range-box").change(function() {
          var min = parseFloat(min_input.val());
          var max = parseFloat(max_input.val());

          slider.slider("values", 0, min);
          slider.slider("values", 1, max);
          viewer.setIntensityRange(intensity_data, min, max);
        });

        controls.find(":checkbox").change(function() {
          // Palette options apply to all layers, unlike the numeric range.
          container.find("[name=" + this.name + "]").prop("checked", this.checked);
          if (this.name === "fix_range") {
            viewer.setAttribute("fix_color_range", this.checked);
          } else if (viewer.color_map) {
            viewer.color_map[this.name] = this.checked;
            viewer.setIntensityRange(intensity_data, intensity_data.range_min, intensity_data.range_max);
          }
        });
      });

      blendUI(data_set.length > 1, model_data.name);
      showSpectrum(data_set[0]);
    }

    viewer.addEventListener("updateintensitydata", function(event) {
      var intensity_data = event.intensity_data;
      var link = $("#intensity-data-export-link");
      var values = Array.prototype.slice.call(intensity_data.values);

      link.attr("href", BrainBrowser.utils.createDataURL(values.join("\n")));
      $("#intensity-data-export-link").attr("download", "intensity-values.txt");
      $("#intensity-data-export").show();
    });

    ////////////////////////////////////
    //  START RENDERING
    ////////////////////////////////////
    viewer.render();

    // Load a color map (required for displaying intensity data).
    // viewer.loadColorMapFromURL(BrainBrowser.config.get("color_maps")[0].url);

    ///////////////////////////////////
    // UI
    ///////////////////////////////////

    $("#clear_color").change(function() {
      bgcolor = parseInt(this.value, 16);
      viewer.setClearColor(bgcolor);
      if (window.axesbox) {
        disposeAxes();
        buildAxes(axes_length);
      }
    });

    $("#resetview").click(function() {
      clearMarker();
      highlight(null);
      focus = null;
      $("#toggleopacitycustom, #shape-wrap .icon").prop("checked", false);
      viewer.model.userData.model_center_offset = undefined;
      viewer.setView($("[name=hem_view]:checked").val());
      shapes.forEach(function(item) {
        item.enabled = true;
        item.custom = undefined;
        item.slider.slider("value", 100);
      });
      window.location.hash = "#shape-0";
      window.location.hash = "#surface_choice";
      refreshOpacity();
    });

    $("#toggleopacitycustom").change(refreshOpacity);

    // Set the visibility of the currently loaded model.
    $(".visibility").change(function() {
      var input  = $(this);
      var hemisphere = input.data("hemisphere");
      var shape = viewer.model.getObjectByName(hemisphere);

      if (!shape) return;

      shape.visible = input.is(":checked");

      viewer.updated = true;
    });

    // Set the view type (medial, lateral,
    // inferior, anterior, posterior).
    $("[name=hem_view]").change(function() {
      viewer.setView($("[name=hem_view]:checked").val());
    });

    document.getElementById('meshmode').onclick = (function(){
      var i = 0;
      var states = ["wireframe_off", "wireframe_on", "wireframe_mixed"];

      return function(){
        // Increment the counter, but don't let it exceed the maximum index
        i = ++i % states.length;
        var state  = states[i];
        var elem   = $("#meshmode");
        elem.value = state;
        elem.removeClass();
        elem.toggleClass(state);
        if (state === "wireframe_off") {
          viewer.setWireframe(false);
        } else if (state === "wireframe_on") {
          viewer.setWireframe(true);
        } else {
          viewer.setWireframe(true, { keep_surface: true});
        }
      };
    })();

    // Toggle 3D anaglyph effect.
    $("#threedee").change(function() {
      viewer.setEffect($(this).is(":checked") ? "AnaglyphEffect" : "None");
    });

    // Grab a screenshot of the canvas.
    $("#screenshot").click(function() {
      var dom_element = viewer.dom_element;
      var canvas = document.createElement("canvas");
      var spectrum_canvas = document.getElementById("spectrum-canvas");
      var context = canvas.getContext("2d");
      var viewer_image = new Image();

      canvas.width = dom_element.offsetWidth;
      canvas.height = dom_element.offsetHeight;

      // Display the final image in a dialog box.
      function displayImage() {
        var result_image = new Image();

        result_image.onload = function() {
          $("<div></div>").append(result_image).dialog({
            close: function() { $(this).dialog("destroy").remove(); },
            title: "Screenshot",
            height: result_image.height,
            width: result_image.width
          });
        };
        result_image.src = canvas.toDataURL();
      }

      // Grab the spectrum canvas to display with the
      // image.
      function getSpectrumImage() {
        var spectrum_image = new Image();
        spectrum_image.onload = function(){
          context.drawImage(spectrum_image, 0, 0);
          displayImage();
        };
        spectrum_image.src = spectrum_canvas.toDataURL();
      }

      // Draw an image of the viewer area, add the spectrum
      // image if it's available, and display everything
      // in a dialog box.
      viewer_image.onload = function(){
        context.drawImage(viewer_image, 0, 0);
        if ($(spectrum_canvas).is(":visible")) {
          getSpectrumImage();
        } else {
          displayImage();
        }
      };

      viewer_image.src = viewer.canvasDataURL();

      var url = viewer_image.src.replace(/^data:image\/[^;]/, "data:application/octet-stream");

      saveAs(url, "Screenshot.png");

      function saveAs(uri, filename) {
        var link = document.createElement("a");
        if (typeof link.download === "string") {
          document.body.appendChild(link); //Firefox requires the link to be in the body
          link.download = filename;
          link.href = uri;
          link.click();
          document.body.removeChild(link); //remove the link when done
        } else {
          location.replace(uri);
        }
      }

    });

    function syncRotation() {
      ["x", "y", "z"].forEach(function(axis) {
        var rotate = $("#autorotate" + axis.toUpperCase()).is(":checked");
        viewer.autorotate[axis] = rotate;
        if (window.axesbox) window.axesbox.autorotate[axis] = rotate;
      });
    }

    $("#autorotate-controls").children().change(syncRotation);
    $("#toggle-axes").change(function() {
      if (this.checked) buildAxes(axes_length);
      else disposeAxes();
    });

    $("#clearshapes").click(function() {
      viewer.clearScreen();
      hideLoading();
    });

    $("#brainbrowser").click(function(event) {
      if ((!event.shiftKey && !event.ctrlKey) || !shapes.length) return;
      clearMarker();
      var item = pick(viewer.pick(viewer.mouse.x, viewer.mouse.y));
      if (!item) return;
      if (item.mesh.userData.model_name !== active_model.name) item.tab.trigger("click");
      showSelection(item, picked_coords);
      redrawGrid();
    });

    function loadSelectedModel(format, auto_load) {
      var input = document.getElementById("objfile");
      var file = input.files[0];
      if (!file) return;
      // The mesh loader replaces same-named models. This demo owns one
      // tab per file, so repeat submissions select the existing tab.
      var existing = viewer.model_data.get(file.name);
      if (existing) {
        if (model_files.get(existing) !== file) {
          window.alert("A model named " + file.name + " is already loaded. Use Unload All under Model File before replacing it.");
          input.value = "";
          return;
        }
        $("#shape-tab-titles li").filter(function() {
          return $(this).data("model") === existing;
        }).trigger("click");
        return;
      }

      $(".per_vertex_class").remove();
      if (format === "unknown") return;
      // The loader applies the current pivot to each new shape before
      // modelCentric() recenters the complete scene.
      showLoading();
      viewer.loadModelFromFile(input, {
        name: file.name,
        format: format,
        complete: function() {
          model_files.set(viewer.model_data.get(file.name), file);
          hideLoading();
          viewer.modelCentric();
          // A dot is a helper, so modelCentric moves only the meshes.
          // Keep the picked point in file coordinates as the pivot changes.
          if (marker) marker.position.subVectors(picked_coords, viewer.model.userData.model_center_offset);
          else picked_coords = viewer.model.userData.model_center;
          redrawGrid();
        }
      });
      setupVertexData(format, auto_load);
    }

    function setupVertexRange() {
      var data_range_div = $("<div class=\"data-range-class\"><div id=\"data-range-box\"><br><div id=\"data-range\"></div><div id=\"blend-box\"></div></div></div>");

      data_range_div.appendTo("#data-submit");
      var color_div = $("<div id=\"color_map_file_select\" class=\"file-select\">Color map: <select id=\"color-map-select\">" +
        "<option value=\"color-maps/spectral.txt\">Spectral</option>" +
        "<option value=\"color-maps/thermal.txt\">Thermal</option>" +
        "<option value=\"color-maps/gray-scale.txt\">Gray</option>" +
        "<option value=\"color-maps/blue.txt\">Blue</option>" +
        "<option value=\"color-maps/green.txt\">Green</option>" +
        "</select></div>");

      color_div.appendTo("#data-range-box");
      $('<div id="color-bar"></div>').appendTo("#data-range-box");
      viewer.loadColorMapFromURL("color-maps/spectral.txt");
      $("#color-map-select").change(function() {
        viewer.loadColorMapFromURL($(this).val());
      });
    }

    function loadVertexData() {
      var file = document.getElementById("datafile");
      var model = active_model;
      if (!model || !file.files.length) return;
      if (!$(".data-range-class").length) setupVertexRange();
      viewer.loadIntensityDataFromFile(file, {
        model_name: model.name,
        format: document.getElementById("data-file-format").value,
        blend: true
      });
    }

    // After explicit model submission, selecting a data file also loads
    // it. After browsing for a model, wait for the data Load button.
    function setupVertexData(format, auto_load) {
      if (format === "mniobj" || format === "freesurferasc") {
        var per_vertex_div = $("<div class=\"per_vertex_class\"><div id=\"per_vertex_file_select\" class=\"file-select\">Per vertex data: <div id=\"browse_per_vertex_data\">" +
          "<input id=\"datafile\" type =\"file\" name=\"datafile\"></input></div></div>" +
          "<div id=\"tmp\" class=\"file-select\">Format:  <select id=\"data-file-format\" class=\"file-format\" name=\"format\">" +
          "<option value=\"text\">Text</option>" +
          "<option value=\"freesurferasc\">Freesurfer ASC</option>" +
          "</select></div>" +
          "<div id=\"data-submit\" class=\"file-submit-div\"><button type=\"button\" id=\"data_submit_load\" class=\"button file-submit\">Load</button> " +
          "<button type=\"button\" id=\"data_submit_clear\" class=\"button\">Unload All</button>" +
          "</div>");
        per_vertex_div.appendTo("#surface_choice");
        if (format === "freesurferasc") {
          document.getElementById("data-file-format").value = "freesurferasc";
        }
      } else {
        $(".per_vertex_class").remove();
      }

      $("#browse_per_vertex_data").change(function() {
        var filename = document.getElementById("datafile").value;
        if (filename.indexOf(".txt") > -1) {
          document.getElementById("data-file-format").value = "text";
        } else if (filename.indexOf(".asc") > -1) {
          document.getElementById("data-file-format").value = "freesurferasc";
        }
        if (auto_load) loadVertexData();
      });
      $("#data_submit_load").click(loadVertexData);
      $("#data_submit_clear").click(function() {
        viewer.clearIntensityData();
        $("#datafile").val("");
        $(".data-range-class").remove();
      });
    }

    $("#obj_file_submit").click(function() {
      if (document.getElementById("objfile").value === "") {
        window.alert("Please select a file!");
        return;
      }
      loadSelectedModel($("#obj_file_format").val(), true);
      return false;
    });

    $("#browse_obj_file").change(function() {
      var filename = document.getElementById("objfile").value;
      var selector = document.getElementById("obj_file_format");
      // MNI and Wavefront share the .obj extension. Let the user choose.
      if (filename.indexOf(".json") > -1) {
        selector.value = "json";
      } else if (filename.indexOf(".asc") > -1) {
        selector.value = "freesurferasc";
      } else {
        selector.value = "unknown";
      }

      loadSelectedModel(selector.value, false);
      return false;
    });

    function pick(info) {
      var note = info && info.object.userData.annotation_info;
      if (note) info = viewer.pickByVertex(note.vertex, { model_name: note.model_name });
      var item = info && shapes.find(function(entry) { return entry.mesh === info.object; });
      if (!item) {
        picked_object = null;
        $(".pick-data").empty();
        return;
      }

      picked_object = item.mesh;
      picked_coords = info.point;
      $("#pick-name").text(item.label);
      $("#pick-shape-number").text(item.index + 1);
      $("#pick-x").text(info.point.x.toPrecision(4));
      $("#pick-y").text(info.point.y.toPrecision(4));
      $("#pick-z").text(info.point.z.toPrecision(4));
      $("#pick-index").text(info.index);
      if (note) viewer.annotations.activate(note.vertex, { model_name: note.model_name });
      return item;
    }

    function disposeAxes() {
      if (grid) viewer.removeShape(grid);
      grid = null;
      if (window.axesbox) {
        delete viewer.model_data.related_models;
        window.axesbox.dispose();
        window.axesbox = undefined;
      }
      $(".axes_class, .axes_legend_class, .grid_class").remove();
    }
    viewer.addEventListener("eventmodelcleanup", disposeAxes);

    function buildAxes(length) {

      var font_color;

      if ((bgcolor === 16777215) || (bgcolor === 16776960) || (bgcolor === 65535)){  // if white / yellow / cyan bg
        font_color = "black";
      } else {
        font_color = "white";
      }

      var axes_all = new THREE.Object3D();
      axes_all.name = "axes";
      var origin_y = 0;

      var colors = getColorAxes();

      axes_all.add( buildAxis( new THREE.Vector3( 0, origin_y, 0 ), new THREE.Vector3( -length, origin_y, 0 ),     colors.three_x, false ) ); // +X right
      axes_all.add( buildAxis( new THREE.Vector3( 0, origin_y, 0 ), new THREE.Vector3( length, origin_y, 0 ),      colors.three_x, true) );   // -X left
      axes_all.add( buildAxis( new THREE.Vector3( 0, origin_y, 0 ), new THREE.Vector3( 0, length + origin_y, 0 ),  colors.three_y, false ) ); // +Y anterior
      axes_all.add( buildAxis( new THREE.Vector3( 0, origin_y, 0 ), new THREE.Vector3( 0, -length + origin_y, 0 ), colors.three_y, true ) );  // -Y posterior
      axes_all.add( buildAxis( new THREE.Vector3( 0, origin_y, 0 ), new THREE.Vector3( 0, origin_y, length ),      colors.three_z, false ) ); // +Z dorsal
      axes_all.add( buildAxis( new THREE.Vector3( 0, origin_y, 0 ), new THREE.Vector3( 0, origin_y, -length ),     colors.three_z, true ) );  // -Z ventral

      var axes_div = $("<div class=\"axes_class\"><div id=\"axes\"></div></div><div class=\"axes_legend_class\"><div id=\"axes_legend\"></div></div>");
      $("#vertex-data-wrapper").show().append(axes_div);
      window.axesbox = BrainBrowser.SurfaceViewer.start("axes", function(axesbox) {
        axesbox.render();
        axesbox.setClearColor(0, 0);
        axesbox.updated = true;
      });
      window.axesbox.model_data.related_models = [viewer.model];
      viewer.model_data.related_models = [window.axesbox.model];
      axes_all.children.forEach(window.axesbox.trackShape);
      window.axesbox.model.add(axes_all);
      window.axesbox.model.rotation.copy(viewer.model.rotation);
      window.axesbox.model.name = "axes_on";
      syncRotation();

      var legend_div = $("<div class=\"legend\"><div id=\"dorsal_legend\"><p class=\"alignleft\">Dorsal</p><p class=\"alignright\"><canvas id=\"dorsal\"></canvas></p></div><div style=\"clear: both;\"></div>" +
        "<div id=\"ventral_legend\"><p class=\"alignleft\">Ventral</p><p class=\"alignright\"><canvas id=\"ventral\"></canvas></p></div><div style=\"clear: both;\"></div>" +
        "<div id=\"anterior_legend\"><p class=\"alignleft\">Anterior</p><p class=\"alignright\"><canvas id=\"anterior\"></canvas></p></div><div style=\"clear: both;\"></div>" +
        "<div id=\"posterior_legend\"><p class=\"alignleft\">Posterior</p><p class=\"alignright\"><canvas id=\"posterior\"></canvas></p></div><div style=\"clear: both;\"></div>" +
        "<div id=\"left_legend\"><p class=\"alignleft\">Left</p><p class=\"alignright\"><canvas id=\"left\"></canvas></p></div><div style=\"clear: both;\"></div>" +
        "<div id=\"right_legend\"><p class=\"alignleft\">Right</p><p class=\"alignright\"><canvas id=\"right\"></canvas></p></div><div style=\"clear: both;\"></div></div>");
      legend_div.appendTo("#axes_legend");

      drawDashed("right",    colors.x,8);
      drawDashed("left",     colors.x,150);
      drawDashed("anterior", colors.y,150);
      drawDashed("posterior",colors.y,8);
      drawDashed("dorsal",   colors.z,150);
      drawDashed("ventral",  colors.z,8);

      document.getElementById("dorsal_legend").style.color    = font_color;
      document.getElementById("ventral_legend").style.color   = font_color;
      document.getElementById("anterior_legend").style.color  = font_color;
      document.getElementById("posterior_legend").style.color = font_color;
      document.getElementById("left_legend").style.color      = font_color;
      document.getElementById("right_legend").style.color     = font_color;

      // Grid / perspective axes
      var grid_div = $("<div class=\"grid_class\"><div id=\"grid\"><p class=\"alignleft\">Grid scale: <span title=\"Type in value to change default of 10\">" +
                       "<input id=\"grid_partitions\" type=\"text\" value=\"" + grid_partitions + "\" style=\"width: 70px;\"></span>" +
                       " units</p><div style=\"clear: both;\"></div></div></div>");

      var grid_length_div = $("<br><div id=\"grid_length\"><p class=\"alignleft\">Grid length: <span title=\"Type in value to change default of 100\">" +
                       "<input id=\"grid_length_user_input\" type=\"text\" value=\"" + grid_length + "\" style=\"width: 70px;\"></span>" +
                       " units</p><div style=\"clear: both;\"></div>" +
                       "<br>Grid plane toggle: <span class=\"buttonset\"><input type=\"checkbox\" id=\"toggle_grid_YZ\" class=\"icon\"><label for=\"toggle_grid_YZ\">X</label>" +
                       "<input type=\"checkbox\" id=\"toggle_grid_XZ\" class=\"icon\"><label for=\"toggle_grid_XZ\">Y</label>" +
                       "<input type=\"checkbox\" id=\"toggle_grid_XY\" class=\"icon\"><label for=\"toggle_grid_XY\">Z</label></span>" +
                       "<br><br>Grid auto-resize toggle: <a id=\"grid_auto_toggle\" class=\"on-off-button\">On</a></div>");

      grid_div.appendTo("#vertex-data-wrapper");
      grid_length_div.appendTo("#grid");

      $("#grid, #grid_length").css("color", font_color);

      function updateAutoToggle() {
        $("#grid_auto_toggle").text(grid_auto ? "On" : "Off")
          .css("background-color", grid_auto ? "green" : "red");
      }
      updateAutoToggle();
      $("#grid_auto_toggle").click(function() {
        grid_auto = !grid_auto;
        updateAutoToggle();
      });

      $("#grid_partitions, #grid_length_user_input").keyup(function(event) {
        if (event.key !== "Enter") return;
        var value = parseInt(this.value, 10);
        if (this.value && !(value > 0 && Number.isFinite(value))) return;
        if (this.id === "grid_partitions") {
          custom_scale = !!this.value;
          if (custom_scale) grid_partitions = value;
        } else {
          custom_length = !!this.value;
          if (custom_length) grid_length = value;
        }
        redrawGrid();
      });
      Object.keys(planes).forEach(function(plane) {
        $("#toggle_grid_" + plane).prop("checked", !planes[plane]).change(function() {
          planes[plane] = !this.checked;
          redrawGrid();
        });
      });
      redrawGrid();
    }

    function getColorAxes () {
      var colors = {};

      // Default color
      colors.x = "#f0f"; // magenta
      colors.y = "#ff0"; // yellow
      colors.z = "#0ff"; //cyan

      // Change some color if bg === color
      if        (bgcolor === 16711935) { // magenta
        colors.x = "#000"; // black
      } else if (bgcolor === 16776960) { // yellow
        colors.y = "#000"; // black
      } else if (bgcolor === 65535)    { // cyan
        colors.z = "#000"; // black
      }


      colors.three_x =  new THREE.Color(colors.x);
      colors.three_y =  new THREE.Color(colors.y);
      colors.three_z =  new THREE.Color(colors.z);

      return colors;
    }

    // Keep the last bounds when auto-resize is off or every mesh is hidden.
    function gridBounds() {
      if (!grid_auto && grid_bounds) return grid_bounds;
      var bounds = new THREE.Box3();
      if (!custom_length) {
        shapes.forEach(function(item) {
          if (item.mesh.material.opacity <= 0.25) return;
          var box = item.group.bounding_box;
          bounds.expandByPoint(new THREE.Vector3(box.min_x, box.min_y, box.min_z));
          bounds.expandByPoint(new THREE.Vector3(box.max_x, box.max_y, box.max_z));
        });
      }
      if (bounds.empty()) {
        if (!custom_length && grid_bounds) return grid_bounds;
        bounds.min.set(-grid_length, -grid_length, -grid_length);
        bounds.max.set(grid_length, grid_length, grid_length);
      } else if (!custom_scale) {
        var size = bounds.size();
        var extent = Math.round(size.x + size.y + size.z);
        grid_partitions = Math.max(1, Math.round(extent / 30));
        $("#grid_partitions").val(grid_partitions);
        $("#grid_length_user_input").val("");
      }

      ["x", "y", "z"].forEach(function(axis) {
        bounds.min[axis] = grid_partitions * Math.floor(bounds.min[axis] / grid_partitions);
        bounds.max[axis] = grid_partitions * Math.ceil(bounds.max[axis] / grid_partitions);
      });
      return bounds;
    }

    function redrawGrid() {
      if (!window.axesbox) return;
      if (grid) viewer.removeShape(grid);
      grid_bounds = gridBounds();
      var point = picked_coords || new THREE.Vector3();
      var min = grid_bounds.min.clone().sub(point);
      var max = grid_bounds.max.clone().sub(point);
      var offset = viewer.model.userData.model_center_offset || new THREE.Vector3();
      var colors = getColorAxes();

      grid = new THREE.Object3D();
      grid.name = "grid";

      // The grid helper draws in XZ. Rotate a local plane for XY and YZ.
      function addPlane(from, to, left, right, colorX, colorZ, rotation) {
        var plane = viewer.gridHelper(from, to, left, right, colorX, left, right, from, to, colorZ, grid_partitions);
        if (rotation) plane.rotation[rotation] = Math.PI / 2;
        plane.position.subVectors(point, offset);
        grid.add(plane);
      }
      if (planes.XZ) addPlane(min.z, max.z, min.x, max.x, colors.three_x, colors.three_z);
      if (planes.XY) addPlane(-max.y, -min.y, min.x, max.x, colors.three_x, colors.three_y, "x");
      if (planes.YZ) addPlane(min.z, max.z, min.y, max.y, colors.three_y, colors.three_z, "z");
      viewer.model.add(grid);
      viewer.updated = true;
    }

    function buildAxis( src, dst, colorHex, dashed ) {
      var geom = new THREE.Geometry(),mat;

      if(dashed) {
        mat = new THREE.LineDashedMaterial({ linewidth: 3, color: colorHex, dashSize: 3, gapSize: 3 });
      } else {
        mat = new THREE.LineBasicMaterial({ linewidth: 3, color: colorHex });
      }

      geom.vertices.push( src.clone() );
      geom.vertices.push( dst.clone() );
      geom.computeLineDistances();

      var axis = new THREE.Line( geom, mat, THREE.LinePieces );

      return axis;
    }

    function drawDashed(name,color,width) {

      var canvas = document.getElementById(name);
      var context = canvas.getContext("2d");

      context.beginPath();
      context.moveTo(40, 70);
      context.lineTo(190, 70);
      context.lineWidth = 30;
      context.setLineDash([width]);

      // set line color
      context.strokeStyle = color;
      context.stroke();
    }

    // If two color maps are loaded to be blended, create
    // slider to control the blending ratios.
    function blendUI(show, model_name){
      var div = $("#blend-box");

      div.html("");

      if (!show) {
        return;
      }

      var blend_text = $("<span id=\"blend_value\">0.5</span>");

      div.html("Blend Ratio: ");
      blend_text.appendTo(div);
      $("<div class=\"blend_slider\" id=\"blend_slider\" width=\"100px\" + height=\"10\"></div>").slider({
        min: 0.1,
        max: 0.99,
        value: 0.5,
        step: 0.01,
        slide: function() {
          var value = $(this).slider("value");
          viewer.blend(model_name, value);
          blend_text.html(value);
        }
      }).appendTo(div);
    }

  });
});
