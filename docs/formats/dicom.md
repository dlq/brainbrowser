# Experimental DICOM loader

The [plugin](../../src/plugins/dicom.js) adapts the [upstream DICOM work](https://github.com/aces/brainbrowser/pull/376)
for one regular stack at a time. Serve the volume viewer, the standalone browser
script from `daikon@1.2.45/release/current/daikon-min.js`, then
`src/plugins/dicom.js` as classic scripts. The test install pins Daikon.
The plugin and Daikon are optional and stay outside the viewer bundle.

With the viewer's default colour map loaded, pass the selected files directly.

```js
viewer.loadVolume({ type: "dicom", dicom_file: input.files }, volume => {
  console.log(volume.voxelToWorld(0, 0, 0));
});
```

The viewer reports errors through the BrainBrowser error event. To handle
rejections directly or inspect the data without panels, use the loader alone.

```js
const volume = await BrainBrowser.VolumeViewer.volume_loaders.dicom({
  dicom_file: input.files,
  maxBytes: 128 * 1024 * 1024
});
const { i, j, k } = volume.worldToVoxel(x, y, z);
const value = volume.getIntensityValue(i, j, k);
```

## Coordinates and samples

Indices use zero-based column, row and slice order. Increasing slice index
follows the normal from Image Orientation (Patient). The loader sorts by
projected Image Position (Patient), independent of names and Instance Number.
The flat offset is `i + columns * (j + rows * k)`. Pixel Spacing supplies
row spacing first. World positions are in RAS millimetres, with both the
origin and direction vectors converted from DICOM LPS. Negative steps reverse
the displayed cursor and pixels without changing sample order. For a single
slice, spacing between slices, thickness or 1 mm sets display depth only.

The loader masks unused bits, sign extends signed data and applies each
slice's linear rescale once. The output contains modality values, with
Float64 storage when scaled. It does not retain a second raw buffer.

## Scope and limits

- Supply local File or Blob objects, an array or a FileList via `dicom_file`.
  Use `dicom_source` for an ArrayBuffer, an array of buffers or a trusted
  Daikon series with parsed `images`. The host selects the series.
- Use single-frame, little-endian uncompressed MONOCHROME2 biped images
  with 8 or 16 bits allocated, right-aligned samples and complete patient
  geometry. Mixed study, series, frame of reference, echo or time point,
  inconsistent orientation, repeated positions, tilt and irregular spacing
  are rejected. A uniformly subsampled stack can still look regular.
- Compressed images, colour, modality LUTs and multi-frame acquisitions are
  outside scope. There is no padding mask, window preset or de-identification.
- The default 512 MiB limit applies separately to total file bytes and output
  allocation. Reads are sequential. Parsed input bypasses the input budget.
  The limit excludes parser overhead and browser copies. Use trusted test
  data while parser review, resource isolation and broader validation remain open.

Run the [browser tests](../../test/README.md) for synthetic fixtures with known
intensities and absolute positions. The [original comparison](../../test/dicom/README.md)
records the previous failure modes. Validation so far uses generated data only.
