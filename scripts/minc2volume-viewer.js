#!/usr/bin/env node
/*
* BrainBrowser: Web-based Neurological Visualization Tools
* (https://brainbrowser.cbrain.mcgill.ca)
*
* Copyright (C) 2011 McGill University 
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
* Author: Nicolas Kassis
* Author: Paul Mougel
* Author: Robert D. Vincent <robert.d.vincent@mcgill.ca>
*/

/*
* Usage:
*   $ node minc2volume-viewer.js <filename>
* OR as a node module:
*   var minc2volumeViewer = require('./minc2volume-viewer')
*   minc2volumeViewer.getHeader('<filename>', function (err, header) {
*     ...
*   })
*   var rawStream = minc2volumeViewer.getRawDataStream('<filename>')
*   rawStream.pipe(...)
*   rawStream.on('error', function (err) { ... })
*/


/* global Promise */
"use strict";

var fs = require("fs");
var path = require("path");
var stream = require("stream");
var spawn = require("child_process").spawn;
var promisify = require("util").promisify;
var execFile = promisify(require("child_process").execFile);
var pipeline = promisify(stream.pipeline);

var types = {
  int8: ["-byte", "-signed"], uint8: ["-byte", "-unsigned"],
  int16: ["-short", "-signed"], uint16: ["-short", "-unsigned"],
  int32: ["-int", "-signed"], uint32: ["-int", "-unsigned"],
  float32: ["-float"], float64: ["-double"]
};

function readHeader(filename, datatype) {
  function info(args) {
    return execFile("mincinfo", args.concat(path.resolve(filename))).then(function(result) {
      return result.stdout.trim();
    });
  }

  function readAxis(axis) {
    var fields = [
      info(["-attval", axis + ":start"]),
      info(["-dimlength", axis]),
      info(["-attval", axis + ":step"])
    ];
    if (axis !== "time") {
      // Directions are optional. A failed read of a declared attribute is not.
      fields.push(info(["-varatts", axis]).then(function(names) {
        return names.split(/\s+/).includes("direction_cosines") ?
          info(["-attval", axis + ":direction_cosines"]) : undefined;
      }));
    }
    return Promise.all(fields).then(function(values) {
      var numbers = values.slice(0, 3).map(Number);
      if (!values[0] || !numbers.every(isFinite) || !Number.isInteger(numbers[1]) || numbers[1] < 1 || !numbers[2]) {
        throw new Error("Invalid MINC axis: " + axis);
      }
      var space = { start: numbers[0], space_length: numbers[1], step: numbers[2] };
      if (values[3] !== undefined) {
        var cosines = values[3].split(/\s+/).map(Number);
        if (cosines.length !== 3 || !cosines.every(isFinite)) throw new Error("Invalid direction cosines: " + axis);
        space.direction_cosines = cosines;
      }
      return space;
    });
  }

  // The image variable defines storage order. Other variables may use extra dimensions.
  return info(["-vardims", "image"]).then(function(names) {
    var order = names.split(/\s+/);
    var spatial = order[0] === "time" ? order.slice(1) : order.slice();
    if (spatial.sort().join() !== "xspace,yspace,zspace") {
      throw new Error("Unsupported MINC dimension order: " + names);
    }
    return Promise.all(order.map(readAxis)).then(function(spaces) {
      var header = { datatype: datatype, order: order };
      order.forEach(function(axis, i) { header[axis] = spaces[i]; });
      return header;
    });
  });
}

function getHeaderWithType(filename, datatype, callback) {
  readHeader(filename, datatype).then(function(header) { callback(null, header); }, callback);
}

function getHeader(filename, callback) {
  getHeaderWithType(filename, "uint8", callback);
}

function getRawDataStream(filename, datatype) {
  var flags = types[datatype === undefined ? "uint8" : datatype];
  if (!Array.isArray(flags)) throw new Error("Unknown MINC datatype");
  var child = spawn("minctoraw", flags.concat("-normalize", path.resolve(filename)), {
    stdio: ["ignore", "pipe", "inherit"]
  });
  // A tool can close stdout before reporting failure. Wait for its exit status.
  var output = new stream.PassThrough();
  child.stdout.pipe(output, { end: false });
  child.stdout.on("error", function(error) { output.destroy(error); });
  child.on("error", function(error) { output.destroy(error); });
  child.on("close", function(code) {
    if (code === 0) output.end();
    else output.destroy(new Error("minctoraw failed with exit code " + code));
  });
  output.on("close", function() {
    if (child.exitCode === null) child.kill();
  });
  return output;
}

function convert(args) {
  var datatype = "uint8";
  var index = args.indexOf("-T");
  if (index !== -1) datatype = args.splice(index, 2)[1];
  if (args.length !== 1 || !Array.isArray(types[datatype])) {
    throw new Error("Usage: node minc2volume-viewer.js [-T <datatype>] <filename>\n" +
                    "Datatypes: " + Object.keys(types).join(", "));
  }
  var filename = args[0];
  if (!fs.statSync(filename).isFile()) throw new Error("Expected a MINC file");
  var base = path.basename(filename);
  return readHeader(filename, datatype).then(function(header) {
    var dir = fs.mkdtempSync(".minc-");
    var raw = path.join(dir, "data");
    var meta = path.join(dir, "header");
    return pipeline(getRawDataStream(filename, datatype), fs.createWriteStream(raw)).then(function() {
      fs.writeFileSync(meta, JSON.stringify(header));
      fs.renameSync(raw, base + ".raw");
      fs.renameSync(meta, base + ".header");
    }).finally(function() {
      fs.rmSync(dir, { recursive: true, force: true });
    });
  });
}

if (require.main === module) {
  Promise.resolve(process.argv.slice(2)).then(convert).catch(function(error) {
    console.error(error.message);
    process.exitCode = 1;
  });
} else {
  module.exports.getHeader = getHeader;
  module.exports.getHeaderWithType = getHeaderWithType;
  module.exports.getRawDataStream = getRawDataStream;
}
