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
 * Interprets a subset of the HDF5 format for the volume viewer.  This
 * is sufficient to parse most MINC 2.0 files, but may not handle HDF5
 * from other sources!!
 *
 * Relies on pako (https://github.com/nodeca/pako) to inflate
 * compressed data chunks.
 *
 * For details on the HDF5 format, see:
 * https://www.hdfgroup.org/HDF5/doc/H5.format.html
 */
(function () {
  'use strict';

  var signed_types = { 1: Int8Array, 2: Int16Array, 4: Int32Array };
  var unsigned_types = { 1: Uint8Array, 2: Uint16Array, 4: Uint32Array };
  var native_big_endian = new Uint8Array(new Uint16Array([1]).buffer)[0] === 0;

  function defined(x) {
    return typeof x !== 'undefined';
  }

  function typeIsFloat(data) {
    return data instanceof Float32Array || data instanceof Float64Array;
  }

  // Parse the HDF5 metadata first. Only the primary MINC image and
  // its calibration tables need decoded sample arrays.
  function hdf5Reader(abuf, limit) {
    var remaining = limit === undefined ? 1024 * 1024 * 1024 : limit;
    if (!Number.isSafeInteger(remaining) || remaining < 0) throw new RangeError("Invalid decoded byte limit");
    var dv_offset = 0;
    var dv = new DataView(abuf);
    var superblk = {};

    function createLink() {
      return {
        name: "",
        attributes: Object.create(null),
        children: [],
        hdr_offset: 0,
        data_offset: 0,
        data_length: 0,
        chunk_size: 0,
        chunk_dims: [],
        sym_btree: 0,
        sym_lheap: 0,
        inflate: false,
        type: null,
        dims: null
      };
    }

    function skip(n_bytes) {
      dv_offset += n_bytes;
    }

    function seek(new_offset) {
      dv_offset = new_offset;
    }

    function tell() {
      return dv_offset;
    }

    /* helper functions for access to our DataView. */
    function getU8() {
      var v = dv.getUint8(dv_offset);
      dv_offset += 1;
      return v;
    }
    function getU16() {
      var v = dv.getUint16(dv_offset, true);
      dv_offset += 2;
      return v;
    }
    function getU32() {
      var v = dv.getUint32(dv_offset, true);
      dv_offset += 4;
      return v;
    }

    // HDF5 reserves all-one addresses for unallocated storage. Lengths
    // and addresses can have different widths in the same file.
    function getU64() {
      var low = getU32();
      var high = getU32();
      if (high === 0xffffffff && low === 0xffffffff) return Infinity;
      return high * 4294967296 + low;
    }
    function getOffset(size) {
      if (!defined(size)) size = superblk.offsz;
      if (size === 8) return getU64();
      if (size !== 4) throw new Error("Unsupported HDF5 offset size " + size);
      var address = getU32();
      return address === 0xffffffff ? Infinity : address;
    }
    function getLength(size) {
      if (!defined(size)) size = superblk.lensz;
      if (size === 8) return getU64();
      if (size !== 4) throw new Error("Unsupported HDF5 length size " + size);
      return getU32();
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

    // The HDF5 container is little-endian, but each numeric dataset or
    // attribute declares its own byte order. Never swap the caller's bytes.
    function getArray(type, n_bytes, offset) {
      var Type = type.Type;
      var width = type.width;
      if (!defined(offset)) {
        offset = dv_offset;
        dv_offset += n_bytes;
      }
      if (!Number.isSafeInteger(n_bytes) || n_bytes < 0 || n_bytes % width ||
          n_bytes > superblk.eof_addr - offset) {
        throw new RangeError("Invalid HDF5 numeric data length");
      }
      if (type.swap || offset % width) {
        var copy = abuf.slice(offset, offset + n_bytes);
        if (type.swap) VolumeViewer.utils.swapn(new Uint8Array(copy), width);
        return new Type(copy);
      }
      return new Type(abuf, offset, n_bytes / width);
    }

    /* Get a variably-sized integer from the DataView. */
    function getUXX(n) {
      if (n === 1) return getU8();
      if (n === 2) return getU16();
      if (n === 4) return getU32();
      if (n === 8) return getU64();
      var v = 0;
      for (var i = n - 1; i >= 0; i--) {
        v = v * 256 + dv.getUint8(dv_offset + i);
      }
      dv_offset += n;
      return v;
    }

    /* Verify that the expected signature is found at this offset.
     */
    function checkSignature(str) {
      var i;
      for (i = 0; i < str.length; i += 1) {
        if (dv.getUint8(dv_offset + i) !== str.charCodeAt(i)) {
          return false;
        }
      }
      skip(str.length);
      return true;
    }

    function hdf5Superblock() {
      var sb = {};
      if (!checkSignature("\u0089HDF\r\n\u001A\n")) {
        throw new Error('Bad magic string in HDF5');
      }
      sb.sbver = getU8();
      if (sb.sbver > 2) {
        throw new Error('Unsupported HDF5 superblock version ' + sb.sbver);
      }
      if (sb.sbver <= 1) skip(4); // auxiliary format versions and padding
      sb.offsz = getU8();
      sb.lensz = getU8();
      skip(1); // reserved in v0/v1, file consistency flags in v2
      if (sb.sbver <= 1) {
        sb.gln_k = getU16();
        skip(6); // group index parameters and file consistency flags
        if (sb.sbver === 1) skip(4); // indexed storage parameters
      }
      skip(2 * sb.offsz); // base and auxiliary addresses
      sb.eof_addr = getOffset(sb.offsz);
      if (sb.sbver <= 1) {
        skip(sb.offsz); // driver info
        getLength(sb.lensz); // root link name offset
      }
      sb.root_addr = getOffset(sb.offsz);
      if (sb.eof_addr < tell() || sb.eof_addr > dv.byteLength || sb.root_addr >= sb.eof_addr) {
        throw new RangeError("Invalid HDF5 file extent");
      }
      return sb;
    }

    /* read the v2 fractal heap header */
    function hdf5FractalHeapHeader() {
      var fh = { address: tell() };
      if (!checkSignature("FRHP")) {
        throw new Error('Bad or missing FRHP signature');
      }
      if (getU8() !== 0) throw new Error("Unsupported HDF5 heap version");
      fh.idlen = getU16();
      if (getU16()) throw new Error("Filters present in fractal heap.");
      fh.flags = getU8();
      skip(4 + superblk.lensz); // maximum managed size and next huge ID
      fh.objbta = getOffset(); // huge-object index
      skip(4 * superblk.lensz + superblk.offsz); // free space, allocation and iterator
      fh.heap_nobj = getLength();
      skip(superblk.lensz); // huge object bytes
      fh.heap_nhuge = getLength();
      skip(2 * superblk.lensz); // tiny object bytes and count
      fh.table_width = getU16();
      fh.start_blksz = getLength();
      fh.max_blksz = getLength();
      fh.offset_bytes = Math.ceil(getU16() / 8);
      skip(2); // initial root row count
      fh.root_addr = getOffset();
      fh.rows = getU16();
      fh.blocks = fh.heap_nobj ? hdf5HeapBlocks(fh) : [];
      return fh;
    }

    /* read the v2 btree header */
    function hdf5V2BtreeHeader() {
      var bh = {};
      if (!checkSignature("BTHD")) {
        throw new Error('Bad or missing BTHD signature');
      }
      bh.ver = getU8();
      bh.type = getU8();
      bh.nodesz = getU32();
      bh.recsz = getU16();
      bh.depth = getU16();
      skip(2); // split and merge percentages
      bh.root_addr = getOffset();
      bh.root_nrec = getU16();
      bh.total_nrec = getLength();
      return bh;
    }

    function hdf5IndexedAttributes(fh, bh, link) {
      // Type 8 records have an eight-byte heap ID followed by the flags,
      // creation order and name hash. Only the ID locates the attribute.
      var offsetBytes = fh.offset_bytes;
      if (bh.type !== 8 || fh.idlen !== 8 || offsetBytes < 1 || offsetBytes > 6 ||
          bh.total_nrec !== fh.heap_nobj + fh.heap_nhuge) {
        throw new Error("Invalid HDF5 attribute heap");
      }

      // Huge attributes live outside the managed heap. Read their type 1
      // index once so each attribute can resolve its ID directly.
      var huge = new Map();
      if (fh.heap_nhuge) {
        seek(fh.objbta);
        var index = hdf5V2BtreeHeader();
        if (index.type !== 1 || index.total_nrec !== fh.heap_nhuge) {
          throw new Error("Invalid HDF5 huge attribute index");
        }
        hdf5V2Btree(index, superblk.offsz + 2 * superblk.lensz, function() {
          var address = getOffset(), length = getLength(), id = getLength();
          if (huge.has(id) || !Number.isSafeInteger(id) || !length || length > dv.byteLength - address) {
            throw new Error("Invalid HDF5 huge attribute");
          }
          huge.set(id, { address: address, length: length });
        });
      }
      hdf5V2Btree(bh, 17, function() {
        var type = getU8();
        if (type === 0) {
          var offset = getUXX(offsetBytes);
          var length = getUXX(7 - offsetBytes);
          seek(hdf5FractalHeapOffset(fh, offset, length));
          hdf5MsgAttribute(length, link);
        } else if (type === 0x10) {
          var id = getUXX(7);
          var entry = huge.get(id);
          if (!entry) throw new Error("Missing HDF5 huge attribute");
          huge.delete(id);
          seek(entry.address);
          hdf5MsgAttribute(entry.length, link);
        } else {
          throw new Error("Unsupported HDF5 attribute heap ID");
        }
      });
    }

    // Dense attributes occupy both internal records and leaves. The child
    // pointers follow the records, and include a subtree count above level 1.
    function hdf5V2Btree(bh, recordSize, readRecord) {
      // A node has a six-byte prefix and a four-byte checksum.
      var payload = bh.nodesz - 10;
      if (bh.ver !== 0 || bh.recsz !== recordSize || payload < recordSize ||
          bh.total_nrec > dv.byteLength / recordSize || bh.depth > Math.log2(bh.total_nrec)) {
        throw new Error("Invalid HDF5 attribute index");
      }
      // Child record counts use the maximum leaf capacity. Subtree totals
      // use the maximum number of records below each parent level.
      function width(n) { return Math.ceil(Math.log2(n + 1) / 8); }
      var capacity = [Math.floor(payload / recordSize)];
      var countBytes = width(capacity[0]);
      var totalBytes = [0];
      var maxTotal = capacity[0];
      for (var level = 1; level <= bh.depth; level++) {
        var extra = level === 1 ? 0 : width(maxTotal);
        var pointer = superblk.offsz + countBytes + extra;
        var records = Math.floor((payload - pointer) / (recordSize + pointer));
        if (records < 1 || extra > 8) throw new Error("Invalid HDF5 attribute index depth");
        capacity.push(records);
        totalBytes.push(extra);
        maxTotal = records + (records + 1) * maxTotal;
      }

      var visited = new Set();
      function visit(address, depth, count, total) {
        if (address > dv.byteLength - bh.nodesz || visited.has(address) ||
            count < 1 || count > capacity[depth] || count > total) {
          throw new Error("Invalid HDF5 attribute index node");
        }
        visited.add(address);
        seek(address);
        if (!checkSignature(depth ? "BTIN" : "BTLF") || getU8() !== 0 || getU8() !== bh.type) {
          throw new Error("Invalid HDF5 attribute index signature");
        }
        for (var i = 0; i < count; i++) {
          var next = tell() + recordSize;
          readRecord();
          seek(next);
        }
        var remaining = total - count;
        if (depth) {
          for (i = 0; i <= count; i++) {
            var child = getOffset();
            var n = getUXX(countBytes);
            var subtree = depth === 1 ? n : getUXX(totalBytes[depth]);
            if (subtree > remaining) throw new Error("Invalid HDF5 attribute subtree count");
            next = tell();
            visit(child, depth - 1, n, subtree);
            seek(next);
            remaining -= subtree;
          }
        }
        if (remaining !== 0) throw new Error("Incomplete HDF5 attribute index");
      }
      visit(bh.root_addr, bh.depth, bh.root_nrec, bh.total_nrec);
    }

    // HDF5 chunks are rectangular blocks with independent origins. A block
    // at the edge keeps its full row and plane strides, including padding.
    function copyChunk(link, chunk, address) {
      var dims = link.dims;
      var shape = link.chunk_dims;
      var origin = chunk.chunk_offsets;
      var width = link.array.BYTES_PER_ELEMENT;
      var extent = [];
      for (var i = 0; i < dims.length; i++) {
        if (!shape[i] || origin[i] >= dims[i] || origin[i] % shape[i]) {
          throw new Error("Invalid HDF5 chunk geometry");
        }
        extent[i] = Math.min(shape[i], dims[i] - origin[i]);
      }

      if (chunk.chunk_size > superblk.eof_addr - address) throw new Error("Invalid HDF5 chunk length");
      var bytes = new Uint8Array(abuf, address, chunk.chunk_size);
      // DEFLATE is the only supported filter. Bit zero means this block
      // was written without applying it.
      if (link.inflate && !(chunk.filter_mask & 1)) {
        bytes = BrainBrowser.loader.inflate(bytes, link.chunk_size);
      }
      if (bytes.byteLength !== link.chunk_size) {
        throw new Error("Invalid HDF5 chunk length");
      }

      var target = new Uint8Array(link.array.buffer);
      function copyRows(axis, src, dst) {
        src *= shape[axis];
        dst = dst * dims[axis] + origin[axis];
        if (axis === dims.length - 1) {
          target.set(bytes.subarray(src * width, (src + extent[axis]) * width), dst * width);
          return;
        }
        for (var j = 0; j < extent[axis]; j++) {
          copyRows(axis + 1, src + j, dst + j);
        }
      }
      copyRows(0, 0, 0);
    }

    // Both symbol and raw chunk indexes use v1 trees. Only leaf
    // pointers refer to symbols or stored bytes. Internal nodes point
    // to another level of the same type of tree.
    function hdf5V1Btree(link, heap) {
      var seen = new Set();
      var siblings = [];
      var previous;
      var nextOrigin;
      var rank = heap ? 0 : link.dims.length;
      function readChunk() {
        var chunk = { chunk_size: getU32(), filter_mask: getU32(), chunk_offsets: [] };
        var order = 0;
        for (var axis = 0; axis < rank; axis++) {
          var offset = getU64();
          if (nextOrigin && offset !== nextOrigin[axis]) throw new Error("Invalid HDF5 chunk boundary");
          chunk.chunk_offsets.push(offset);
          if (previous && !order) order = offset - previous[axis];
        }
        nextOrigin = null;
        // The final coordinate is the byte offset inside a scalar.
        if (getU64() !== 0 || (previous && !(order > 0))) {
          throw new Error("Invalid HDF5 chunk order");
        }
        previous = chunk.chunk_offsets;
        return chunk;
      }

      function visit(address, expected) {
        if (address >= dv.byteLength || seen.has(address)) throw new Error("Invalid HDF5 tree node");
        seen.add(address);
        seek(address);
        if (!checkSignature("TREE") || getU8() !== (heap ? 0 : 1)) {
          throw new Error("Invalid HDF5 tree type");
        }
        var level = getU8();
        if (defined(expected) && level !== expected) throw new Error("Invalid HDF5 tree level");
        var count = getU16();
        if (level && !count) throw new Error("Empty internal HDF5 tree node");
        // A truncated child list can silently turn stored chunks into fill
        // values. Check the independent sibling chain at each tree level.
        var prior = siblings[level];
        var left = getOffset();
        if (left !== (prior ? prior.address : Infinity) || (prior && prior.right !== address)) {
          throw new Error("Invalid HDF5 tree sibling");
        }
        siblings[level] = { address: address, right: getOffset() };
        for (var i = 0; i < count; i++) {
          var chunk;
          if (heap) {
            skip(superblk.lensz); // name offset
          } else if (level) {
            skip(8 * (rank + 2)); // chunk size, mask and coordinates
          } else {
            chunk = readChunk();
          }
          var child = getOffset();
          var next = tell();
          if (level) {
            visit(child, level - 1);
          } else if (heap) {
            // Group keys give the last name in each symbol table.
            var lastName = getLength();
            seek(child);
            hdf5GroupSymbolTable(heap, link, lastName);
          } else {
            copyChunk(link, chunk, child);
          }
          seek(next);
        }
        // A leaf ends with one more key than it has child pointers.
        // The key gives the next leaf's first origin or a zero byte count
        // at the right edge. Recompression can change a chunk's byte count
        // without updating the copy in the preceding leaf.
        if (!heap && !level) {
          if (siblings[level].right === Infinity) {
            if (getU32()) throw new Error("Invalid HDF5 chunk boundary");
          } else {
            skip(8); // size and filter mask
            nextOrigin = [];
            for (var axis = 0; axis < rank; axis++) nextOrigin.push(getU64());
          }
        }
      }
      visit(heap ? link.sym_btree : link.data_offset);
      siblings.forEach(function(last) {
        if (last.right !== Infinity) throw new Error("Missing HDF5 tree sibling");
      });
    }

    function hdf5GroupSymbolTable(lh, link, lastName) {
      if (!checkSignature("SNOD")) {
        throw new Error('Bad or missing SNOD signature');
      }
      skip(2); // version and reserved byte
      var n_sym = getU16();
      if (!n_sym || n_sym > 2 * superblk.gln_k) throw new Error("Invalid HDF5 symbol count");
      for (var i = 0; i < n_sym; i++) {
        var name_offset = getLength();
        var child = createLink();
        child.hdr_offset = getOffset();
        skip(24); // cache type, reserved bytes and scratch space
        var next = tell();

        // Names are zero-terminated strings in the group's local heap.
        if (name_offset >= lh.lh_dseg_len || lh.lh_dseg_len > dv.byteLength - lh.lh_dseg_off) {
          throw new Error("Invalid HDF5 symbol name");
        }
        if (i === n_sym - 1 && name_offset !== lastName) throw new Error("Invalid HDF5 symbol boundary");
        seek(lh.lh_dseg_off + name_offset);
        child.name = getString(lh.lh_dseg_len - name_offset);
        seek(next);
        link.children.push(child);
      }
    }

    /* Read a v1 local heap header. These define relatively small
     * regions used primarily for storing symbol names associated with
     * a symbol table message.
     */
    function hdf5LocalHeap() {
      var lh = {};
      if (!checkSignature("HEAP")) {
        throw new Error('Bad or missing HEAP signature');
      }
      skip(4); // version and reserved bytes
      lh.lh_dseg_len = getLength();
      skip(superblk.lensz); // free list
      lh.lh_dseg_off = getOffset();
      return lh;
    }

    // Dataspaces give the current extents. The optional maximum and
    // permutation arrays do not contribute to the size of the payload.
    function hdf5MsgDataspace(sz, link) {
      var start = tell();
      var version = getU8();
      var rank = getU8();
      var flags = getU8();
      if (version !== 1 && version !== 2) throw new Error("Unsupported HDF5 dataspace version");
      var prefix = version === 1 ? 8 : 4;
      var arrays = 1 + (flags & 1) + ((flags >> 1) & 1);
      if (prefix + rank * superblk.lensz * arrays > sz) throw new Error("Incomplete HDF5 dataspace");
      if (version === 2) {
        var kind = getU8();
        // A null dataspace has no elements. A scalar has one, even though
        // both have rank zero. Only simple dataspaces carry dimensions.
        if (kind === 2 && !rank) {
          seek(start + sz);
          return 0;
        }
        if (kind !== (rank ? 1 : 0)) throw new Error("Invalid HDF5 dataspace class");
      }
      seek(start + prefix);
      var count = 1;
      var dims = [];
      for (var i = 0; i < rank; i++) {
        dims[i] = getLength();
        count *= dims[i];
      }
      if (link) link.dims = dims;
      seek(start + sz);
      return count;
    }

    /*
     * link info messages may contain a fractal heap address where we
     * can find additional link messages for this object. This
     * happens, for example, when there are lots of links in a
     * particular group.
     */
    function hdf5MsgLinkInfo(link) {
      if (getU8() !== 0) throw new Error("Unsupported HDF5 link info version");
      var flags = getU8();
      if ((flags & 1) !== 0) {
        getU64();          // max. creation index (IGNORE).
      }
      var fh_address = getOffset(); // fractal heap address
      skip(superblk.offsz); // name index
      if ((flags & 2) !== 0) {
        getOffset();       // creation order index (IGNORE).
      }
      var spp = tell();
      if (fh_address < superblk.eof_addr) {
        seek(fh_address);
        /* If there is a valid fractal heap address in the link info message, that
         * means the fractal heap is a collection of link messages. We can ignore
         * the btree address because we can get the names from the link messages.
         */
        var fh = hdf5FractalHeapHeader();
        var n_msg = 0;
        fh.blocks.forEach(function(block) {
          var end = block.end;
          seek(block.start);
          while (n_msg < fh.heap_nobj && tell() < end) {
            // Links never straddle blocks. Unused space after the last
            // link can exceed four bytes, depending on the next name.
            if (dv.getUint8(tell()) === 0) {
              while (tell() < end) {
                if (getU8() !== 0) throw new Error("Invalid HDF5 link padding");
              }
              break;
            }
            hdf5MsgLink(link);
            if (tell() > end) throw new Error("HDF5 link crosses block boundary");
            n_msg += 1;
          }
        });
        if (n_msg !== fh.heap_nobj) throw new Error("Missing HDF5 links");
      }
      seek(spp);
    }

    // MINC uses full-width integers, IEEE floats and fixed strings.
    function hdf5MsgDatatype(size) {
      var end = tell() + size;
      var tag = getU8();
      var version = tag >> 4;
      if (!version || version > 4) throw new Error("Unsupported HDF5 datatype version");
      var kind = tag & 15;
      var flags = getU8();
      var sign = getU8();
      skip(1); // reserved
      var width = getU32();
      var Type = null;
      if (kind === 0) {
        var offset = getU16();
        var precision = getU16();
        if (offset || precision !== width * 8) throw new Error("Unsupported HDF5 integer precision");
        Type = (flags & 8 ? signed_types : unsigned_types)[width];
        if (!Type) throw new Error("Unsupported HDF5 integer width");
      } else if (kind === 1) {
        // IEEE binary32 and binary64 store the fraction in the low bits.
        var bit_offset = getU16();
        var bits = getU16();
        var exponent_start = getU8();
        var exponent_size = getU8();
        var fraction_start = getU8();
        var fraction_size = getU8();
        var bias = getU32();
        if (flags & 0x40) throw new Error("Unsupported floating-point byte order");
        if ((flags & 0x30) === 0x20 && sign === bits - 1 && bits === width * 8 &&
            bit_offset === 0 && fraction_start === 0 && exponent_start === fraction_size) {
          if (bits === 32 && fraction_size === 23 && exponent_size === 8 && bias === 127) Type = Float32Array;
          if (bits === 64 && fraction_size === 52 && exponent_size === 11 && bias === 1023) Type = Float64Array;
        }
        if (!Type) throw new Error("Unsupported floating-point type");
      } else if (kind !== 3) { // fixed strings have no typed array
        throw new Error("Unsupported HDF5 datatype class " + kind);
      }
      if (tell() > end) throw new Error("Incomplete HDF5 datatype");
      seek(end);
      return { Type: Type, width: width, swap: width > 1 && Boolean(flags & 1) !== native_big_endian };
    }

    // Compact datasets live in this message. Contiguous data and
    // chunk indexes have their own file addresses. All three layout
    // versions include the element width as the last chunk dimension.
    function hdf5MsgLayout(size, link) {
      var end = tell() + size;
      var version = getU8();
      if (version < 1 || version > 3) throw new Error("Unsupported HDF5 layout version " + version);
      var legacy = version < 3;
      var rank = legacy ? getU8() : 0;
      var layout = getU8();
      if (layout > 2) throw new Error("Unsupported HDF5 storage layout " + layout);
      if (legacy) skip(5);
      if (!legacy && layout === 2) rank = getU8();
      if (layout !== 0) link.data_offset = getOffset();

      if (layout !== 2) skip(4 * rank);
      if (layout === 0) {
        link.data_length = legacy ? getU32() : getU16();
        link.data_offset = tell();
        if (link.data_length > end - tell()) throw new Error("Incomplete HDF5 compact data");
      } else if (layout === 1) {
        // Legacy extents may be truncated to 32 bits. Use the dataspace
        // and datatype once the complete object header has been read.
        link.data_length = legacy ? undefined : getLength();
      } else {
        var bytes = 1;
        for (var i = 0; i < rank; i++) {
          var extent = getU32();
          if (i < rank - 1) link.chunk_dims.push(extent);
          bytes *= extent;
        }
        if (!rank || !bytes || !Number.isSafeInteger(bytes)) throw new Error("Invalid HDF5 chunk shape");
        link.chunk_size = bytes;
      }
      if (tell() > end) throw new Error("Incomplete HDF5 layout");
    }

    // Only a single DEFLATE stage can be decoded. The object header
    // reader skips the filter name and compressor-specific parameters.
    function hdf5MsgPipeline(link) {
      var version = getU8();
      var count = getU8();
      if (version !== 1 && version !== 2) throw new Error("Unsupported HDF5 filter version");
      if (version === 1) skip(6);
      if (!count) return;
      var filter = getU16();
      if (filter !== 1 || count !== 1) throw new Error("Unsupported HDF5 filter pipeline");
      if (typeof pako !== "object") throw new Error("Need pako to inflate data.");
      link.inflate = true;
    }

    /* Process an "attribute" message. This actually defines an attribute that is
     * to be associated with a group or dataset (what I generally call a "link"
     * in this code. Attributes include a name, a datatype, and a dataspace, followed
     * by the actual data.
     */
    function hdf5MsgAttribute(sz, link) {
      var ver = getU8();
      var flags = getU8();
      var nm_len = getU16();
      var dt_len = getU16();
      var ds_len = getU16();

      if ((flags & 3) !== 0) {
        throw new Error('Shared dataspaces and datatypes are not supported.');
      }

      if (ver === 3) {
        skip(1); // character set
      }
      if (ver < 3) {
        nm_len = Math.floor((nm_len + 7) / 8) * 8;
        dt_len = Math.floor((dt_len + 7) / 8) * 8;
        ds_len = Math.floor((ds_len + 7) / 8) * 8;
      }

      var att_name = getString(nm_len);
      if (defined(link.attributes[att_name])) throw new Error("Duplicate HDF5 attribute");
      var val_type = hdf5MsgDatatype(dt_len);
      var n_items = hdf5MsgDataspace(ds_len);
      // The message length can include alignment padding after the
      // attribute. Only the declared elements belong to its value.
      var val_len = val_type.width * n_items;
      if (!Number.isSafeInteger(val_len) || val_len > sz - ((ver < 3 ? 8 : 9) + nm_len + dt_len + ds_len)) {
        throw new RangeError("Incomplete HDF5 attribute");
      }
      link.attributes[att_name] = val_type.Type ? getArray(val_type, val_len) : getString(val_len);
    }

    // Read a hard link to a local object. External and symbolic links
    // have a different payload and require a separate resolution policy.
    function hdf5MsgLink(link) {
      var ver = getU8();
      if (ver !== 1) {
        throw new Error("Bad link message version " + ver);
      }
      var flags = getU8();
      if ((flags & 8) && getU8() !== 0) throw new Error("Unsupported HDF5 link type");
      if ((flags & 4) !== 0) {
        getU64();               // creation order (IGNORE)
      }
      if ((flags & 16) !== 0) {
        getU8();                // link name character set (IGNORE)
      }
      var cb = 1 << (flags & 3);
      var lnsz = getUXX(cb);

      var child = createLink();
      child.name = getString(lnsz);
      child.hdr_offset = getOffset();
      link.children.push(child);
    }

    // Read the direct block table once per heap. Each slot determines
    // its row even when earlier slots have no storage. The first two
    // rows share a size and succeeding rows double it.
    function hdf5HeapBlocks(fh) {
      var blocks = [];
      function checkPosition(expected) {
        if (getOffset() !== fh.address) throw new Error("Invalid HDF5 heap owner");
        if (getUXX(fh.offset_bytes) !== expected) throw new Error("Invalid HDF5 block offset");
      }
      function direct(address, slot) {
        var row = Math.floor(slot / fh.table_width);
        var size = fh.start_blksz * Math.pow(2, Math.max(0, row - 1));
        if (size > fh.max_blksz) throw new Error("Unsupported nested HDF5 heap");
        if (size > superblk.eof_addr - address) throw new Error("Invalid HDF5 heap block");
        seek(address);
        if (!checkSignature("FHDB") || getU8() !== 0) throw new Error("Invalid HDF5 direct block");
        // From row one onward, the preceding rows together occupy the
        // size of this row, including any unallocated slots.
        var offset = size * ((row ? fh.table_width : 0) + slot % fh.table_width);
        checkPosition(offset);
        if (fh.flags & 2) skip(4); // checksum
        if (tell() > address + size) throw new Error("Invalid HDF5 heap block");
        blocks.push({ address: address, offset: offset, start: tell(), end: address + size });
      }

      if (!fh.rows) {
        direct(fh.root_addr, 0);
        return blocks;
      }
      seek(fh.root_addr);
      if (!checkSignature("FHIB") || getU8() !== 0) throw new Error("Invalid HDF5 indirect block");
      checkPosition(0);
      var slots = fh.rows * fh.table_width;
      if (slots * superblk.offsz > superblk.eof_addr - tell()) throw new Error("Incomplete HDF5 heap table");
      for (var i = 0; i < slots; i++) {
        var address = getOffset();
        if (address === Infinity) continue;
        var next = tell();
        direct(address, i);
        seek(next);
      }
      return blocks;
    }

    function hdf5FractalHeapOffset(fh, offset, length) {
      for (var i = 0; i < fh.blocks.length; i++) {
        var block = fh.blocks[i];
        var location = block.address + (offset - block.offset);
        if (location < block.address || location >= block.end) continue;
        if (!length || location < block.start || length > block.end - location) {
          throw new Error("Invalid HDF5 attribute location");
        }
        return location;
      }
      throw new Error("Missing HDF5 attribute block");
    }

    // Attribute info points to the dense heap and its name index.
    function hdf5MsgAttrInfo(link) {
      var ver = getU8();
      if (ver !== 0) {
        throw new Error('Bad attribute information message version: ' + ver);
      }

      var flags = getU8();

      if ((flags & 1) !== 0) {
        getU16();          // maximum creation index (IGNORE)
      }
      var fh_addr = getOffset();
      var bt_addr = getOffset();
      if ((flags & 2) !== 0) {
        getOffset();       // attribute creation order (IGNORE)
      }

      var spp = tell();
      if (fh_addr === Infinity && bt_addr === Infinity) return;
      seek(fh_addr);
      var fh = hdf5FractalHeapHeader();
      seek(bt_addr);
      hdf5IndexedAttributes(fh, hdf5V2BtreeHeader(), link);
      seek(spp);
    }

    // Store one scalar's original bytes. The datatype may appear later in
    // the object header, and uncompressed blocks still use file byte order.
    function hdf5MsgFill(msg, link) {
      var end = tell() + msg.hm_size;
      if (msg.hm_type === 5) {
        var version = getU8();
        if (version === 1 || version === 2) {
          skip(2); // allocation and write times
          if (!getU8()) return;
        } else if (version === 3) {
          if (!(getU8() & 0x20)) return;
        } else {
          throw new Error("Unsupported HDF5 fill version");
        }
      }
      var size = getU32();
      if (size > Math.min(end, dv.byteLength) - tell()) throw new RangeError("Incomplete HDF5 fill value");
      if (size) link.fill = new Uint8Array(abuf, tell(), size);
    }

    function hdf5ProcessMessage(msg, link, blocks, seen) {
      switch (msg.hm_type) {
      case 1:
        hdf5MsgDataspace(msg.hm_size, link);
        break;
      case 2:
        hdf5MsgLinkInfo(link);
        break;
      case 3:
        link.type = hdf5MsgDatatype(msg.hm_size);
        break;
      case 4:
      case 5:
        hdf5MsgFill(msg, link);
        break;
      case 6:
        hdf5MsgLink(link);
        break;
      case 8:
        hdf5MsgLayout(msg.hm_size, link);
        break;
      case 11:
        hdf5MsgPipeline(link);
        break;
      case 12:
        hdf5MsgAttribute(msg.hm_size, link);
        break;
      case 16: // Continuations follow the current block in discovery order.
        var address = getOffset();
        var length = getLength();
        if (seen.has(address) || length < 8 || length > superblk.eof_addr - address) {
          throw new Error("Invalid HDF5 continuation");
        }
        seen.add(address);
        blocks.push({ address: address, length: length });
        break;
      case 17: // SymbolTable
        link.sym_btree = getOffset();
        link.sym_lheap = getOffset();
        break;
      case 21:
        hdf5MsgAttrInfo(link);
        break;
      case 0:
      case 7:
      case 10: // group hints for writers
      case 18:
      case 19:
      case 20:
      case 22:
      case 24:
        skip(msg.hm_size);
        break;
      default:
        throw new Error('Unknown message type: ' + msg.hm_type);
      }
    }

    // Every message belongs to one header block. V1 uses eight-byte
    // alignment relative to that block. V2 adds a checksum after the
    // messages and can track attribute creation order in each prefix.
    function hdf5ObjectHeader(link) {
      var legacy = dv.getUint8(tell()) === 1;
      var count = Infinity;
      var prefix;
      var size;
      if (legacy) {
        skip(2); // version and reserved byte
        count = getU16();
        skip(4); // reference count
        size = getU32();
        skip(4); // align with the first message
        prefix = 8;
      } else {
        if (!checkSignature("OHDR") || getU8() !== 2) throw new Error("Invalid HDF5 object header");
        var flags = getU8();
        if (flags & 0x20) skip(16); // timestamps
        if (flags & 0x10) skip(4); // compact attribute thresholds
        size = getUXX(1 << (flags & 3));
        prefix = flags & 0x04 ? 6 : 4;
      }

      var blocks = [];
      var seen = new Set([link.hdr_offset]);
      for (var i = 0; ; i++) {
        var end = tell() + size;
        if (end > superblk.eof_addr - (legacy ? 0 : 4)) throw new Error("Incomplete HDF5 object header");
        while (count && end - tell() >= prefix) {
          var msg = { hm_type: legacy ? getU16() : getU8(), hm_size: getU16() };
          skip(legacy ? 4 : prefix - 3); // flags, reserved bytes or creation index
          var next = tell() + msg.hm_size;
          if (next > end || (legacy && msg.hm_size % 8)) throw new Error("Invalid HDF5 message size");
          hdf5ProcessMessage(msg, link, blocks, seen);
          seek(next);
          count--;
        }
        if (i === blocks.length) break;
        seek(blocks[i].address);
        size = blocks[i].length;
        if (!legacy) {
          if (!checkSignature("OCHK")) throw new Error("Bad v2 object continuation");
          size -= 8; // signature and checksum
        }
      }
      if (legacy && count) throw new Error("Incomplete HDF5 object header");
      if (link.sym_btree && link.sym_lheap) {
        seek(link.sym_lheap);
        hdf5V1Btree(link, hdf5LocalHeap());
      }
    }

    function loadData(link) {
      if (!link.type || !link.type.Type) throw new Error("Expected a numeric MINC dataset");
      if (!link.dims) throw new Error("Missing or null MINC dataset dataspace");
      var stored = link.data_offset !== Infinity;
      if (stored && (!link.data_offset || link.data_offset >= superblk.eof_addr)) {
        throw new RangeError("Invalid HDF5 dataset address");
      }
      var width = link.type.width;
      var count = link.dims.reduce(function(n, size) { return n * size; }, 1);
      var length = count * width;
      if (stored && !link.chunk_size) {
        var stored_length = defined(link.data_length) ? link.data_length : length;
        link.array = getArray(link.type, stored_length, link.data_offset);
        return;
      }

      // Check the full shape and the per-chunk expansion bound before
      // allocating the dataset, even if all its chunks are missing.
      var shape = link.chunk_dims;
      if (link.chunk_size && (!shape.length || shape.length !== link.dims.length ||
          shape.reduce(function(n, size) { return n * size; }, width) !== link.chunk_size)) {
        throw new RangeError("Invalid HDF5 chunk shape");
      }
      if (!Number.isSafeInteger(length) || length > remaining || link.chunk_size > remaining) {
        throw new RangeError("Chunked HDF5 data exceeds byte limit");
      }
      if (link.fill && link.fill.length !== width) throw new RangeError("Invalid HDF5 fill width");
      remaining -= length;
      link.array = new link.type.Type(count);
      var bytes = new Uint8Array(link.array.buffer);
      if (link.fill && count) {
        bytes.set(link.fill);
        for (var n = width; n < length; n *= 2) bytes.copyWithin(n, 0, n);
      }
      if (stored) hdf5V1Btree(link);
      if (link.type.swap) VolumeViewer.utils.swapn(bytes, width);
    }

    // An object may have several hard links. Reject a link to a group
    // already on this path without rejecting another name for a sibling.
    var ancestors = new Set();
    function readObject(link) {
      if (ancestors.has(link.hdr_offset)) throw new Error("Circular HDF5 object reference");
      ancestors.add(link.hdr_offset);
      seek(link.hdr_offset);
      hdf5ObjectHeader(link);
      var names = new Set();
      link.children.forEach(function(child) {
        if (names.has(child.name)) throw new Error("Duplicate HDF5 link name");
        names.add(child.name);
        readObject(child);
      });
      ancestors.delete(link.hdr_offset);
    }

    var root = createLink();
    superblk = hdf5Superblock();
    // Buffer capacity can include bytes outside the declared file. Keep
    // metadata reads and index bounds inside the same extent as the samples.
    dv = new DataView(abuf, 0, superblk.eof_addr);
    root.hdr_offset = superblk.root_addr;
    readObject(root);
    var minc = childNamed(root, "minc-2.0");
    var images = childNamed(childNamed(minc, "image"), "0");
    var dimensions = childNamed(minc, "dimensions");
    // Other resolutions can appear first and repeat all three names.
    // Do not decompress their samples or borrow their calibration.
    ["image", "image-min", "image-max"].forEach(function(name) {
      var dataset = childNamed(images, name);
      if (dataset) loadData(dataset);
    });
    return { images: images, dimensions: dimensions };
  }

  function childNamed(group, name) {
    if (!group) return;
    for (var i = 0; i < group.children.length; i++) {
      if (group.children[i].name === name) return group.children[i];
    }
  }

  // NetCDF and HDF5 type codes differ. Derive the default range from
  // the decoded array so both endpoints remain exact, even for uint32.
  function integerRange(image) {
    var voxels = image.array;
    var signed = voxels instanceof Int8Array || voxels instanceof Int16Array ||
                 voxels instanceof Int32Array;
    var limit = Math.pow(2, 8 * voxels.BYTES_PER_ELEMENT - (signed ? 1 : 0));
    var lower = signed ? -limit : 0;
    var upper = limit - 1;
    var attrs = image.attributes;
    var range = attrs.valid_range;
    if (!defined(range)) {
      range = [defined(attrs.valid_min) ? attrs.valid_min[0] : lower,
               defined(attrs.valid_max) ? attrs.valid_max[0] : upper];
    }
    if (range.length === 2 && range[0] > range[1]) {
      range = [range[1], range[0]];
    }
    if (range.length !== 2 || !Number.isFinite(range[0]) || !Number.isFinite(range[1]) ||
        range[0] < lower || range[1] > upper || range[0] >= range[1]) {
      throw new Error("MINC valid range must be increasing and within the storage type");
    }
    return range;
  }

  // Calibration tables index a prefix of the image dimensions. Each
  // entry covers one consecutive block of the remaining dimensions.
  function scaleVoxels(images, image, order) {
    var voxels = image.array;
    if (typeIsFloat(voxels)) {
      // Floating samples already represent real values. Copy only this
      // dataset, preserving doubles and leaving the input buffer intact.
      if (image.dims.reduce(function(n, size) { return n * size; }, 1) !== voxels.length) {
        throw new Error("Invalid MINC floating data length");
      }
      return voxels.slice();
    }
    var range = integerRange(image);
    var low = childNamed(images, "image-min");
    var high = childNamed(images, "image-max");
    if (!low && !high) {
      low = { array: [0], dims: [], attributes: {} };
      high = { array: [1], dims: [], attributes: {} };
    }
    if (!low || !high || !low.array || !high.array ||
        low.dims.length !== high.dims.length || low.dims.length >= image.dims.length) {
      throw new Error("Incomplete MINC calibration tables");
    }
    var i;
    var blocks = 1;
    var prefix = order.slice(0, low.dims.length).join(",");
    for (i = 0; i < low.dims.length; i++) {
      if (low.dims[i] !== image.dims[i] || high.dims[i] !== image.dims[i]) {
        throw new Error("Invalid MINC calibration dimensions");
      }
      blocks *= image.dims[i];
    }
    if ((low.attributes.dimorder && low.attributes.dimorder !== prefix) ||
        (high.attributes.dimorder && high.attributes.dimorder !== prefix) ||
        low.array.length !== blocks || high.array.length !== blocks) {
      throw new Error("Invalid MINC calibration layout");
    }
    for (i = 0; i < blocks; i++) {
      if (!Number.isFinite(low.array[i]) || !Number.isFinite(high.array[i])) {
        throw new Error("Nonfinite MINC calibration value");
      }
    }

    var blockSize = 1;
    for (i = low.dims.length; i < image.dims.length; i++) {
      blockSize *= image.dims[i];
    }
    if (blockSize * blocks !== voxels.length) {
      throw new Error("MINC calibration does not cover the image");
    }
    return VolumeViewer.utils.scaledData(voxels.length, function(index) {
      var block = Math.floor(index / blockSize);
      var raw = voxels[index];
      if (raw <= range[0]) return low.array[block];
      if (raw >= range[1]) return high.array[block];
      var fraction = (raw - range[0]) / (range[1] - range[0]);
      var min = low.array[block];
      var max = high.array[block];
      // A pair of finite endpoints can span more than Number.MAX_VALUE.
      var span = max - min;
      return Number.isFinite(span) ? min + fraction * span :
        (1 - fraction) * min + fraction * max;
    });
  }

  /**
   * @doc function
   * @name hdf5.isRgbVolume
   * @param {object} header The header object representing the structure 
   * of the MINC file.
   * @param {object} image The typed array object used to represent the
   * image data.
   * @returns {boolean} True if this is an RGB volume.
   * @description
   * A MINC volume is an RGB volume if all three are true:
   * 1. The voxel type is unsigned byte.
   * 2. It has a vector_dimension in the last (fastest-varying) position.
   * 3. The vector dimension has length 3.
   */
  function isRgbVolume(header, image) {
    var order = header.order;
    if (!header.vector_dimension) return false;
    // Treating an unsupported vector as a scalar image would drop a
    // spatial axis or interpret channels as neighbouring voxels.
    var spatial = order.slice(order[0] === "time" ? 1 : 0, -1);
    if (!(image.array instanceof Uint8Array) || header.vector_dimension.space_length !== 3 ||
        order[order.length - 1] !== "vector_dimension" || spatial.sort().join() !== "xspace,yspace,zspace") {
      throw new Error("Expected a trailing MINC RGB vector of three unsigned bytes");
    }
    var count = image.dims.reduce(function(n, size) { return n * size; }, 1);
    if (count !== image.array.length) throw new Error("Invalid MINC RGB data length");
    return true;
  }

  /**
   * @doc function
   * @name hdf5.rgbVoxels
   * @param {object} image The 'link' object created using createLink(),
   * that corresponds to the image within the HDF5 or NetCDF file.
   * @returns {object} A new ArrayBuffer that contains the original RGB 
   * data augmented with alpha values.
   * @description
   * This function copies the RGB voxels to the destination buffer.
   * Essentially we just convert from 24 to 32 bits per voxel. This
   * is another MINC-specific function.
   */
  function rgbVoxels(image) {
    var im = image.array;
    var n = im.length;
    var new_abuf = new ArrayBuffer(n / 3 * 4);
    var new_byte = new Uint8Array(new_abuf);
    var i, j = 0;
    for (i = 0; i < n; i += 3) {
      new_byte[j+0] = im[i+0];
      new_byte[j+1] = im[i+1];
      new_byte[j+2] = im[i+2];
      new_byte[j+3] = 255;
      j += 4;
    }
    return new_abuf;
  }

  var VolumeViewer = BrainBrowser.VolumeViewer;

  /**
   * @doc function
   * @name VolumeViewer.utils.hdf5Loader
   * @param {object} data An ArrayBuffer object that contains the binary
   * data to be interpreted as an HDF5 file.
   *
   * @param {number} maxDecodedBytes Optional limit for chunked HDF5 datasets.
   * @description Decode MINC 1 (NetCDF) or MINC 2 (HDF5). Preserve the
   * original parsing error if a recognized container is corrupt.
   */
  VolumeViewer.utils.hdf5Loader = function (data, maxDecodedBytes) {
    var bytes = new Uint8Array(data);
    var groups;
    if (bytes[0] === 67 && bytes[1] === 68 && bytes[2] === 70) { // NetCDF
      var root = VolumeViewer.utils.netcdfReader(data);
      groups = { images: root, dimensions: root };
    } else {
      groups = hdf5Reader(data, maxDecodedBytes);
    }
    var image = childNamed(groups.images, "image");
    if (!defined(image) || !defined(image.array)) {
      throw new Error("Can't find image dataset.");
    }
    /* Create the header expected by the existing brainbrowser code.
     */
    var header = {};
    var tmp = image.attributes.dimorder;
    if (typeof tmp !== 'string') {
      throw new Error("Can't find dimension order.");
    }
    header.order = tmp.split(',');
    if (header.order.length !== image.dims.length) throw new Error("Invalid MINC dimension order");

    header.order.forEach(function(dimname, index) {
      var dim = childNamed(groups.dimensions, dimname);
      if (!defined(dim)) {
        throw new Error("Missing MINC dimension variable.");
      }
      // One affine cannot represent an axis with per-sample coordinates.
      var spacing = dim.attributes.spacing;
      if (/^[xyz]space$/.test(dimname) && typeof spacing === "string" && spacing.trim() === "irregular") {
        throw new Error("Unsupported irregular MINC spacing for " + dimname);
      }

      header[dimname] = {};

      tmp = dim.attributes.step;
      if (!defined(tmp)) {
        tmp = Float32Array.of(1);
      }
      header[dimname].step = tmp[0];

      tmp = dim.attributes.start;
      if (!defined(tmp)) {
        tmp = Float32Array.of(0);
      }
      header[dimname].start = tmp[0];

      tmp = dim.attributes.length;
      if (!defined(tmp)) {
        throw new Error("Missing MINC dimension length.");
      }
      if (tmp.length !== 1 || tmp[0] !== image.dims[index] || tmp[0] < 1) {
        throw new Error("Invalid MINC dimension length for " + dimname);
      }
      header[dimname].space_length = tmp[0];

      tmp = dim.attributes.direction_cosines;
      if (defined(tmp)) {
        // why is the bizarre call to slice needed?? it seems to work, though!
        header[dimname].direction_cosines = Array.prototype.slice.call(tmp);
      }
      else {
        if (dimname === "xspace") {
          header[dimname].direction_cosines = [1, 0, 0];
        } else if (dimname === "yspace") {
          header[dimname].direction_cosines = [0, 1, 0];
        } else if (dimname === "zspace") {
          header[dimname].direction_cosines = [0, 0, 1];
        }
      }
    });

    var new_abuf;

    if (isRgbVolume(header, image)) {
      header.order.pop();
      header.datatype = 'rgb8';
      new_abuf = rgbVoxels(image);
    }
    else {
      var scaled = scaleVoxels(groups.images, image, header.order);
      header.datatype = scaled instanceof Float64Array ? 'float64' : 'float32';
      new_abuf = scaled.buffer;
    }

    return { header_text: JSON.stringify(header),
             raw_data: new_abuf};
  };
}());
