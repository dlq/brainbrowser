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

  window.SurfaceDemoUI = { intensityTabs: intensityTabs, showAnnotation: showAnnotation, showLabel: showLabel };
})(jQuery);
