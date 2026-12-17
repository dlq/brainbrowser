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
      self.postMessage({ error: true, error_message: "Invalid FreeSurfer ASCII intensity data." });
      return;
    }
    self.postMessage(result, [result.values.buffer]);
  });

  function parse(data) {
    if (typeof data !== "string") throw new TypeError();
    var rows = /[^\r\n]+/g;
    var decimal = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;
    var count = 0, min = Infinity, max = -Infinity;
    data = data.trim();
    while (rows.test(data)) count++;
    if (!count) throw new RangeError();

    function number(token) {
      if (!decimal.test(token)) throw new TypeError();
      var value = Math.fround(Number(token));
      if (!Number.isFinite(value)) throw new RangeError();
      return value;
    }

    // Dense, zero-based vertex IDs may be padded or out of row order.
    // Each slot must be written exactly once with a finite scalar.
    var values = new Float32Array(count).fill(NaN);
    for (var i = 0; i < count; i++) {
      var fields = rows.exec(data)[0].trim().split(/\s+/, 6);
      if (fields.length !== 5 || !/^\d+$/.test(fields[0])) throw new TypeError();
      var id = Number(fields[0]);
      if (id >= count || !Number.isNaN(values[id])) throw new RangeError();
      for (var j = 1; j < 4; j++) number(fields[j]); // vertex coordinates
      var value = number(fields[4]);
      values[id] = value;
      min = Math.min(min, value);
      max = Math.max(max, value);
    }
    return { values: values, min: min, max: max };
  }
})();

