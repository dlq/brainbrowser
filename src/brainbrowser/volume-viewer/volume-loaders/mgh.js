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
* Author: Robert D. Vincent <robert.d.vincent@mcgill.ca>
*
* Loads MGH (FreeSurfer) files for volume viewer. For details on the MGH
* format, see https://surfer.nmr.mgh.harvard.edu/fswiki/FsTutorial/MghFormat
*
* Here are some of the salient features of the format:
* 1. A fixed-size binary header similar to NIfTI-1.
* 2. Generally stored big-endian, even on little-endian systems.
* 3. At most 4 dimensions, of which three are spatial.
* 4. MGZ files are just MGH files that have been run through GZIP/ZLIB.
* 5. Encodes a single transform, but uses a confusing dual notion of what
* the origin of the world axis is. In some cases, the centre of the voxel
* grid is used as the world origin, in others an offset is
* applied to each of the spatial dimensions.
* 6. There is no scaling information in the header. Voxel values are not
* transformed in any way.
*/

(function() {
  "use strict";

  var VolumeViewer = BrainBrowser.VolumeViewer;
  VolumeViewer.volume_loaders.mgh = VolumeViewer.utils.createScalarLoader({
    name: "mgh",
    types: { 0: Uint8Array, 1: Int32Array, 3: Float32Array, 4: Int16Array },
    header: parseMGHHeader
  });

  function parseMGHHeader(bytes) {
    var view = new DataView(bytes, 0, 284);
    var little = view.getInt32(0, true) === 1;
    if (view.getInt32(0, little) !== 1) {
      var message = "This does not look like an MGH file.";
      BrainBrowser.events.triggerEvent("error", { message: message });
      throw new Error(message);
    }
    var header = {
      order: [], xspace: {}, yspace: {}, zspace: {},
      datatype: view.getInt32(20, little), little_endian: little, vox_offset: 284
    };
    // Every spatial dimension is present, even in a single-slice series.
    var sizes = [4, 8, 12].map(function(offset) { return view.getInt32(offset, little); });
    // Older classic files may leave the unused frame count at zero.
    var frames = view.getInt32(16, little) || 1;
    if (sizes.some(function(n) { return n < 1; }) || frames < 1) {
      throw new RangeError("Invalid MGH dimensions");
    }
    if (frames > 1) header.time = { space_length: frames, step: 1, start: 0, name: "time" };

    var scanner = view.getInt16(28, little);
    var spacing = [1, 1, 1];
    var dircos = [[-1, 0, 0], [0, 0, -1], [0, 1, 0], [0, 0, 0]];
    if (scanner) {
      spacing = [30, 34, 38].map(function(offset) { return view.getFloat32(offset, little); });
      if (!spacing.every(function(step) { return isFinite(step) && step > 0; })) {
        throw new RangeError("Invalid MGH spacing");
      }
      dircos = [42, 54, 66, 78].map(function(offset) {
        return [0, 4, 8].map(function(n) { return view.getFloat32(offset + n, little); });
      });
    }

    // Scanner RAS at the centre of the MGH grid is Mdc * diag(delta)
    // applied to dimensions / 2, plus the translation. Keep file order.
    var transform = [0, 1, 2].map(function(r) {
      var row = [0, 1, 2].map(function(c) { return dircos[c][r] * spacing[c]; });
      row.push(dircos[3][r] - (row[0] * sizes[0] + row[1] * sizes[1] + row[2] * sizes[2]) / 2);
      return row;
    });
    if (!VolumeViewer.utils.setPanelAxes(transform, header, sizes)) {
      throw new RangeError("Invalid MGH scanner transform");
    }
    if (header.time) header.order.push("time");
    return header;
  }
}());
