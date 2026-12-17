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
    throw 'Unknown type ' + typ;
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

  function mincify(link, dimids, file_dimensions, numrec) {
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

    var i;
    for (i = 0; i < file_dimensions.length; i++) {
      if (file_dimensions[i].name === link.name) {
        link.attributes.length = Int32Array.of(file_dimensions[i].length || numrec);
        break;
      }
    }

    var dimorder = "";
    var dimid;
    for (i = 0; i < dimids.length; i++) {
      dimid = dimids[i];
      if (dimorder.length > 0) {
        dimorder += ",";
      }
      dimorder += file_dimensions[dimid].name;
    }
    if (dimorder.length > 0) {
      link.attributes.dimorder = dimorder;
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
    var little_endian = false;
    var dv = new DataView(abuf);
    var file_dimensions = [];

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
        attributes: {},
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
      var v = dv.getUint32(dv_offset, little_endian);
      dv_offset += 4;
      return v;
    }

    function getString(length) {
      var r = "";
      var i;
      var c;
      for (i = 0; i < length; i += 1) {
        c = getU8();
        if (c === 0) {
          dv_offset += (length - i - 1);
          break;
        }
        r += String.fromCharCode(c);
      }
      return r;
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

    /* Read and verify the magic number in a NetCDF file.
     * We support only version 1 files, so the first 4 bytes
     * should be "CDF\001".
     */
    function magic() {
      var s = getString(3);
      if (s !== 'CDF')
        return false;
      var v = getU8();
      if (v !== 1)
        return false;
      return true;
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
        throw new Error("Protocol error.");
      }
    }

    /* Read a NetCDF dimension from the buffer.
     * The dimension will be saved in the array file_dimensions.
     */
    function dimension() {
      var namelen = getU32();
      var dimname = getString(pad(namelen));
      var dimlen = getU32();
      file_dimensions.push({ name: dimname, length: dimlen });
    }

    /* Read a tagged list consisting of NetCDF dimensions.
     */
    function dimensions() {
      taggedList(10, dimension);
    }

    /* Read a NetCDF attribute from the buffer.
     * The attribute will be saved in the attributes array of
     * the link.
     */
    function attribute(link) {
      var namelen = getU32();
      var name = getString(pad(namelen));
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
      var namelen = getU32();
      var name = getString(pad(namelen));
      var ndims = getU32();
      var dims = [];
      var dimids = [];
      var dimid;
      var child = createLink();
      var is_record = false;

      /* Get the dimension id's associated with this variable. */
      for (i = 0; i < ndims; i++) {
        dimid = getU32();
        if (dimid < 0 || dimid >= file_dimensions.length) {
          throw new Error("Illegal dimension id: " + dimid);
        }
        dimids.push(dimid);
        dims.push(file_dimensions[dimid].length);
        if (dims[i] === 0) {
          is_record = true;
        }
      }

      attributes(child);
      var nc_type = getU32();    // data type
      var vsize = getU32();      // size in bytes
      var begin = getU32();      // offset in file

      child.name = name;
      child.type = nc_type;
      child.dims = dims;
      child.dimids = dimids;
      child.vsize = vsize;
      child.begin = begin;
      child.nelem = 1;
      for (i = 0; i < dims.length; i++) {
        if (dims[i] !== 0) {
          child.nelem *= dims[i];
        }
      }
      child.nelem *= typeSize(nc_type);
      parent.children.push(child);

      if (is_record) {
        var record_bytes = child.nelem * numrec;
        if (record_bytes > dv.byteLength - begin) {
          throw new RangeError("Incomplete NetCDF records.");
        }
        child.dims[0] = numrec;
        child.array = new array_types[nc_type](record_bytes / typeSize(nc_type));
        recvar.push(child);
      } else if (begin + child.nelem <= dv.byteLength) {
        /* It is possible for the beginning to be after the end of the file.
         */
        child.array = getArray(nc_type, child.nelem, begin);
      }

      mincify(child, dimids, file_dimensions, numrec); // <-- MINC specific stuff
    }

    /* Read a tagged list consisting of NetCDF attributes.
     */
    function variables(root) {
      taggedList(11, variable, root);
    }

    /* Read the record variable data.
     */
    function records() {
      var i;
      var j;
      var recsz = 0;
      var file_offset;
      var array_offset;
      var link;

      for (i = 0; i < recvar.length; i++) {
        link = recvar[i];
        recsz += link.vsize;
      }

      for (i = 0; i < recvar.length; i++) {
        link = recvar[i];
        if (debug) {
          console.log(link.name + " " + link.nelem + " " + link.vsize + " " + numrec);
        }
        file_offset = link.begin;
        array_offset = 0;
        var tmp;
        for (j = 0; j < numrec; j++) {
          tmp = getArray(link.type, link.nelem, file_offset);
          link.array.set(tmp, array_offset);
          file_offset += recsz;
          array_offset += tmp.length;
        }
      }
    }

    /* The core of the NetCDF reader:
     * 1. Check the magic number.
     * 2. Read the numrec value.
     * 3. Read the list of dimensions.
     * 4. Read the list of global attributes.
     * 5. Read the list of variables.
     */
    if (!magic()) {
      throw new Error("Sorry, this does not look like a NetCDF file.");
    }
    var root = createLink();
    var numrec = getU32();      // number of records.
    var recvar = [];            // record variable list.
    dimensions();
    attributes(root);
    variables(root);
    records();
    root.dimensions = file_dimensions;
    root.numrec = numrec;
    return root;
  };
})();
