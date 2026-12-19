// SPDX-License-Identifier: AGPL-3.0-or-later
const volumeFixtures = (function() {
  "use strict";

  var VolumeViewer = BrainBrowser.VolumeViewer;
  var loaders = VolumeViewer.volume_loaders;

  function fixture() {
    var axis = { space_length: 4, start: 0, step: 1 };
    return {
      type: "minc",
      header_source: JSON.stringify({
        order: ["zspace", "yspace", "xspace"], xspace: axis, yspace: axis, zspace: axis
      }),
      raw_data_source: new Uint8Array(64).buffer,
      views: ["zspace"]
    };
  }

  function mount(element, mapColors) {
    element = element || document.getElementById("qunit-fixture").appendChild(document.createElement("div"));
    return VolumeViewer.start(element, function(viewer) {
      viewer.setDefaultPanelSize(32, 32);
      var load = BrainBrowser.loader.loadColorMapFromURL;
      try {
        BrainBrowser.loader.loadColorMapFromURL = function(url, done) {
          done({ mapColors: mapColors || function() {} });
        };
        viewer.loadDefaultColorMapFromURL("test", "#fff");
      } finally {
        BrainBrowser.loader.loadColorMapFromURL = load;
      }
    });
  }

  function press(target, code) {
    var key = document.createEvent("Event");
    key.initEvent("keydown", true, true);
    Object.defineProperty(key, "which", { value: code });
    target.dispatchEvent(key);
    return key.defaultPrevented;
  }

  function pressRight(target) {
    return press(target, 39);
  }

  // Values are 50z + 10y + x in storage order. The second scan reverses
  // X and starts one slice higher, so synchronization must repaint Z too.
  function scan(reflected) {
    var data = new Uint8Array(5 * 3 * 4);
    for (var i = 0; i < data.length; i++) {
      data[i] = 50 * Math.floor(i / 15) + 10 * (Math.floor(i / 5) % 3) + i % 5;
    }
    return {
      type: "minc", views: ["zspace"], raw_data_source: data.buffer,
      header_source: JSON.stringify({
        order: ["zspace", "yspace", "xspace"],
        xspace: { space_length: 5, start: reflected ? 18 : 10, step: reflected ? -2 : 2 },
        yspace: { space_length: 3, start: 20, step: 1 },
        zspace: { space_length: 4, start: reflected ? 31 : 30, step: 1 }
      })
    };
  }

  function redChannel(data, options) {
    data.forEach(function(value, i) {
      options.destination[i * 4] = value;
      options.destination[i * 4 + 3] = 255;
    });
  }

  function temporalScan(first) {
    var scan = fixture();
    var header = JSON.parse(scan.header_source);
    header.order.unshift("time");
    header.time = { space_length: 2, start: 0, step: 1 };
    scan.header_source = JSON.stringify(header);
    scan.raw_data_source = new Uint8Array(128).fill(first).fill(first + 10, 64).buffer;
    return scan;
  }

  function loadVolume(viewer, description) {
    return new Promise(function(resolve) { viewer.loadVolume(description, resolve); });
  }

  function nextTask() {
    return new Promise(function(resolve) { setTimeout(resolve, 0); });
  }

  return { VolumeViewer, loaders, fixture, mount, press, pressRight, scan, redChannel, temporalScan, loadVolume, nextTask };
})();

QUnit.module("Volume viewer lifecycle");
