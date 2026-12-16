/*
* BrainBrowser: Web-based Neurological Visualization Tools
* (https://brainbrowser.cbrain.mcgill.ca)
*
* Copyright (C) 2011-2025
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
* Author: Natacha Beck
*
* Loads DICOM volume(s) for the volume viewer.
* Using the daikon library:
*   - https://github.com/rii-mango/Daikon
*   - https://github.com/rii-mango/Daikon/blob/master/LICENSE
*
* For details on the DICOM standard see:
*   - https://www.dicomstandard.org/current
*   - https://dicom.nema.org/medical/dicom/current/output/html/part03.html#sect_10.27.1
*/

// Adapted from aces/brainbrowser #376 (46dfaeb). This optional classic
// script expects the volume viewer and a browser build of Daikon.
(function() {
  "use strict";

  const VolumeViewer = BrainBrowser.VolumeViewer;
  const syntax = new Set(["1.2.840.10008.1.2", "1.2.840.10008.1.2.1"]);

  function fail(code, message) {
    const error = new Error(message);
    error.code = code;
    throw error;
  }

  function geometryError(message) {
    var error = new Error(message);
    error.name = "DicomGeometryError";
    error.code = "DICOM_GEOMETRY";
    return error;
  }

  function dot(a, b) {
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  }

  function difference(a, b) {
    return a.map(function(value, i) { return value - b[i]; });
  }

  function magnitude(v) {
    // Pixel Spacing has two components. Directions and positions have three.
    return Math.hypot(...v);
  }

  function vector(values, size, name) {
    if (!values || values.length !== size || !Array.from(values).every(Number.isFinite)) {
      throw geometryError("Missing or invalid DICOM " + name);
    }
    return Array.from(values);
  }

  // Patient coordinates in DICOM are LPS. BrainBrowser world coordinates are RAS.
  function ras(lps) {
    return [-lps[0], -lps[1], lps[2]];
  }

  function unit(v) {
    var norm = magnitude(v);
    if (Math.abs(norm - 1) > 0.001) {
      throw geometryError("Invalid DICOM direction cosine");
    }
    return v.map(function(value) { return value / norm; });
  }

  // The two orientation triplets give the directions of increasing column
  // and row indices. Remove small rounding errors before using the transpose
  // as the inverse of the orientation matrix in saveOriginAndTransform.
  function imageBasis(image) {
    var orientation = vector(image.getImageDirections(), 6, "Image Orientation Patient");
    var u = unit(ras(orientation.slice(0, 3)));
    var v = unit(ras(orientation.slice(3)));
    var projection = dot(u, v);
    if (Math.abs(projection) > 0.001) {
      throw geometryError("Non-orthogonal DICOM image directions");
    }
    v = unit(v.map(function(value, i) { return value - projection * u[i]; }));
    var normal = [
      u[1] * v[2] - u[2] * v[1],
      u[2] * v[0] - u[0] * v[2],
      u[0] * v[1] - u[1] * v[0]
    ];
    return [u, v, normal];
  }

  // Assign each stored axis a unique panel label. Keep the full oblique
  // basis in the transform even when two direction components are tied.
  function axisOrder(basis) {
    var candidates = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
    var best, best_score = -1;
    candidates.forEach(function(order) {
      var score = Math.abs(basis[0][order[0]]) +
                  Math.abs(basis[1][order[1]]) +
                  Math.abs(basis[2][order[2]]);
      if (score > best_score) {
        best_score = score;
        best = order;
      }
    });
    return best;
  }

  function pixelSpacing(image) {
    var spacing = vector(image.getPixelSpacing(), 2, "Pixel Spacing");
    if (spacing[0] <= 0 || spacing[1] <= 0) {
      throw geometryError("DICOM Pixel Spacing must be positive");
    }
    return spacing;
  }

  function patientGeometry(images) {
    var first = images[0];
    var width = first.getCols();
    var height = first.getRows();
    if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) {
      throw geometryError("Invalid DICOM dimensions");
    }

    var basis = imageBasis(first);
    var normal = basis[2];
    var spacing = pixelSpacing(first);
    var slices = images.map(function(image) {
      if (image.getNumberOfFrames() !== 1) {
        throw geometryError("Multi-frame DICOM geometry is unsupported");
      }
      var directions = imageBasis(image);
      if (image.getCols() !== width || image.getRows() !== height ||
          magnitude(difference(pixelSpacing(image), spacing)) > 0.0001 ||
          magnitude(difference(directions[0], basis[0])) > 0.0001 ||
          magnitude(difference(directions[1], basis[1])) > 0.0001) {
        throw geometryError("Inconsistent DICOM slice geometry");
      }
      var position = ras(vector(image.getImagePosition(), 3, "Image Position Patient"));
      return { image: image, position: position, distance: dot(position, normal) };
    });
    slices.sort(function(a, b) { return a.distance - b.distance; });

    var origin = slices[0].position;
    // For a single image the through-plane step only sizes the display.
    var step = Math.abs(first.getSliceGap() || first.getSliceThickness() || 1);
    if (slices.length > 1) {
      step = (slices[slices.length - 1].distance - slices[0].distance) / (slices.length - 1);
      // This representation supports a regular orthogonal grid. Reject
      // coincident positions, missing internal slices and gantry tilt.
      var tolerance = Math.max(0.001, step * 0.001);
      slices.forEach(function(slice, i) {
        var expected = origin.map(function(value, axis) { return value + normal[axis] * step * i; });
        if ((i && slice.distance <= slices[i - 1].distance) ||
            magnitude(difference(slice.position, expected)) > tolerance) {
          throw geometryError("Duplicate, irregular or tilted DICOM slice positions");
        }
      });
    }
    if (!Number.isFinite(step) || step <= 0) {
      throw geometryError("Invalid DICOM slice spacing");
    }

    var sizes = [width, height, slices.length];
    var strides = [1, width, width * height];
    // DICOM Pixel Spacing is row spacing followed by column spacing.
    var steps = [spacing[1], spacing[0], step];
    var spaces = ["xspace", "yspace", "zspace"];
    var header = {};
    header.order = axisOrder(basis).map(function(axis, i) {
      // Store the sign in step for the existing slice display. The product
      // of step and direction cosines is the original RAS basis vector in mm.
      var sign = basis[i][axis] < 0 ? -1 : 1;
      var direction = basis[i].map(function(value) { return sign * value; });
      header[spaces[axis]] = {
        space_length: sizes[i],
        offset: strides[i],
        step: sign * steps[i],
        direction_cosines: direction,
        start: dot(origin, direction)
      };
      return spaces[axis];
    });
    return { header: header, images: slices.map(function(slice) { return slice.image; }) };
  }

  function tag(image, group, element) {
    return image.getTag(group, element)?.value?.[0];
  }

  // Don't let read completion order select one series from a mixed folder.
  function validateSeries(images) {
    const first = images[0];
    for (const image of images) {
      for (const key of [0x000d, 0x000e, 0x0052]) { // Study, series, frame of reference.
        const uid = tag(image, 0x0020, key);
        if (!uid || uid !== tag(first, 0x0020, key)) {
          fail("DICOM_SERIES", "Select one study, series and frame of reference");
        }
      }
      if (image.getEchoNumber() !== first.getEchoNumber() ||
          tag(image, 0x0020, 0x0100) !== tag(first, 0x0020, 0x0100)) {
        fail("DICOM_SERIES", "Select one echo and time point");
      }
      if (tag(image, 0x0010, 0x2210) === "QUADRUPED" ||
          image.getImageType()?.includes("MOSAIC") ||
          image.getPhotometricInterpretation() !== "MONOCHROME2" ||
          tag(image, 0x0028, 0x0002) !== 1 || !syntax.has(image.getTransferSyntax())) {
        fail("DICOM_UNSUPPORTED", "Expected uncompressed little-endian monochrome biped images");
      }
    }
  }

  // File columns vary fastest, then rows, then geometrically sorted slices.
  // Keep these strides independent of anatomical axis names and screen flips.
  function readPixels(header, images, limit) {
    const count = header[header.order[2]].offset;
    const planes = images.map(image => {
      const allocated = image.getBitsAllocated();
      const bits = image.getBitsStored();
      const sign = image.getPixelRepresentation();
      if (![8, 16].includes(allocated) || !Number.isInteger(bits) || bits < 1 ||
          bits > allocated || tag(image, 0x0028, 0x0102) !== bits - 1 ||
          ![0, 1].includes(sign) || image.getTag(0x0028, 0x3000)) {
        fail("DICOM_UNSUPPORTED", "Unsupported DICOM pixel representation or modality LUT");
      }
      const pixels = image.getPixelData()?.value;
      const length = count * (allocated / 8);
      if (!(pixels instanceof DataView) ||
          (pixels.byteLength !== length && pixels.byteLength !== length + (length % 2))) {
        fail("DICOM_PIXELS", "Pixel length disagrees with the image dimensions");
      }
      const slope = image.getDataScaleSlope() ?? 1;
      const intercept = image.getDataScaleIntercept() ?? 0;
      if (!Number.isFinite(slope) || slope === 0 || !Number.isFinite(intercept)) {
        fail("DICOM_PIXELS", "Invalid DICOM rescaling");
      }
      return { allocated, bits, sign, pixels, slope, intercept };
    });
    const scaled = planes.some(plane => plane.slope !== 1 || plane.intercept !== 0);
    const signed = planes.some(plane => plane.sign);
    const mixed = signed && planes.some(plane => !plane.sign);
    const ArrayType = scaled ? Float64Array : mixed ? Int32Array : signed ? Int16Array : Uint16Array;
    const size = count * planes.length;
    if (!Number.isSafeInteger(size) || size > limit / ArrayType.BYTES_PER_ELEMENT) {
      fail("DICOM_LIMIT", "DICOM output exceeds the byte budget");
    }
    const data = new ArrayType(size);
    planes.forEach(({ allocated, bits, sign, pixels, slope, intercept }, k) => {
      const shift = 32 - bits;
      for (let i = 0; i < count; i++) {
        const word = allocated === 8 ? pixels.getUint8(i) : pixels.getUint16(i * 2, true);
        const raw = sign ? (word << shift) >> shift : (word << shift) >>> shift;
        const value = raw * slope + intercept;
        if (!Number.isFinite(value)) fail("DICOM_PIXELS", "Nonfinite DICOM intensity");
        data[k * count + i] = value;
      }
    });
    header.datatype = scaled ? "float64" : mixed ? "int32" : signed ? "int16" : "uint16";
    VolumeViewer.utils.scanDataRange(data, header);
    return data;
  }

  function asList(input) {
    if (input instanceof FileList) return Array.from(input);
    return Array.isArray(input) ? input : [input];
  }

  async function load(description) {
    const limit = description.maxBytes ?? 512 * 1024 * 1024;
    if (!Number.isSafeInteger(limit) || limit <= 0) fail("DICOM_LIMIT", "Invalid byte budget");
    const source = description.dicom_source;
    let images;
    if (source?.images) {
      images = source.images; // Caller already owns a parsed Daikon series.
    } else {
      if (!window.daikon?.Series) fail("DICOM_DEPENDENCY", "Load Daikon before reading DICOM files");
      const files = asList(description.dicom_file ?? source);
      images = [];
      let remaining = limit;
      for (const file of files) {
        if (!(file instanceof Blob || file instanceof ArrayBuffer)) {
          fail("DICOM_INPUT", "Expected local files or in-memory DICOM buffers");
        }
        remaining -= file instanceof Blob ? file.size : file.byteLength;
        if (remaining < 0) fail("DICOM_LIMIT", "DICOM input exceeds the byte budget");
        let image;
        try {
          const bytes = file instanceof Blob ? await file.arrayBuffer() : file;
          image = window.daikon.Series.parseImage(new DataView(bytes));
        } catch {
          fail("DICOM_INPUT", "Unable to read DICOM input");
        }
        if (!image?.hasPixelData()) fail("DICOM_INPUT", "No DICOM pixel data");
        images.push(image);
      }
    }
    if (!images.length) fail("DICOM_INPUT", "Expected at least one DICOM image");
    validateSeries(images);
    const sorted = patientGeometry(images);
    const data = readPixels(sorted.header, sorted.images, limit);
    const volume = VolumeViewer.createVolume(sorted.header, data);
    volume.type = "dicom";
    volume.saveOriginAndTransform(sorted.header);
    volume.intensity_min = sorted.header.voxel_min;
    volume.intensity_max = sorted.header.voxel_max;
    return volume;
  }

  VolumeViewer.volume_loaders.dicom = function(description, callback) {
    const result = load(description);
    if (!callback) return result;
    // Viewer.loadVolume uses callbacks. Direct callers can await the promise.
    return result.then(callback, error => {
      BrainBrowser.events.triggerEvent("error", {
        code: error.code || "DICOM_INPUT",
        message: error.code ? error.message : "Unable to read DICOM input"
      });
    });
  };
}());
