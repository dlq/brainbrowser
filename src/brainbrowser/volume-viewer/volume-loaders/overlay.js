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
* Author: Nicolas Kassis
* Author: Tarek Sherif <tsherif@gmail.com> (http://tareksherif.ca/)
*/

/**
 * Represents a blended volume. It does so at least in part by
 * defining its own "virtual" world space and superimposing the
 * other volumes onto this space.
 */

(function() {
  "use strict";

  var VolumeViewer = BrainBrowser.VolumeViewer;
  var image_creation_context = document.createElement("canvas").getContext("2d");

  VolumeViewer.volume_loaders.overlay = function(options, callback) {
    options = options || {};
    var volumes = options.volumes || [];

    /*
     * Initialize the header to a fairly generic setting. This allows
     * us to fully define "world coordinates" in this volume. This is
     * important if we're going to synchronize all slices on world
     * coordinates.
     */
    var header = {};
    var SIZE = 256;
    var order = ["xspace", "yspace", "zspace"];
    header.order = order;

    for (var i = 0; i < order.length; i++) {
      header[order[i]] = {};
      header[order[i]].step = 1;
      header[order[i]].start = -SIZE / 2;
      header[order[i]].direction_cosines = [0, 0, 0];
      header[order[i]].direction_cosines[i] = 1;
      header[order[i]].space_length = SIZE;
    }
    /* Use this header to create the volume object for the
     * overlay. This will set the transform and populate
     * essential member functions.
     */
    var overlay_volume = VolumeViewer.createVolume(header, []);

    overlay_volume.type = "overlay"; // Set the type.

    // Follow each layer's playback unless the caller selects a common frame.
    overlay_volume.current_time = undefined;
    function layerFrame(volume, time) {
      if (!volume.header.time) return 0;
      if (time === undefined) time = volume.current_time;
      return Math.max(0, Math.min(time, volume.header.time.space_length - 1));
    }

    /* Create the three special fields the overlay contains - the base
     * size of its voxel dimensions, the list of overlaid volumes and
     * the blend ratios to apply to those volumes.
     */
    overlay_volume.size = SIZE;
    overlay_volume.volumes = [];
    overlay_volume.blend_ratios = [];

    overlay_volume.saveOriginAndTransform(header);

    // Snapshot the plane and frames at slice creation. A later cursor or
    // playback update must not change an already requested image.
    overlay_volume.slice = function(axis, slice_num, time) {
      slice_num = slice_num === undefined ? this.position[axis] : slice_num;
      time = time === undefined ? this.current_time : time;

      var centre = { x: 0, y: 0, z: 0 };
      centre[axis[0]] = header[axis].start + slice_num * header[axis].step;
      var frames = [];
      var slices = this.volumes.map(function(volume) {
        // Keep the native layer slices for callers. For an oblique layer
        // this gives the native slice through the centre of the plane.
        var voxel = volume.worldToVoxel(centre.x, centre.y, centre.z);
        var index = [voxel.i, voxel.j, voxel.k][volume.header.order.indexOf(axis)];
        var space = volume.header[axis];
        var frame = layerFrame(volume, time);
        frames.push(frame);
        return volume.slice(axis, space.step < 0 ? space.space_length - 1 - index : index, frame);
      });

      return {
        axis: axis,
        position: centre[axis[0]],
        height_space: header[axis].height_space,
        width_space: header[axis].width_space,
        slices: slices,
        frames: frames
      };
    };

    function sample(volume, world, frame) {
      var voxel = volume.worldToVoxel(world.x, world.y, world.z);
      return volume.getIntensityValue(voxel.i, voxel.j, voxel.k, frame);
    }

    overlay_volume.getSliceImage = function(slice, zoom, contrast, brightness) {
      zoom = zoom || 1;
      var size = Math.max(1, Math.round(this.size * zoom));
      var horizontal = slice.width_space.name[0];
      var vertical = slice.height_space.name[0];
      var world = { x: 0, y: 0, z: 0 };
      world[slice.axis[0]] = slice.position;

      var images = this.volumes.map(function(volume, i) {
        if (!volume.color_map) {
          var message = "No color map set for this volume. Cannot render slice.";
          if (overlay_volume.triggerEvent) overlay_volume.triggerEvent("error", { message: message });
          throw new Error(message);
        }

        // Round only the final voxel. Stepping from a rounded corner shifts
        // every boundary on grids with unequal spacing or oblique axes.
        var data = new volume.data.constructor(size * size);
        var index = 0;
        for (var row = 0; row < size; row++) {
          world[vertical] = (size / 2 - row) / zoom;
          for (var col = 0; col < size; col++) {
            world[horizontal] = (col - size / 2) / zoom;
            data[index++] = sample(volume, world, slice.frames[i]);
          }
        }

        var image = image_creation_context.createImageData(size, size);
        volume.color_map.mapColors(data, {
          min: volume.intensity_min,
          max: volume.intensity_max,
          contrast: contrast,
          brightness: brightness,
          destination: image.data
        });
        return image;
      });
      return blendImages(images, this.blend_ratios, image_creation_context.createImageData(size, size));
    };

    /* Override the getIntensityValue function. The intensity of
     * the overlaid image is defined as the mean of the individual
     * volume intensities, weighted by the blend values.
     */
    overlay_volume.getIntensityValue = function(i, j, k, time) {
      var vc = overlay_volume.getVoxelCoords();
      i = i === undefined ? vc.i : i;
      j = j === undefined ? vc.j : j;
      k = k === undefined ? vc.k : k;
      time = time === undefined ? this.current_time : time;
      var world = overlay_volume.voxelToWorld(i, j, k);
      return this.volumes.reduce(function(intensity, volume, index) {
        return intensity + sample(volume, world, layerFrame(volume, time)) * overlay_volume.blend_ratios[index];
      }, 0);
    };

    volumes.forEach(function(volume) {
      overlay_volume.volumes.push(volume);
      overlay_volume.blend_ratios.push(1 / volumes.length);
    });

    if (BrainBrowser.utils.isFunction(callback)) {
      callback(overlay_volume);
    }
  };

  // Blend the pixels of several images using the alpha value of each
  function blendImages(images, blend_ratios, target) {
    var num_images = images.length;

    if (num_images === 1) {
      return images[0];
    }

    var target_data = target.data;
    var width = target.width;
    var height = target.height;
    var y, x;
    var i;
    var image, image_data, pixel, alpha, current;
    var row_offset;

    //This will be used to keep the position in each image of its next pixel
    var image_iter = new Uint32Array(images.length);
    var alphas = new Float32Array(blend_ratios);

    for (y = 0; y < height; y += 1) {
      row_offset = y * width;

      for (x = 0; x < width; x += 1) {
        pixel = (row_offset + x) * 4;
        alpha = 0;

        for (i = 0; i < num_images; i += 1) {
          image = images[i];

          if(y < image.height &&  x < image.width) {

            image_data = image.data;

            current = image_iter[i];

            //Red
            target_data[pixel] = target_data[pixel] * alpha +
                                  image_data[current] * alphas[i];

            //Green
            target_data[pixel + 1] = target_data[pixel + 1] * alpha +
                                      image_data[current + 1] * alphas[i];

            //Blue
            target_data[pixel + 2] = target_data[pixel + 2] * alpha +
                                      image_data[current + 2] * alphas[i];

            target_data[pixel + 3] = 255;
            alpha += alphas[i];

            image_iter[i] += 4;
          }

        }

      }
    }

    return target;

  }

}());

