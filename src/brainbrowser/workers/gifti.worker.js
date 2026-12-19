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

/**
 * @author Robert D Vincent
 * GIFTI shape and scalar worker. The private gifti-reader.js dependency
 * supplies the pinned SAX XML parser. Binary decoding stays in this worker.
 */

(function() {
  "use strict";

  // Bound input text separately from the selected arrays' combined storage.
  var MAX_BYTES = 512 * 1024 * 1024;

  function decimal(token, integer) {
    if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(token)) return NaN;
    // An exponent can make a decimal integral. Check the remaining fractional
    // digits before Number rounds a nonzero fraction into a valid vertex ID.
    if (integer && /[.eE]/.test(token)) {
      var parts = token.split(/[eE]/);
      var places = (parts[0].split(".")[1] || "").length - Number(parts[1] || 0);
      if (places > 0 && /[1-9]/.test(parts[0].replace(".", "").slice(-places))) return NaN;
    }
    return +token;
  }

  self.addEventListener("message", async function(e) {
    var input = e.data;
    try {
      if (!self.sax) importScripts(input.url + "gifti-reader.js");
      var result = await parse(input.data, input.options || {});
      var transfer = result.vertices ?
        [result.vertices.buffer, result.shapes[0].indices.buffer] : [result.values.buffer];
      self.postMessage(result, transfer);
    } catch (error) {
      self.postMessage({ error: true, error_message: error.message || "Invalid GIFTI data." });
    }
  });

  // Read only the payloads and numeric colour entries used by the classic
  // viewer. Never expose XML excerpts or parser errors to the caller.
  function readXML(text) {
    var parser = self.sax.parser(true, { strictEntities: true });
    var stack = [], arrays = [], labels = new Map();
    var declared, array, root = false;

    function invalid() { throw new Error("Invalid GIFTI XML."); }
    parser.onerror = parser.onsgmldeclaration = invalid;
    // A SYSTEM identifier is conventional. SAX never fetches the resource.
    // Reject internal subsets and custom entities.
    parser.ondoctype = function(value) {
      if (value.includes("[") || !/^\s*GIFTI(?:\s|$)/.test(value)) invalid();
    };
    parser.onopentag = function({ name, attributes }) {
      var parent = stack[stack.length - 1];
      if (stack.length >= 64 || parent === "Data" || (parent && name === "GIFTI")) invalid();
      if (!parent) {
        if (root || name !== "GIFTI") invalid();
        root = true;
        declared = attributes.NumberOfDataArrays;
      } else if (name === "DataArray") {
        if (parent !== "GIFTI" || arrays.length >= 16384) invalid();
        array = { attributes, data: null };
        arrays.push(array);
      } else if (name === "Data") {
        if (parent !== "DataArray" || array.data !== null) invalid();
        array.data = "";
      } else if (name === "LabelTable") {
        if (parent !== "GIFTI") invalid();
      } else if (name === "Label") {
        if (parent !== "LabelTable" || labels.size >= 65536) invalid();
        var id = attributes.Key ?? attributes.Index;
        var key = decimal(id?.trim(), true);
        if (!Number.isSafeInteger(key) || labels.has(key)) invalid();
        var channels = [attributes.Red, attributes.Green, attributes.Blue, attributes.Alpha];
        // Label names without a colour table still carry valid scalar values.
        if (channels.every(value => value === undefined)) {
          labels.set(key, "");
        } else {
          var rgba = channels.map((value, i) => i === 3 && value === undefined ? 1 : decimal(value?.trim()));
          if (rgba.some(value => !Number.isFinite(value) || value < 0 || value > 1)) invalid();
          labels.set(key, [key, ...rgba].join(" ") + "\n");
        }
      }
      stack.push(name);
    };
    parser.ontext = parser.oncdata = function(value) {
      if (stack[stack.length - 1] === "Data") array.data += value;
    };
    parser.onclosetag = function(name) {
      if (stack.pop() !== name) invalid();
      if (name === "DataArray") {
        if (array.data === null) invalid();
        array = null;
      }
    };
    try {
      for (var n = 0; n < text.length; n += 32768) parser.write(text.slice(n, n + 32768));
      parser.close();
    } catch (error) { invalid(); }
    if (!root || stack.length || (declared !== undefined && decimal(declared.trim(), true) !== arrays.length)) invalid();
    return { arrays, labels };
  }

  function describe(array, width, budget) {
    var attr = array.attributes;
    if (attr.Endian !== undefined && !["BigEndian", "LittleEndian"].includes(attr.Endian) ||
        attr.ArrayIndexingOrder !== undefined && !["RowMajorOrder", "ColumnMajorOrder"].includes(attr.ArrayIndexingOrder)) {
      throw new Error("Invalid GIFTI byte or index order.");
    }
    var rows = decimal(attr.Dim0?.trim(), true);
    var count = rows * width;
    var shape = decimal(attr.Dimensionality?.trim(), true);
    if (!Number.isSafeInteger(rows) || rows < 1 ||
        !(shape === 1 && width === 1 || shape === 2 && decimal(attr.Dim1?.trim(), true) === width)) {
      throw new Error("Invalid GIFTI array dimensions.");
    }
    var Type = attr.DataType === "NIFTI_TYPE_FLOAT32" ? Float32Array :
      attr.DataType === "NIFTI_TYPE_INT32" ? Int32Array : attr.DataType === "NIFTI_TYPE_UINT8" ? Uint8Array : null;
    if (!Type) throw new Error("Unsupported GIFTI data type.");
    var size = count * Type.BYTES_PER_ELEMENT;
    if (!Number.isSafeInteger(size) || size > budget.remaining) {
      throw new RangeError("GIFTI arrays exceed decoded byte budget.");
    }
    budget.remaining -= size;
    return { array, rows, count, width, size, Type };
  }

  // Decode at most 3 KiB of input per pull. Feeding the whole compressed array
  // to one transform call can queue its entire expansion before the first read.
  function decodeBlock(text, start) {
    var binary = atob(text.slice(start, start + 4096));
    var block = new Uint8Array(binary.length);
    for (var i = 0; i < block.length; i++) block[i] = binary.charCodeAt(i);
    return block;
  }

  async function binaryData(array, size) {
    var text = array.data.replace(/\s+/g, "");
    if (text.length % 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(text)) {
      throw new Error("Invalid GIFTI Base64 data.");
    }
    var bytes = text.length / 4 * 3 - (text.endsWith("==") ? 2 : text.endsWith("=") ? 1 : 0);
    if (bytes > MAX_BYTES) throw new RangeError("GIFTI binary input exceeds byte limit.");
    if (array.attributes.Encoding === "Base64Binary") {
      if (bytes !== size) throw new Error("Incorrect GIFTI byte count.");
      var plain = new Uint8Array(size);
      for (var i = 0; i < text.length; i += 4096) plain.set(decodeBlock(text, i), i / 4 * 3);
      return plain.buffer;
    }

    if (typeof DecompressionStream !== "function") {
      throw new Error("Compressed GIFTI requires DecompressionStream.");
    }
    // GZipBase64Binary files in the wild use both gzip and zlib framing.
    var signature = atob(text.slice(0, 4));
    var gzip = signature.charCodeAt(0) === 31 && signature.charCodeAt(1) === 139;
    var cursor = 0;
    var source = new ReadableStream({
      pull(controller) {
        if (cursor >= text.length) return controller.close();
        controller.enqueue(decodeBlock(text, cursor));
        cursor += 4096;
      }
    }, { highWaterMark: 0 });
    var reader = source.pipeThrough(new DecompressionStream(gzip ? "gzip" : "deflate")).getReader();
    var output = new Uint8Array(size);
    var offset = 0;
    try {
      // Read through EOF even after receiving exactly size bytes. Only then
      // has the native decoder checked the checksum and final trailer.
      while (true) {
        var chunk = await reader.read();
        if (chunk.done) break;
        if (chunk.value.byteLength > size - offset) {
          await reader.cancel();
          throw new RangeError("GIFTI output exceeds declared byte count.");
        }
        output.set(chunk.value, offset);
        offset += chunk.value.byteLength;
      }
    } catch (error) {
      if (error instanceof RangeError) throw error;
      throw new Error("Invalid compressed GIFTI data or trailer.");
    } finally {
      reader.releaseLock();
    }
    if (offset !== size) throw new Error("Incorrect GIFTI byte count.");
    return output.buffer;
  }

  async function readArray({ array, rows, count, width, size, Type }) {
    var attr = array.attributes;
    var values, i;
    if (attr.Encoding === "ASCII") {
      var tokens = /\S+/g;
      if (array.data.length < count * 2 - 1) throw new Error("Incorrect GIFTI element count.");
      values = new Type(count);
      for (i = 0; i < count; i++) {
        var token = tokens.exec(array.data);
        if (!token) throw new Error("Incorrect GIFTI element count.");
        var value = decimal(token[0], Type !== Float32Array);
        values[i] = value;
        if (Type !== Float32Array && values[i] !== value) throw new Error("Invalid GIFTI number.");
      }
      if (tokens.test(array.data)) throw new Error("Incorrect GIFTI element count.");
    } else if (attr.Encoding === "Base64Binary" || attr.Encoding === "GZipBase64Binary") {
      values = new Type(await binaryData(array, size));
      var little = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1;
      if (Type !== Uint8Array && little !== (attr.Endian !== "BigEndian")) {
        var view = new DataView(values.buffer);
        for (i = 0; i < values.byteLength; i += 4) {
          view.setUint32(i, view.getUint32(i), true);
        }
      }
    } else {
      throw new Error("Unsupported GIFTI encoding.");
    }

    if (Type === Float32Array && !values.every(Number.isFinite)) {
      throw new Error("Invalid GIFTI floating-point value.");
    }
    if (width > 1 && attr.ArrayIndexingOrder === "ColumnMajorOrder") {
      var interleaved = new Type(count);
      for (i = 0; i < count; i++) {
        interleaved[i] = values[(i % width) * rows + Math.floor(i / width)];
      }
      return interleaved;
    }
    return values;
  }

  async function parse(data, options) {
    var limit = options.maxDecodedBytes === undefined ? MAX_BYTES : options.maxDecodedBytes;
    if (!Number.isSafeInteger(limit) || limit < 0 || limit > MAX_BYTES) {
      throw new RangeError("Invalid GIFTI decoded byte budget.");
    }
    if (typeof data !== "string" || data.length > MAX_BYTES) {
      throw new RangeError("Invalid or oversized GIFTI XML input.");
    }
    var budget = { remaining: limit };
    var { arrays, labels } = readXML(data);
    if (!arrays.length) throw new Error("Missing GIFTI arrays.");
    var points = arrays.find(item => item.attributes.Intent === "NIFTI_INTENT_POINTSET");
    var triangles = arrays.find(item => item.attributes.Intent === "NIFTI_INTENT_TRIANGLE");
    if (points || triangles) {
      if (!points || !triangles || points.attributes.DataType !== "NIFTI_TYPE_FLOAT32" ||
          triangles.attributes.DataType !== "NIFTI_TYPE_INT32") {
        throw new Error("Expected GIFTI points and triangle indices.");
      }
      // Check the complete geometry before allocating either typed array.
      var pointInfo = describe(points, 3, budget);
      var triangleInfo = describe(triangles, 3, budget);
      var vertices = await readArray(pointInfo);
      var indices = await readArray(triangleInfo);
      if (indices.some(function(index) { return index < 0 || index >= vertices.length / 3; })) {
        throw new Error("Invalid GIFTI triangle index.");
      }
      return { type: "polygon", vertices: vertices, shapes: [{ indices: indices }] };
    }

    var values = await readArray(describe(arrays[0], 1, budget));
    var result = { values: values, min: values[0], max: values[0] };
    for (var i = 1; i < values.length; i++) {
      result.min = Math.min(result.min, values[i]);
      result.max = Math.max(result.max, values[i]);
    }
    var colors = Array.from(labels.keys()).sort((a, b) => a - b).map(key => labels.get(key)).join("");
    if (colors) result.colors = colors;
    if (arrays[0].attributes.Intent === "NIFTI_INTENT_LABEL") result.is_label = true;
    return result;
  }
})();
