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

// Make sure basic ui stuff is done immediately.
$(function() {
  "use strict";
  
  var controls = $("#controls");

  $("button.button").button();
  $("input.button, .buttonset input").checkboxradio({ icon: false });
  $(".buttonset").controlgroup({ onlyVisible: false });
  $("#data-range-box").hide();
  
  $("#control-button").on("click", function() {
    var button = $(this);
    if (controls.is(":visible")) {
      controls.animate({height: 30}, 300).animate({width: 0}, 200, function() { controls.hide(); });
      button.text("Show Controls").attr("aria-expanded", "false");
    } else {
      controls.show().animate({width: 450}, 200).animate({height: "70%"}, 300);
      button.text("Hide Controls").attr("aria-expanded", "true");
    }
  });

  setTimeout(function() {
    $("#control-button").trigger("click");
  }, 0);
});


