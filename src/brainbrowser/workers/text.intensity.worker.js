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
* @author: Nicolas Kassis
*/

(function() {
  "use strict";

  self.addEventListener("message", function(e) {
    var result;
    try {
      result = parse(e.data.data);
    } catch (error) {
      self.postMessage({ error: true, error_message: "Invalid text intensity data." });
      return;
    }
    self.postMessage(result, [result.values.buffer]);
  });

  function parse(data) {
    if (typeof data !== "string") throw new TypeError();
    var tokens = /\S+/g;
    var decimal = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;
    var count = 0, min = Infinity, max = -Infinity;
    // Count before allocating, without retaining a second array of strings.
    while (tokens.test(data)) count++;
    if (!count) throw new RangeError();

    var values = new Float32Array(count);
    for (var i = 0; i < count; i++) {
      var token = tokens.exec(data)[0];
      if (!decimal.test(token)) throw new TypeError();
      values[i] = Number(token);
      if (!Number.isFinite(values[i])) throw new RangeError();
      min = Math.min(min, values[i]);
      max = Math.max(max, values[i]);
    }
    return { values: values, min: min, max: max };
  }
})();

