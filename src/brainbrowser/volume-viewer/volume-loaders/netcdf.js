/*
* BrainBrowser: Web-based Neurological Visualization Tools
* (https://brainbrowser.cbrain.mcgill.ca)
*
* Copyright (C) 2016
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
* Author: Robert D. Vincent (robert.d.vincent@mcgill.ca)
*
* Interprets a MODERATE subset of the NetCDF classic format for the
* volume viewer. This is sufficient to parse most MINC 1.0 files, but
* may not handle NetCDF from other sources!!
*
* For details on the NetCDF format, see:
* https://earthdata.nasa.gov/files/ESDS-RFC-011v2.00.pdf
*/

(function () {
  "use strict";

  /* netcdf type codes. */
  var type_enum = {
    BYTE: 1,
    CHAR: 2,
    SHORT: 3,
    INT: 4,
    FLOAT: 5,
    DOUBLE: 6
  };

  var array_types = [null, Uint8Array, Int8Array, Int16Array, Int32Array, Float32Array, Float64Array];
  var native_little_endian = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1;

  /* Returns the size in bytes for the given type.
   */
  function typeSize(typ) {
    if (typ >= type_enum.BYTE && typ < array_types.length) {
      return array_types[typ].BYTES_PER_ELEMENT;
    }
    throw new Error("Unknown NetCDF type " + typ);
  }

  // NetCDF classic encodes signedness separately in MINC. Interpret the
  // image and its integer bounds with the same sign, preserving each width.
  function withSign(data, unsigned) {
    var Type;
    if (unsigned && data instanceof Int16Array) {
      Type = Uint16Array;
    } else if (unsigned && data instanceof Int32Array) {
      Type = Uint32Array;
    } else if (!unsigned && data instanceof Uint8Array) {
      Type = Int8Array;
    } else {
      return data;
    }
    return new Type(data.buffer, data.byteOffset, data.length);
  }

  function mincify(link, dimensions, lengths) {
    var data = link.array;
    var sign = link.attributes.signtype;
    if (link.name === "image" && data) {
      var unsigned = sign === "unsigned" || (!sign && data instanceof Uint8Array);
      link.array = withSign(data, unsigned);
      ["valid_range", "valid_min", "valid_max"].forEach(function(key) {
        if (link.attributes[key]) {
          link.attributes[key] = withSign(link.attributes[key], unsigned);
        }
      });
    }

    if (lengths.has(link.name)) {
      link.attributes.length = Int32Array.of(lengths.get(link.name));
    }
    if (link.dimids.length) {
      link.attributes.dimorder = link.dimids.map(function(id) { return dimensions[id].name; }).join(",");
    }
  }

  var VolumeViewer = BrainBrowser.VolumeViewer;

  /**
   * @doc function
   * @name VolumeViewer.utils.netcdfReader
   * @param {object} abuf The ArrayBuffer containing the data to be
   * parsed.
   * @param {boolean} debug True if we should print debugging information
   * to the console.
   * @returns A 'link' object that corresponds to the root of the NetCDF
   * file structure.
   * @description Attempts to interpret an ArrayBuffer as an NetCDF file.
   */
  VolumeViewer.utils.netcdfReader = function (abuf, debug) {
    /* 'global' variables. */
    var dv_offset = 0;
    var dv = new DataView(abuf);
    var file_dimensions = [];
    var lengths = new Map();
    var variableNames = new Set();
    var hasRecordDimension = false;

    debug = debug || false;

    /* Function to create and initialize one of our internal
     * 'link' objects,  which represents a NetCDF variable.
     */
    function createLink() {
      return {
        // internal/private
        begin: 0,
        vsize: 0,
        // permanent/global
        name: "",
        attributes: Object.create(null),
        children: [],
        array: undefined,
        type: -1,
        dims: [],
        nelem: 0
      };
    }

    /* helper functions for access to our DataView. */
    function getU8() {
      var v = dv.getUint8(dv_offset);
      dv_offset += 1;
      return v;
    }

    function getU32() {
      var v = dv.getUint32(dv_offset);
      dv_offset += 4;
      return v;
    }

    function getName() {
      var length = getU32();
      var size = pad(length);
      if (!length || size > dv.byteLength - dv_offset) throw new Error("Invalid NetCDF name length");
      var name = "";
      for (var i = 0; i < size; i++) {
        var byte = getU8();
        if (i < length) {
          if (!byte) throw new Error("Invalid NetCDF name");
          name += String.fromCharCode(byte);
        } else if (byte) {
          throw new Error("Invalid NetCDF name padding");
        }
      }
      return name;
    }

    // pad to nearest 4 byte boundary.
    function pad(n) {
      return Math.floor((n + 3) / 4) * 4;
    }

    // NetCDF is big-endian with four-byte alignment, including for doubles.
    // Copy before swapping bytes so that the caller can reuse the file.
    function getArray(typ, n_bytes, offset) {
      var width = typeSize(typ);
      var ArrayType = array_types[typ];
      if (offset === undefined) {
        offset = dv_offset;
        dv_offset += pad(n_bytes);
      }
      if (n_bytes > dv.byteLength - offset) {
        throw new RangeError("Incomplete NetCDF data.");
      }
      if (width === 1) {
        return new ArrayType(abuf, offset, n_bytes);
      }
      var bytes = abuf.slice(offset, offset + n_bytes);
      if (native_little_endian) {
        VolumeViewer.utils.swapn(new Uint8Array(bytes), width);
      }
      return new ArrayType(bytes);
    }

    /* Generic function for reading "tagged lists", which
     * correspond to dimensions, attributes, and/or variables
     * in NetCDF classic.
     */
    function taggedList(expected_tag, item_func, func_arg) {
      var i;
      var tag = getU32();
      var n_elements = getU32();

      if (tag === expected_tag) {
        for (i = 0; i < n_elements; i++) {
          item_func(func_arg);
        }
      } else if (tag !== 0 || n_elements !== 0) {
        throw new Error("Unexpected NetCDF list tag or count");
      }
    }

    /* Read a NetCDF dimension from the buffer.
     * The dimension will be saved in the array file_dimensions.
     */
    function dimension() {
      var dimname = getName();
      var dimlen = getU32();
      if (lengths.has(dimname)) throw new Error("Duplicate NetCDF dimension");
      lengths.set(dimname, dimlen || numrec);
      if (dimlen === 0) {
        if (hasRecordDimension) throw new Error("Multiple NetCDF record dimensions");
        hasRecordDimension = true;
      }
      file_dimensions.push({ name: dimname, length: dimlen });
    }

    /* Read a NetCDF attribute from the buffer.
     * The attribute will be saved in the attributes array of
     * the link.
     */
    function attribute(link) {
      var name = getName();
      if (name in link.attributes) throw new Error("Duplicate NetCDF attribute");
      var nc_type = getU32();
      var nelems = getU32();
      var value = getArray(nc_type, typeSize(nc_type) * nelems);
      if (nc_type === type_enum.CHAR) {
        var str = "";
        var i;
        for (i = 0; i < value.length; i++) {
          var chr = value[i];
          if (chr === 0) {
            break;
          }
          str += String.fromCharCode(chr);
        }
        value = str;
      }
      link.attributes[name] = value;
    }

    /* Read a tagged list consisting of NetCDF attributes.
     */
    function attributes(link) {
      taggedList(12, attribute, link);
    }

    /* Read a NetCDF variable from the buffer.
     * A new "link" object will be created and added to the children
     * of the parent.
     *
     * Two non-obvious extensions: 1. The automatic creation
     * of a "dimorder" attribute that indicates the dimension names
     * associated with this variable. 2. The similar creation
     * of a "length" attribute reflecting the dimension length for
     * dimension variables.
     */
    function variable(parent) {
      var i;
      var name = getName();
      var ndims = getU32();
      var dims = [];
      var dimids = [];
      var dimid;
      var child = createLink();
      if (variableNames.has(name)) throw new Error("Duplicate NetCDF variable");
      variableNames.add(name);

      /* Get the dimension id's associated with this variable. */
      for (i = 0; i < ndims; i++) {
        dimid = getU32();
        if (dimid >= file_dimensions.length) {
          throw new Error("Illegal dimension id: " + dimid);
        }
        dimids.push(dimid);
        dims.push(file_dimensions[dimid].length);
        if (i && dims[i] === 0) throw new Error("NetCDF record dimension must come first");
      }

      attributes(child);
      child.name = name;
      child.type = getU32();
      child.dims = dims;
      child.dimids = dimids;
      child.vsize = getU32();
      child.begin = getU32();
      child.nelem = dims.reduce(function(bytes, length) {
        return bytes * (length || 1);
      }, typeSize(child.type));
      if (!Number.isSafeInteger(child.nelem)) throw new RangeError("Invalid NetCDF variable size");
      parent.children.push(child);
      if (dims[0] === 0) recvar.push(child);
      else fixed.push(child);
    }

    // Check all offsets against the complete header before interpreting
    // samples. Fixed variables precede the interleaved record section.
    function readData() {
      var end = dv_offset;
      fixed.forEach(function(link) {
        if (link.begin < end || link.begin % 4) throw new Error("Invalid NetCDF variable offset");
        if (link.vsize !== pad(link.nelem)) throw new Error("Invalid NetCDF variable size");
        end = link.begin + link.nelem;
      });
      var stride = 0;
      recvar.forEach(function(link, index) {
        if (link.begin < end || link.begin % 4 || (index && link.begin !== end)) {
          throw new Error("Invalid NetCDF record offset");
        }
        // Classic NetCDF packs a sole record variable without padding.
        // libnetcdf reports a padded vsize even then, while SciPy omits it.
        var size = recvar.length === 1 ? link.nelem : pad(link.nelem);
        if (numrec && link.vsize !== size && link.vsize !== pad(link.nelem)) {
          throw new Error("Invalid NetCDF variable size");
        }
        stride += size;
        end = link.begin + size;
      });
      fixed.forEach(function(link) {
        link.array = getArray(link.type, link.nelem, link.begin);
      });
      recvar.forEach(function(link) {
        if (numrec && (numrec - 1) * stride + link.nelem > dv.byteLength - link.begin) {
          throw new RangeError("Incomplete NetCDF records.");
        }
        if (debug) console.log(link.name + " " + link.nelem + " " + link.vsize + " " + numrec);
        link.dims[0] = numrec;
        var count = link.nelem / typeSize(link.type);
        link.array = new array_types[link.type](count * numrec);
        for (var j = 0; j < numrec; j++) {
          link.array.set(getArray(link.type, link.nelem, link.begin + stride * j), count * j);
        }
      });
    }

    // CDF-1 uses 32-bit big-endian offsets.
    if (dv.byteLength < 4 || getU32() !== 0x43444601) {
      throw new Error("Expected a classic NetCDF file");
    }
    var root = createLink();
    var numrec = getU32();      // number of records.
    var fixed = [];
    var recvar = [];            // record variable list.
    taggedList(10, dimension);
    attributes(root);
    taggedList(11, variable, root);
    readData();
    root.children.forEach(function(link) {
      mincify(link, file_dimensions, lengths);
    });
    root.dimensions = file_dimensions;
    root.numrec = numrec;
    return root;
  };
})();
