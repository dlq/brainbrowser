// SPDX-License-Identifier: AGPL-3.0-or-later
// Shared by both classic surface examples. File names, measurements and
// annotations are display text, even when they contain markup or quotes.
(function($) {
  "use strict";

  function intensityTabs(container, data, controls) {
    var tabs = $('<div id="data-range-multiple"></div>');
    var list = $("<ul></ul>").appendTo(tabs);
    data.forEach(function(layer, index) {
      var item = $("<li></li>").appendTo(list);
      $("<a></a>").attr("href", "#data-file" + index).text(String(layer.name)).appendTo(item);
    });
    tabs.append(controls);
    container.empty().append(tabs);
  }

  function link(url, label) {
    return $('<a target="_blank" rel="noopener noreferrer"></a>').attr("href", url).text(label);
  }

  function showLabel(label) {
    var area = $("#pick-label").text(label || "None");
    if (!label) return;
    var term = encodeURIComponent(label);
    area.append("<br>").append(link("https://pubmed.ncbi.nlm.nih.gov/?term=" + term, "Search on PubMed"));
    area.append("<br>").append(link("https://scholar.google.com/scholar?q=" + term, "Search on Google Scholar"));
  }

  function webURL(value) {
    if (!value) return null;
    try {
      var url = new URL(value, document.baseURI);
      return url.protocol === "https:" || url.protocol === "http:" ? url.href : null;
    } catch (error) {
      return null;
    }
  }

  function showAnnotation(data) {
    var media = $("#annotation-media").empty();
    var image = webURL(data.image);
    var url = webURL(data.url);
    if (image) {
      media.append($('<img height="200" alt="Annotation" referrerpolicy="no-referrer">').attr("src", image));
    }
    if (data.url) {
      var row = $("<div></div>").appendTo(media);
      if (url) row.append(link(url, data.url));
      else row.text(data.url);
    }
    if (data.text) media.append($("<div></div>").text(data.text));
    $("#annotation-display").toggle(media.children().length > 0);
  }

  function rangeSlider(viewer, slider, intensity, minInput, maxInput, beforeSlide) {
    slider.slider({
      range: true,
      min: intensity.min,
      max: intensity.max,
      values: [intensity.range_min, intensity.range_max],
      step: (intensity.range_max - intensity.range_min) / 100.0,
      slide: function(event, ui) {
        var min = ui.values[0];
        var max = ui.values[1];
        minInput.val(min);
        maxInput.val(max);
        if (beforeSlide) beforeSlide(min, max);
        viewer.setIntensityRange(intensity, min, max);
      }
    });
    return function() {
      var min = parseFloat(minInput.val());
      var max = parseFloat(maxInput.val());
      slider.slider("values", 0, min);
      slider.slider("values", 1, max);
      viewer.setIntensityRange(intensity, min, max);
    };
  }

  function bindHemisphereControls(viewer) {
    $(".visibility").change(function() {
      var input = $(this);
      var shape = viewer.model.getObjectByName(input.data("hemisphere"));
      if (!shape) return;
      shape.visible = input.is(":checked");
      viewer.updated = true;
    });
    $("[name=hem_view]").change(function() {
      viewer.setView($("[name=hem_view]:checked").val());
    });
  }

  function bindAnaglyph(viewer) {
    $("#threedee").change(function() {
      viewer.setEffect($(this).is(":checked") ? "AnaglyphEffect" : "None");
    });
  }

  function blendUI(show, blend) {
    var div = $("#blend-box");
    div.html("");
    if (!show) return;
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
        blend(value);
        blend_text.html(value);
      }
    }).appendTo(div);
  }

  function screenshot(viewer) {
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
    // image it its available, and display everything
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
    return viewer_image.src;
  }

  window.SurfaceDemoUI = { intensityTabs: intensityTabs, showAnnotation: showAnnotation, showLabel: showLabel,
    rangeSlider: rangeSlider, bindHemisphereControls: bindHemisphereControls, bindAnaglyph: bindAnaglyph,
    screenshot: screenshot, blendUI: blendUI };
})(jQuery);
