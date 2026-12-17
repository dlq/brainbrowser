/*
* BrainBrowser: Web-based Neurological Visualization Tools
* (https://brainbrowser.cbrain.mcgill.ca)
*
* Copyright (C) 2011-2014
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
* Author: Nicolas Kassis
* Author: Tarek Sherif <tsherif@gmail.com> (http://tareksherif.ca/)
* Author: Robert D. Vincent <robert.d.vincent@mcgill.ca>
*
* Loads NIfTI-1 files for volume viewer. For details on the NIfTI-1 format,
* see: http://nifti.nimh.nih.gov/nifti-1/documentation/nifti1fields
*/

(function() {
  "use strict";

  var VolumeViewer = BrainBrowser.VolumeViewer;
  var native_little_endian = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1;

  VolumeViewer.volume_loaders.nifti1 = function(description, callback) {
    var error_message;
    if (description.nii_url) {
      BrainBrowser.loader.loadFromURL(description.nii_url, function(nii_data) {
        parseNifti1Header(nii_data, function(header) {
          createNifti1Volume(header, nii_data, callback);
        });
      }, { result_type: "arraybuffer", signal: description.signal, maxDecodedBytes: description.maxDecodedBytes });

    } else if (description.nii_file) {
      BrainBrowser.loader.loadFromFile(description.nii_file, function(nii_data) {
        parseNifti1Header(nii_data, function(header) {
          createNifti1Volume(header, nii_data, callback);
        });
      }, { result_type: "arraybuffer", signal: description.signal, maxDecodedBytes: description.maxDecodedBytes });
    } else if (description.nii_source) {
      parseNifti1Header(description.nii_source, function(header) {
        createNifti1Volume(header, description.nii_source, callback);
      });
    } else {
      error_message = "invalid volume description.\n" +
        "Description must contain the property 'nii_url' or 'nii_file' or 'nii_source'.";

      BrainBrowser.events.triggerEvent("error", { message: error_message });
      throw new Error(error_message);
    }

  };

  VolumeViewer.utils.transformToMinc = function(transform, header) {
    var x_dir_cosines = [];
    var y_dir_cosines = [];
    var z_dir_cosines = [];

    // Each column is one voxel step in world space. Row lengths mix
    // different spacings when the axes are oblique.
    function columnMagnitude(axis) {
      var x = transform[0][axis];
      var y = transform[1][axis];
      var z = transform[2][axis];
      var dotprod = x * x + y * y + z * z;
      if (dotprod <= 0) {
        dotprod = 1.0;
      }
      return Math.sqrt(dotprod);
    }

    // Calculate the determinant of a 3x3 matrix, from:
    // http://www.mathworks.com/help/aeroblks/determinantof3x3matrix.html
    //
    // det(A) = A_{11} (A_{22}A_{33} - A_{23}A_{32}) -
    //          A_{12} (A_{21}A_{33} - A_{23}A_{31}) +
    //          A_{13} (A_{21}A_{32} - A_{22}A_{31})
    //
    // Of course, I had to change the indices from 1-based to 0-based.
    //
    function determinant(c0, c1, c2) {
      return (c0[0] * (c1[1] * c2[2] - c1[2] * c2[1]) -
              c0[1] * (c1[0] * c2[2] - c1[2] * c2[0]) +
              c0[2] * (c1[0] * c2[1] - c1[1] * c2[0]));
    }


    // Now that we have the transform, need to convert it to MINC-like
    // steps and direction_cosines.

    var xmag = columnMagnitude(0);
    var ymag = columnMagnitude(1);
    var zmag = columnMagnitude(2);

    var xstep = (transform[0][0] < 0) ? -xmag : xmag;
    var ystep = (transform[1][1] < 0) ? -ymag : ymag;
    var zstep = (transform[2][2] < 0) ? -zmag : zmag;

    for (var i = 0; i < 3; i++) {
      x_dir_cosines[i] = transform[i][0] / xstep;
      y_dir_cosines[i] = transform[i][1] / ystep;
      z_dir_cosines[i] = transform[i][2] / zstep;
    }

    header.xspace.step = xstep;
    header.yspace.step = ystep;
    header.zspace.step = zstep;

    // Calculate the corrected start values.
    var starts = [transform[0][3],
                  transform[1][3],
                  transform[2][3]
                 ];

    // (bert): I believe that the determinant of the direction
    // cosines should always work out to 1, so the calculation of
    // this value should not be needed. But I have no idea if NIfTI
    // enforces this when sform transforms are written.
    var denom = determinant(x_dir_cosines, y_dir_cosines, z_dir_cosines);
    var xstart = determinant(starts, y_dir_cosines, z_dir_cosines);
    var ystart = determinant(x_dir_cosines, starts, z_dir_cosines);
    var zstart = determinant(x_dir_cosines, y_dir_cosines, starts);

    header.xspace.start = xstart / denom;
    header.yspace.start = ystart / denom;
    header.zspace.start = zstart / denom;

    header.xspace.direction_cosines = x_dir_cosines;
    header.yspace.direction_cosines = y_dir_cosines;
    header.zspace.direction_cosines = z_dir_cosines;
  };

  function parseNifti1Header(raw_data, callback) {
    var header = {
      order: [],
      xspace: {},
      yspace: {},
      zspace: {}
    };
    var error_message;
    var dview = new DataView(raw_data, 0, 348);
    var bytes = new Uint8Array(raw_data, 0, 348);
    var littleEndian = true;

    var sizeof_hdr = dview.getUint32(0, true);
    if (sizeof_hdr === 0x0000015c) {
      littleEndian = true;
    } else if (sizeof_hdr === 0x5c010000) {
      littleEndian = false;
    } else {
      error_message = "This does not look like a NIfTI-1 file.";
    }

    var ndims = dview.getUint16(40, littleEndian);
    if (ndims < 3 || ndims > 4) {
      error_message = "Cannot handle " + ndims + "-dimensional images yet.";
    }

    var magic = String.fromCharCode.apply(null, bytes.subarray(344, 348));
    if (magic !== "n+1\0") {
      error_message = "Invalid NIfTI-1 magic number.";
    }

    if (error_message !== undefined) {
      BrainBrowser.events.triggerEvent("error", { message: error_message });
      throw new Error(error_message);
    }

    var tlength = dview.getInt16(48, littleEndian);
    if (ndims === 4 && tlength < 1) {
      throw new RangeError("Invalid NIfTI frame count");
    }
    // dim[4] is unused for rank three. Keep an existing singleton time axis.
    if (ndims === 3 && tlength !== 1) {
      tlength = 0;
    }

    var datatype = dview.getUint16(70, littleEndian);
    var bitpix = dview.getUint16(72, littleEndian);

    var xstep = dview.getFloat32(80, littleEndian);
    var ystep = dview.getFloat32(84, littleEndian);
    var zstep = dview.getFloat32(88, littleEndian);
    var tstep = dview.getFloat32(92, littleEndian);

    var vox_offset = dview.getFloat32(108, littleEndian);
    if (vox_offset < 352) {
      vox_offset = 352;
    }

    var scl_slope = dview.getFloat32(112, littleEndian);
    var scl_inter = dview.getFloat32(116, littleEndian);
    if (scl_slope !== 0 && (!isFinite(scl_slope) || !isFinite(scl_inter))) {
      throw new RangeError("Invalid NIfTI intensity scaling");
    }

    // Keep both decoded transforms in file order. The legacy MINC header
    // below describes one display mapping and cannot reconstruct either form.
    var nifti = {
      dimensions: [dview.getInt16(42, littleEndian), dview.getInt16(44, littleEndian),
                   dview.getInt16(46, littleEndian)],
      xyztUnits: dview.getUint8(123),
      frameStep: ndims === 4 ? tstep : undefined,
      timeOffset: ndims === 4 ? dview.getFloat32(136, littleEndian) : undefined,
      sform: {code: dview.getInt16(254, littleEndian)},
      qform: {code: dview.getInt16(252, littleEndian), qfac: dview.getFloat32(76, littleEndian)}
    };
    header.nifti = nifti;
    if (nifti.dimensions.some(function(size) { return size < 1; })) {
      throw new RangeError("Invalid NIfTI spatial dimensions");
    }

    if (tlength >= 1) {
      header.time = {};
      header.time.space_length = tlength;
      header.time.step = tstep;
      header.time.start = 0;
      header.time.name = "time";
    }

    /* Record the number of bytes per voxel, and note whether we need
     * to swap bytes in the voxel data.
     */
    header.bytes_per_voxel = bitpix / 8;
    header.must_swap_data = littleEndian !== native_little_endian && header.bytes_per_voxel > 1;

    if (nifti.sform.code > 0) {
      nifti.sform.matrix = [0, 1, 2].map(function(row) {
        return [0, 1, 2, 3].map(function(col) {
          return dview.getFloat32(280 + 16 * row + 4 * col, littleEndian);
        });
      });
      nifti.sform.matrix.push([0, 0, 0, 1]);
    }
    if (nifti.qform.code > 0 && [-1, 0, 1].indexOf(nifti.qform.qfac) !== -1 &&
        [xstep, ystep, zstep].every(function(step) { return isFinite(step) && step > 0; })) {
      var quatern_b = dview.getFloat32(256, littleEndian);
      var quatern_c = dview.getFloat32(260, littleEndian);
      var quatern_d = dview.getFloat32(264, littleEndian);
      // Allow the same float32 rounding at a half-turn as the typed reader.
      // Normalizing an arbitrary vector would invent a physical rotation.
      if (quatern_b * quatern_b + quatern_c * quatern_c + quatern_d * quatern_d <= 1 + 1e-6) {
        var qoffset_x = dview.getFloat32(268, littleEndian);
        var qoffset_y = dview.getFloat32(272, littleEndian);
        var qoffset_z = dview.getFloat32(276, littleEndian);
        nifti.qform.matrix = niftiQuaternToMat44(quatern_b, quatern_c, quatern_d,
                                                 qoffset_x, qoffset_y, qoffset_z,
                                                 xstep, ystep, zstep, nifti.qform.qfac);
      }
    }

    // Keep sform precedence for the legacy panels. A display-only fallback
    // must never become a recorded NIfTI transform in the typed API.
    if (setDisplayTransform(nifti.sform.matrix, header)) {
      nifti.displayTransform = "sform";
    } else if (setDisplayTransform(nifti.qform.matrix, header)) {
      nifti.displayTransform = "qform";
    } else {
      nifti.displayTransform = "spacing";
      var spacing = [xstep, ystep, zstep].map(function(step) {
        return isFinite(step) && step !== 0 ? step : 1;
      });
      setDisplayTransform([[spacing[0], 0, 0, 0], [0, spacing[1], 0, 0], [0, 0, spacing[2], 0]], header);
    }

    header[header.order[2]].space_length = nifti.dimensions[0];
    header[header.order[1]].space_length = nifti.dimensions[1];
    header[header.order[0]].space_length = nifti.dimensions[2];

    if (tlength >= 1) {
      header.order.unshift("time");
    }

    header.datatype = datatype;
    header.vox_offset = vox_offset;
    header.scl_slope = scl_slope;
    header.scl_inter = scl_inter;

    if (BrainBrowser.utils.isFunction(callback)) {
      callback(header);
    }
  }

  function setDisplayTransform(nifti_xfm, header) {
    if (!nifti_xfm) {
      return false;
    }

    var i, j;
    var axis_index_from_file = [0, 1, 2];
    var transform = [[0, 0, 0, 0],
                     [0, 0, 0, 0],
                     [0, 0, 0, 0],
                     [0, 0, 0, 1]];

    for (i = 0; i < 3; i++) {
      var c_x = Math.abs(nifti_xfm[0][i]);
      var c_y = Math.abs(nifti_xfm[1][i]);
      var c_z = Math.abs(nifti_xfm[2][i]);

      if (c_x > c_y && c_x > c_z) {
        header.order[2 - i] = "xspace";
        axis_index_from_file[i] = 0;
      }
      else if (c_y > c_x && c_y > c_z) {
        header.order[2 - i] = "yspace";
        axis_index_from_file[i] = 1;
      }
      else {
        header.order[2 - i] = "zspace";
        axis_index_from_file[i] = 2;
      }
    }

    // Duplicate dominant axes cannot be represented by the panel layout.
    if (header.order[0] === header.order[1] || header.order[0] === header.order[2] ||
        header.order[1] === header.order[2]) {
      return false;
    }

    for (i = 0; i < 3; i++) {
      for (j = 0; j < 4; j++) {
        var volume_axis = j;
        if (j < 3) {
          volume_axis = axis_index_from_file[j];
        }
        transform[i][volume_axis] = nifti_xfm[i][j];
      }
    }

    VolumeViewer.utils.transformToMinc(transform, header);
    return isFinite(header.xspace.start) && isFinite(header.yspace.start) &&
           isFinite(header.zspace.start);
  }

  /*! NIfTI-1 quaternion conversion
   * Robert D. Vincent translated nifti_quatern_to_mat44 from nifti1_io.c.
   * The C file credits Robert W. Cox and revisions by Mark Jenkinson,
   * Rick Reynolds and Kate Fissell. See the notice in nifticlib 2.0.0
   * https://sourceforge.net/projects/niftilib/files/nifticlib/nifticlib_2_0_0/
   */
  function niftiQuaternToMat44( qb, qc, qd,
                                qx, qy, qz,
                                dx, dy, dz, qfac )
  {
    var m = [                   // 4x4 transform
      [0, 0, 0, 0],
      [0, 0, 0, 0],
      [0, 0, 0, 0],
      [0, 0, 0, 1]
    ];
    var b = qb;
    var c = qc;
    var d = qd;
    var a, xd, yd, zd;

    // compute a parameter from b,c,d

    a = 1.0 - (b * b + c * c + d * d);
    if ( a < 1.e-7 ) {           // special case
      a = 1.0 / Math.sqrt(b * b + c * c + d * d);
      b *= a;                    // normalize (b,c,d) vector
      c *= a;
      d *= a;
      a = 0.0;                   // a = 0 ==> 180 degree rotation
    } else {
      a = Math.sqrt(a);          // angle = 2*arccos(a)
    }

    // load rotation matrix, including scaling factors for voxel sizes

    xd = (dx > 0.0) ? dx : 1.0;  // make sure are positive
    yd = (dy > 0.0) ? dy : 1.0;
    zd = (dz > 0.0) ? dz : 1.0;

    if ( qfac < 0.0 )            // left handedness?
      zd = -zd;

    m[0][0] =       (a * a + b * b - c * c - d * d) * xd;
    m[0][1] = 2.0 * (b * c - a * d                ) * yd;
    m[0][2] = 2.0 * (b * d + a * c                ) * zd;
    m[1][0] = 2.0 * (b * c + a * d                ) * xd;
    m[1][1] =       (a * a + c * c - b * b - d * d) * yd;
    m[1][2] = 2.0 * (c * d - a * b                ) * zd;
    m[2][0] = 2.0 * (b * d - a * c                ) * xd;
    m[2][1] = 2.0 * (c * d + a * b                ) * yd;
    m[2][2] =       (a * a + d * d - c * c - b * b) * zd;

    // load offsets

    m[0][3] = qx;
    m[1][3] = qy;
    m[2][3] = qz;

    return m;
  }

  function createNifti1Volume(header, raw_data, callback) {
    var volume = VolumeViewer.createVolume(header,
                                           createNifti1Data(header, raw_data));
    volume.type = "nifti";
    volume.intensity_min = volume.header.voxel_min;
    volume.intensity_max = volume.header.voxel_max;
    volume.saveOriginAndTransform(header);
    if (BrainBrowser.utils.isFunction(callback)) {
      callback(volume);
    }
  }

  VolumeViewer.utils.swapn = function(byte_data, n_per_item) {
    for (var d = 0; d < byte_data.length; d += n_per_item) {
      var hi_offset = n_per_item - 1;
      var lo_offset = 0;
      while (hi_offset > lo_offset) {
        var tmp = byte_data[d + hi_offset];
        byte_data[d + hi_offset] = byte_data[d + lo_offset];
        byte_data[d + lo_offset] = tmp;
        hi_offset--;
        lo_offset++;
      }
    }
  };

  // Choose the smallest lossless floating-point representation before
  // allocating, so promotion never needs two full scaled volumes at once.
  function scaleData(data, slope, inter) {
    var FloatType = Float32Array;
    var d, value, scaled;
    for (d = 0; d < data.length; d++) {
      value = data[d] * slope + inter;
      if (isFinite(value) && Math.fround(value) !== value) {
        FloatType = Float64Array;
        break;
      }
    }
    scaled = new FloatType(data.length);
    for (d = 0; d < data.length; d++) {
      scaled[d] = data[d] * slope + inter;
    }
    return scaled;
  }

  function createNifti1Data(header, raw_data) {
    var DataType = {
      2: Uint8Array, 4: Int16Array, 8: Int32Array, 16: Float32Array,
      64: Float64Array, 256: Int8Array, 512: Uint16Array, 768: Uint32Array
    }[header.datatype];
    var dimensions = header.nifti.dimensions;
    var frames = header.time ? header.time.space_length : 1;
    var count = dimensions[0] * dimensions[1] * dimensions[2] * frames;
    var offset = header.vox_offset;
    var byte_count = count * header.bytes_per_voxel;
    var native_data;
    if (!DataType) {
      var error_message = "Unsupported data type: " + header.datatype;
      BrainBrowser.events.triggerEvent("error", { message: error_message });
      throw new Error(error_message);
    }
    if (header.bytes_per_voxel !== DataType.BYTES_PER_ELEMENT) {
      throw new RangeError("NIfTI datatype and bitpix disagree");
    }
    if (!isFinite(offset) || offset % header.bytes_per_voxel !== 0 ||
        byte_count > raw_data.byteLength - offset) {
      throw new RangeError("Invalid NIfTI data offset or truncated voxel data");
    }

    // Only the declared payload contributes to the volume and its range.
    // Keep the caller's buffer intact so a second load sees the same bytes.
    if (header.must_swap_data) {
      raw_data = raw_data.slice(offset, offset + byte_count);
      VolumeViewer.utils.swapn(new Uint8Array(raw_data), header.bytes_per_voxel);
      offset = 0;
    }
    native_data = new DataType(raw_data, offset, count);

    var slope = header.scl_slope;
    var inter = header.scl_inter;

    // Zero disables scaling. Identity scaling also preserves the original
    // representation, including doubles and full-width integer samples.
    if (slope !== 0.0 && (slope !== 1.0 || inter !== 0.0)) {
      native_data = scaleData(native_data, slope, inter);
    }

    VolumeViewer.utils.scanDataRange(native_data, header);

    if(header.order.length === 4) {
      header.order = header.order.slice(1);
    }

    // Incrementation offsets for each dimension of the volume.
    header[header.order[0]].offset = header[header.order[1]].space_length * header[header.order[2]].space_length;
    header[header.order[1]].offset = header[header.order[2]].space_length;
    header[header.order[2]].offset = 1;

    if(header.time) {
      header.time.offset = header.xspace.space_length * header.yspace.space_length * header.zspace.space_length;
    }

    return native_data;
  }

}());
