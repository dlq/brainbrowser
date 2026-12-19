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
  const implicitVR = "1.2.840.10008.1.2";
  const syntax = new Set([implicitVR, "1.2.840.10008.1.2.1"]);
  const enhanced = new Set(["2.1", "2.2", "4.1", "4.3", "4.4", "128.1", "130"]
    .map(suffix => "1.2.840.10008.5.1.4.1.1." + suffix));

  class DicomError extends Error {
    constructor(code, message) {
      super(message);
      this.code = code;
    }
  }

  function fail(code, message) {
    throw new DicomError(code, message);
  }

  function geometryError(message) {
    const error = new DicomError("DICOM_GEOMETRY", message);
    error.name = "DicomGeometryError";
    return error;
  }

  function cancelled() {
    const error = new DicomError("DICOM_ABORTED", "DICOM load cancelled");
    error.name = "AbortError";
    return error;
  }

  function check(signal) {
    if (signal?.aborted) throw cancelled();
  }

  function interruptible(promise, signal, cancel) {
    if (!signal) return promise;
    let abort;
    return new Promise((resolve, reject) => {
      abort = () => {
        reject(cancelled());
        cancel?.();
      };
      // A host can synchronously abort inside selectSeries, then return
      // a promise that never settles. Do not register a listener in that case.
      if (signal.aborted) abort();
      else signal.addEventListener("abort", abort, { once: true });
      promise.then(resolve, reject);
    }).finally(() => signal.removeEventListener("abort", abort));
  }

  // Give the host an opportunity to cancel long synchronous batches.
  async function checkpoint(signal) {
    await new Promise(resolve => setTimeout(resolve, 0));
    check(signal);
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
  // and row indices. Remove small rounding errors so the two pixel axes
  // and the inferred slice normal form an orthonormal patient basis.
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
    var slices = images.map(function(image) {
      if (image.getNumberOfFrames() !== 1) {
        throw geometryError("Expected single-frame DICOM geometry");
      }
      var position = ras(vector(image.getImagePosition(), 3, "Image Position Patient"));
      return { image: image, position: position, basis: imageBasis(image) };
    });
    // Scanner rounding can vary across slices. Use a reproducible position
    // to choose the sorting normal, then take the grid from physical slice 0.
    var reference = slices.reduce(function(a, b) {
      var d = difference(a.position, b.position);
      return (d[0] || d[1] || d[2]) < 0 ? a : b;
    });
    slices.sort(function(a, b) {
      return dot(difference(a.position, b.position), reference.basis[2]);
    });
    var first = slices[0].image;
    var width = first.getCols();
    var height = first.getRows();
    if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) {
      throw geometryError("Invalid DICOM dimensions");
    }

    var origin = slices[0].position;
    var basis = slices[0].basis;
    var normal = basis[2];
    var spacing = pixelSpacing(first);
    slices.forEach(function(slice) {
      var image = slice.image;
      var directions = slice.basis;
      if (image.getCols() !== width || image.getRows() !== height ||
          magnitude(difference(pixelSpacing(image), spacing)) > 0.0001 ||
          magnitude(difference(directions[0], basis[0])) > 0.0001 ||
          magnitude(difference(directions[1], basis[1])) > 0.0001) {
        throw geometryError("Inconsistent DICOM slice geometry");
      }
      slice.distance = dot(difference(slice.position, origin), normal);
    });

    // For a single image the through-plane step only sizes the display.
    var step;
    if (slices.length === 1) {
      step = Math.abs(first.getSliceGap() ?? first.getSliceThickness() ?? 1);
    } else {
      step = slices[slices.length - 1].distance / (slices.length - 1);
      // This representation supports a regular orthogonal grid. Reject
      // coincident positions, missing internal slices and gantry tilt.
      var tolerance = Math.max(0.001, step * 0.001);
      slices.forEach(function(slice, i) {
        var declared = slice.image.getSliceGap();
        if (declared != null && (!Number.isFinite(declared) || Math.abs(Math.abs(declared) - step) > tolerance)) {
          throw geometryError("DICOM positions disagree with Spacing Between Slices");
        }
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
    // Keep the first physical position directly. Reconstructing it from
    // projected starts can shift a half-voxel boundary on an oblique scan.
    // The classic transform takes panel columns in X, Y, Z order.
    const matrix = origin.map((value, i) => [
      ...spaces.map(name => header[name].step * header[name].direction_cosines[i]), value
    ]);
    return { header, matrix, images: slices.map(slice => slice.image) };
  }

  function tag(image, group, element) {
    return image.getTag(group, element)?.value?.[0];
  }

  // Daikon getters fall back to tagsFlat, including old values inside
  // Original Attributes Sequence. Only top-level tags describe this image.
  // Shadow the fallback on a local view so host-owned images stay intact.
  function topLevel(image) {
    if (!image.tags) return image;
    return Object.create(image, { tagsFlat: { value: image.tags } });
  }

  function seriesKey(image) {
    const ids = [0x000d, 0x000e, 0x0052].map(key => image.getTag(0x0020, key)?.value);
    if (!ids.every(values => values?.length === 1 && values[0])) {
      fail("DICOM_SERIES", "Expected one study, series and frame of reference");
    }
    // Echo Number(s) may have several components. Daikon's getEchoNumber()
    // returns just the first, which can merge distinct acquisitions.
    const echoes = image.getTag(0x0018, 0x0086)?.value ?? [];
    const times = image.getTag(0x0020, 0x0100)?.value ?? [];
    const valid = value => Number.isInteger(value) && value >= -2147483648 && value <= 2147483647;
    if (times.length > 1 || !echoes.every(valid) || !times.every(valid)) {
      fail("DICOM_SERIES", "Invalid DICOM echo or time point");
    }
    return JSON.stringify([...ids, echoes, times]);
  }

  // The selection callback sees local input positions only. Never copy UIDs
  // or other patient metadata into the public volume, diagnostics or choices.
  async function select(images, choose, signal) {
    const groups = new Map();
    images.forEach((image, index) => {
      const key = seriesKey(image);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(index);
    });
    if (groups.size === 1) return images;
    if (typeof choose !== "function") fail("DICOM_SERIES", "Select one series, echo and time point");
    const choices = [...groups.values()].map(indices => Object.freeze(indices));
    let index;
    try {
      index = await interruptible(Promise.resolve(choose(Object.freeze(choices))), signal);
    } finally {
      // Closing a host dialog can both abort the load and throw synchronously.
      check(signal);
    }
    if (!Number.isInteger(index) || !choices[index]) fail("DICOM_SERIES", "Invalid DICOM series selection");
    return choices[index].map(i => images[i]);
  }

  function windowBounds(center, width) {
    // A width of one has one threshold. Evaluating its upper bound
    // independently can round it below the lower bound for a decimal centre.
    const low = center - width / 2;
    const high = width === 1 ? low : center + width / 2 - 1;
    if (!Number.isFinite(center) || !Number.isFinite(width) || width < 1 ||
        !Number.isFinite(low) || !Number.isFinite(high) || (width > 1 && high <= low)) {
      fail("DICOM_PIXELS", "Invalid DICOM display window");
    }
    return [low, high];
  }

  function presentation(images) {
    const mode = images[0].getPhotometricInterpretation();
    const inverse = mode === "MONOCHROME1";
    let preset;
    for (const image of images) {
      const shape = tag(image, 0x2050, 0x0020);
      const voi = tag(image, 0x0028, 0x1056);
      if (tag(image, 0x0010, 0x2210) === "QUADRUPED" ||
          image.getImageType()?.includes("MOSAIC") ||
          image.getPhotometricInterpretation() !== mode || !["MONOCHROME1", "MONOCHROME2"].includes(mode) ||
          tag(image, 0x0028, 0x0002) !== 1 || !syntax.has(image.getTransferSyntax()) ||
          enhanced.has(tag(image, 0x0008, 0x0016)) ||
          image.getTag(0x5200, 0x9229) || image.getTag(0x5200, 0x9230)) {
        fail("DICOM_UNSUPPORTED", "Expected consistent classic monochrome images");
      }
      if (image.getTag(0x0028, 0x3010) || image.getTag(0x2050, 0x0010) ||
          (voi && voi !== "LINEAR") || (shape && shape !== (inverse ? "INVERSE" : "IDENTITY"))) {
        fail("DICOM_UNSUPPORTED", "Unsupported DICOM display transform");
      }
      // The first LINEAR window is a display preset only. If slices disagree,
      // use the whole series' non-padding range instead of choosing one slice.
      const centers = image.getTag(0x0028, 0x1050)?.value;
      const widths = image.getTag(0x0028, 0x1051)?.value;
      if (!centers && !widths) {
        preset = null;
        continue;
      }
      if (!centers?.length || centers.length !== widths?.length) {
        fail("DICOM_PIXELS", "Unpaired DICOM display windows");
      }
      centers.forEach((center, i) => windowBounds(center, widths[i]));
      const center = centers[0], width = widths[0];
      if (preset === undefined) {
        preset = Object.freeze({ center, width });
      } else if (preset?.center !== center || preset?.width !== width) {
        preset = null;
      }
    }
    return Object.freeze({ photometric: mode, window: preset });
  }

  function paddingRange(image, sign, bits) {
    // Daikon 1.2.45 assigns SS to both implicit VR padding tags. Restore
    // high unsigned words only when all 16 bits belong to the sample.
    const unsigned = !sign && bits === 16 && image.getTransferSyntax() === implicitVR;
    function word(element) {
      const value = tag(image, 0x0028, element);
      return unsigned && Number.isInteger(value) && value >= -32768 && value < 0 ? value + 65536 : value;
    }
    const start = word(0x0120);
    const end = word(0x0121) ?? start;
    if (start === undefined && end === undefined) return null;
    const max = 2 ** (bits - sign);
    const min = sign ? -max : 0;
    if (![start, end].every(value => Number.isInteger(value) && value >= min && value < max) ||
        (image.getPhotometricInterpretation() === "MONOCHROME1" ? start < end : start > end)) {
      fail("DICOM_PIXELS", "Invalid DICOM pixel padding");
    }
    return [Math.min(start, end), Math.max(start, end)];
  }

  // File columns vary fastest, then rows, then geometrically sorted slices.
  // Keep these strides independent of anatomical axis names and screen flips.
  async function readPixels(header, images, limit, signal) {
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
      return { allocated, bits, sign, pixels, slope, intercept, padding: paddingRange(image, sign, bits) };
    });
    const floating = planes.some(plane => plane.padding || plane.slope !== 1 || plane.intercept !== 0);
    const signed = planes.some(plane => plane.sign);
    const mixed = signed && planes.some(plane => !plane.sign);
    const ArrayType = floating ? Float64Array : mixed ? Int32Array : signed ? Int16Array : Uint16Array;
    const size = count * planes.length;
    if (!Number.isSafeInteger(size) || size > limit / ArrayType.BYTES_PER_ELEMENT) {
      fail("DICOM_LIMIT", "DICOM output exceeds the byte budget");
    }
    const data = new ArrayType(size);
    let min = Infinity, max = -Infinity;
    for (let k = 0; k < planes.length; k++) {
      const { allocated, bits, sign, pixels, slope, intercept, padding } = planes[k];
      const shift = 32 - bits;
      for (let i = 0; i < count; i++) {
        const offset = k * count + i;
        if (signal && offset && offset % 524288 === 0) await checkpoint(signal);
        const word = allocated === 8 ? pixels.getUint8(i) : pixels.getUint16(i * 2, true);
        const raw = sign ? (word << shift) >> shift : (word << shift) >>> shift;
        if (padding && raw >= padding[0] && raw <= padding[1]) {
          data[offset] = NaN;
          continue;
        }
        const value = raw * slope + intercept;
        if (!Number.isFinite(value)) fail("DICOM_PIXELS", "Nonfinite DICOM intensity");
        data[offset] = value;
        if (value < min) min = value;
        if (value > max) max = value;
      }
    }
    if (min > max) fail("DICOM_PIXELS", "No non-padding DICOM samples");
    header.datatype = floating ? "float64" : mixed ? "int32" : signed ? "int16" : "uint16";
    header.voxel_min = min;
    header.voxel_max = max;
    return data;
  }

  function configureDisplay(volume, display, limit) {
    const preset = display.window;
    const inverse = display.photometric === "MONOCHROME1";
    volume.dicom = display;
    [volume.intensity_min, volume.intensity_max] = preset ? windowBounds(preset.center, preset.width) :
      [volume.header.voxel_min, volume.header.voxel_max];

    // PS3.3 C.11.2 LINEAR uses a half-unit offset and width minus one.
    // The viewer's normal intensity controls can still change both bounds.
    volume.displayValue = function(value) {
      if (!Number.isFinite(value)) return null;
      const low = volume.intensity_min, high = volume.intensity_max;
      const gray = high === low ? Number(value > low) : Math.min(1, Math.max(0, (value - low) / (high - low)));
      return inverse ? 1 - gray : gray;
    };

    volume.getSliceImage = function(slice, zoom = 1, contrast, brightness) {
      if (!volume.color_map) fail("DICOM_DISPLAY", "No colour map for DICOM image");
      const width = VolumeViewer.utils.sliceExtent(slice.width, slice.width_space.step, zoom);
      const height = VolumeViewer.utils.sliceExtent(slice.height, slice.height_space.step, zoom);
      if (!Number.isFinite(zoom) || zoom <= 0 || width * height > limit / 4 || slice.data.length > limit / 4) {
        fail("DICOM_LIMIT", "DICOM display exceeds the byte budget");
      }
      const gray = Float32Array.from(slice.data, value => volume.displayValue(value) ?? 0);
      const rgba = new Uint8ClampedArray(4 * gray.length);
      volume.color_map.mapColors(gray, { min: 0, max: 1, contrast, brightness, destination: rgba });
      for (let i = 0; i < gray.length; i++) {
        if (!Number.isFinite(slice.data[i])) rgba[4 * i + 3] = 0;
      }
      const pixels = VolumeViewer.utils.nearestNeighbor(rgba, slice.width, slice.height,
        width, height, { block_size: 4 });
      return new ImageData(pixels, width, height);
    };
  }

  // Daikon's parseFloat and parseInt accept numeric prefixes, so "2X" can
  // silently double every measurement. Mark malformed numeric fields on
  // parser-owned images while we have the bytes. The ordinary checks will
  // reject them if selected. Borrowed images never pass through here.
  function checkNumbers(image, buffer) {
    const decoder = new TextDecoder();
    const integer = part => part.length <= 12 && /^ *[+-]?\d+ *$/.test(part);
    const decimal = part => /^ *[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[Ee][+-]?\d+)? *$/.test(part);
    function checkField(key, count, valid = decimal) {
      const field = image.tags[key];
      if (!field?.value) return;
      const bytes = new Uint8Array(buffer, field.offsetValue, field.offsetEnd - field.offsetValue);
      const parts = decoder.decode(bytes).split("\\");
      if ((count && parts.length !== count) || !parts.every(valid)) {
        field.value = [NaN];
      }
    }
    checkField("00280008", 1, integer); // frame count
    checkField("00180086", 0, integer); // echo numbers
    checkField("00200100", 1, integer); // temporal position
    checkField("00180050", 1); // slice thickness
    checkField("00180088", 1); // slice spacing
    checkField("00200032", 3); // position
    checkField("00200037", 6); // orientation
    checkField("00280030", 2); // pixel spacing
    checkField("00281050");    // window centres
    checkField("00281051");    // window widths
    checkField("00281052", 1); // rescale intercept
    checkField("00281053", 1); // rescale slope
  }

  // Daikon can inflate a deflated dataset during parsing. Check the explicit
  // little-endian Part 10 meta header before handing it any dataset bytes.
  function parseFile(buffer) {
    const bytes = new DataView(buffer);
    if (bytes.byteLength < 144 || bytes.getUint32(128) !== 0x4449434d) {
      fail("DICOM_INPUT", "Expected a DICOM Part 10 file");
    }
    let found = false;
    let offset = 132;
    while (offset + 8 <= bytes.byteLength && bytes.getUint16(offset, true) === 2) {
      const element = bytes.getUint16(offset + 2, true);
      const vr = String.fromCharCode(bytes.getUint8(offset + 4), bytes.getUint8(offset + 5));
      const long = ["OB", "OW", "UN", "UR", "UT"].includes(vr);
      const length = long ? bytes.getUint32(offset + 8, true) : bytes.getUint16(offset + 6, true);
      offset += long ? 12 : 8;
      if (offset + length > bytes.byteLength) fail("DICOM_INPUT", "Truncated DICOM file metadata");
      if (element === 0x0010) {
        if (found || vr !== "UI" || length > 64) fail("DICOM_INPUT", "Invalid DICOM transfer syntax");
        const uid = String.fromCharCode(...new Uint8Array(buffer, offset, length)).replace(/\0$/, "");
        if (!syntax.has(uid)) fail("DICOM_UNSUPPORTED", "Unsupported DICOM transfer syntax");
        found = true;
      }
      offset += length;
    }
    if (!found) fail("DICOM_INPUT", "Missing DICOM transfer syntax");
    if (window.daikon.Parser.verbose) fail("DICOM_INPUT", "Disable verbose DICOM parsing");
    const parser = new window.daikon.Parser();
    const image = parser.parse(bytes);
    if (parser.hasError() || !image?.hasPixelData()) fail("DICOM_INPUT", "Invalid DICOM image");
    checkNumbers(image, buffer);
    return image;
  }

  function readFile(file, signal) {
    const reader = new FileReader();
    const pending = new Promise((resolve, reject) => {
      reader.onload = () => resolve(reader.result);
      reader.onerror = reader.onabort = () => reject(new Error());
      reader.readAsArrayBuffer(file);
    });
    return interruptible(pending, signal, () => reader.abort());
  }

  async function readImages(description, limit, signal) {
    const source = description.dicom_source;
    const input = description.dicom_file ?? source;
    const files = source?.images ?? (input instanceof FileList || Array.isArray(input) ? input : [input]);
    if (!files.length) fail("DICOM_INPUT", "Expected at least one DICOM image");
    const maxFiles = description.maxFiles ?? 4096;
    if (!Number.isSafeInteger(maxFiles) || maxFiles < 1 || files.length > maxFiles) {
      fail("DICOM_LIMIT", "DICOM file count exceeds the budget");
    }
    if (source?.images) return Array.from(files); // Already parsed by the host.
    if (!window.daikon?.Parser) fail("DICOM_DEPENDENCY", "Load Daikon before reading DICOM files");
    const inputs = Array.from(files);
    let remaining = limit;
    for (const file of inputs) {
      if (!(file instanceof Blob || file instanceof ArrayBuffer)) {
        fail("DICOM_INPUT", "Expected local files or in-memory DICOM buffers");
      }
      remaining -= file instanceof Blob ? file.size : file.byteLength;
      if (remaining < 0) fail("DICOM_LIMIT", "DICOM input exceeds the byte budget");
    }
    const images = [];
    for (const file of inputs) {
      if (signal && images.length && images.length % 32 === 0) await checkpoint(signal);
      check(signal);
      const buffer = file instanceof Blob ? await readFile(file, signal) : file;
      check(signal);
      images.push(parseFile(buffer));
    }
    return images;
  }

  async function load(description) {
    const limit = description.maxBytes ?? 512 * 1024 * 1024;
    const signal = description.signal;
    check(signal);
    if (!Number.isSafeInteger(limit) || limit <= 0) fail("DICOM_LIMIT", "Invalid byte budget");
    const inputs = await readImages(description, limit, signal);
    check(signal);
    const images = await select(inputs.map(topLevel), description.selectSeries, signal);
    check(signal);
    const display = presentation(images);
    const sorted = patientGeometry(images);
    const data = await readPixels(sorted.header, sorted.images, limit, signal);
    check(signal);
    const volume = VolumeViewer.createVolume(sorted.header, data);
    volume.type = "dicom";
    try {
      volume.saveOriginAndTransform(sorted.header, sorted.matrix);
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
      throw geometryError("Invalid DICOM patient transform");
    }
    configureDisplay(volume, display, limit);
    return volume;
  }

  const loader = VolumeViewer.volume_loaders.dicom = function(description, callback) {
    const result = load(description).catch(error => {
      if (error instanceof DicomError) throw error;
      // Parser, file and host errors may contain identifiers or private paths.
      fail("DICOM_INPUT", "Unable to read DICOM input");
    });
    if (!callback) return result;
    return result.then(volume => {
      if (!description.signal?.aborted) return callback(volume);
    }, error => {
      if (!description?.signal?.aborted && error.code !== "DICOM_ABORTED") {
        BrainBrowser.events.triggerEvent("error", { code: error.code, message: error.message });
        // An error listener may already have replaced the viewer's batch.
        if (!description?.signal?.aborted && typeof description?.onError === "function") {
          description.onError(error);
        }
      }
    });
  };

  // Pass createVoxelGeometry from the optional geometry package. Stored order
  // stays column, row, slice even when anatomical panel labels are permuted.
  loader.createSampler = function(volume, createVoxelGeometry) {
    if (volume?.type !== "dicom") fail("DICOM_INPUT", "Expected a DICOM volume");
    const header = volume.header;
    const axes = header.order.map(axis => header[axis]);
    const size = axes.map(axis => axis.space_length);
    const affineMM = ["x", "y", "z"].map((name, row) => Object.freeze([
      ...axes.map(axis => axis.direction_cosines[row] * axis.step), header.voxel_origin[name]
    ]));
    const geometry = createVoxelGeometry(size, { affine: affineMM, units: "mm" });
    return Object.freeze({
      ...geometry, frames: 1, transform: Object.freeze({ affineMM: Object.freeze(affineMM) }),
      sample(position, frame = 0) {
        if (frame !== 0) return null;
        const nearest = geometry.locate(position).nearestStoredVoxel;
        if (!nearest) return null;
        const value = volume.getIntensityValue(...nearest);
        return Number.isFinite(value) ? value : null;
      }
    });
  };
}());
