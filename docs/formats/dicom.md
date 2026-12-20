# Experimental DICOM loader

The [plugin](../../src/plugins/dicom.js) adapts the [upstream DICOM work](https://github.com/aces/brainbrowser/pull/376)
for one regular stack at a time. Load the [classic Volume Viewer](../guides/classic.md#embed-a-viewer)
first, then `daikon@1.2.45/release/current/daikon-min.js` and finally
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
The host may pass local File or Blob objects, an array or a FileList as
`dicom_file`. Use `dicom_source` for an ArrayBuffer, an array of buffers or
a trusted Daikon series with parsed `images`.

```js
const loader = BrainBrowser.VolumeViewer.volume_loaders.dicom;
const controller = new AbortController();
const volume = await loader({
  dicom_file: input.files,
  maxBytes: 128 * 1024 * 1024,
  maxFiles: 1024,
  signal: controller.signal,
  selectSeries: groups => chooseInHost(groups)
});
const { i, j, k } = volume.worldToVoxel(x, y, z);
const value = volume.getIntensityValue(i, j, k);
```

The loader groups inputs by study, series, frame of reference, echo and
time point. When more than one group exists, the host's `chooseInHost`
receives a frozen array of groups, each containing zero-based input
positions. For example, `[[0, 2], [1, 3]]` lets the host select the second
group by returning `1`, synchronously or through a promise. Use the original
inputs to label choices in the host. No identifiers or filenames are sent
to the selector. An absent or invalid choice rejects with `DICOM_SERIES`.
The selected group must pass the complete geometry and pixel checks.

Grouping compares the entire ordered list of echo numbers and a single
temporal position when supplied. Two images with echo lists `1\2` and `1\3`
require a choice even if their slice locations fit one grid. Missing and
zero-length fields are equivalent. A value of zero stays distinct. The
loader rejects malformed grouping values with `DICOM_SERIES` before asking
the host to choose. See the [DICOM data dictionary](https://dicom.nema.org/medical/dicom/current/output/chtml/part06/chapter_6.html)
and [integer string encoding](https://dicom.nema.org/medical/dicom/current/output/chtml/part05/sect_6.2.html).

The plugin reads the current image's top-level tags for grouping, patient
position, scaling, padding and windowing. A prior value in an Original
Attributes Sequence cannot fill a missing current tag. For example, a
slice with only a historical position fails with `DICOM_GEOMETRY`.
This applies to raw files and borrowed Daikon images.

For Part 10 inputs the plugin also checks the original numeric strings for
echo and time, frame count, patient geometry, windowing and rescaling. A malformed slope
such as `2X` can otherwise be read as 2 and double every measurement. The
selected series must have valid values. When supplying pre-parsed images,
the host is responsible for checking the original encoding.

Call `controller.abort()` to interrupt local file reads, pending selection or
pixel conversion. The promise rejects with `AbortError` and code
`DICOM_ABORTED`. With `viewer.loadVolume`, use the description's `onError`
callback for retries. A failed load releases its slot before this callback.
Cancellation suppresses success and error callbacks and the error event.
A single synchronous Daikon parse cannot be
interrupted. Processing yields between batches of 32 inputs and after
524,288 samples when a signal is supplied.

## Coordinates and samples

Indices use zero-based column, row and slice order. Increasing slice index
follows the normal from Image Orientation (Patient). The loader sorts by
projected Image Position (Patient), independent of names and Instance Number.
The first physical slice supplies the orientation and in-plane spacing so
small rounding differences on other slices cannot make the patient transform
depend on file order. Its position becomes the world origin directly after
LPS to RAS conversion. Reconstructing the origin from projected distances
could change which sample an oblique half-voxel boundary selects.
The flat offset is `i + columns * (j + rows * k)`. Pixel Spacing supplies
row spacing first. World positions are in RAS millimetres, with both the
origin and direction vectors converted from DICOM LPS. Negative steps reverse
the displayed cursor and pixels without changing sample order. For a single
slice, spacing between slices, thickness or 1 mm sets display depth only.
The fallback applies to missing fields. A zero or malformed depth fails
with `DICOM_GEOMETRY`.

The loader masks unused bits, sign extends signed data and checks the
inclusive [pixel padding range](https://dicom.nema.org/medical/dicom/current/output/chtml/part03/sect_C.7.5.html)
before applying each slice's linear rescale once. For implicit VR, Daikon
1.2.45 reads the padding tags as signed words. The plugin recovers values
32768 through 65535 when Pixel Representation is unsigned and Bits Stored
is 16. The output stores
modality values, using Float64 for scaled or padded images. Padding is
`NaN` in classic slices and samples, transparent in rendered pixels and
excluded from the intensity range. An all-padding stack is rejected.
Keep the original files if you need the stored words.

For comparison and reslicing, pass the geometry package's factory to the
plugin. The returned single-frame sampler uses the same voxel storage.
Missing support, padding and invalid frame numbers return `null`.

```js
import { createVoxelGeometry } from "@brainbrowser/viewer/geometry";

const sampler = loader.createSampler(volume, createVoxelGeometry);
const position = { space: "worldMM", xyz: [x, y, z] };
const nearest = sampler.locate(position).nearestStoredVoxel;
const modalityValue = sampler.sample(position, 0);
```

## Typed viewer

Pass a decoded volume directly into the typed APIs after selecting one series.

```js
import { createClassicImage } from "@brainbrowser/viewer/geometry";

const image = createClassicImage(volume, { units: "mm" });
await viewer.load(image);
```

The bridge borrows the decoded modality array. It uses the plugin's
photometric interpretation and shared LINEAR window or non-padding range.
An explicit viewer window overrides that preset. Resetting the window to
null restores it. MONOCHROME1 polarity applies in both cases. A width-one
preset selects values strictly above the centre minus 0.5 before inversion.

Padding yields null for measurements. Slices render padding transparently
and volume rays skip it. An unavailable page still prevents a 3D upload.
This distinction is checked with [synthetic pixels and rays](../../test/dicom/pilot.cjs).
Keep source selection, file reads and de-identification policy in the host.

## Display

When every slice has the same first [LINEAR window](https://dicom.nema.org/medical/dicom/current/output/chtml/part03/sect_C.11.2.html),
it sets `volume.intensity_min` and `volume.intensity_max`. Additional pairs
may differ. Unpaired centres and widths or an invalid pair fail with
`DICOM_PIXELS`. A width of one
acts as a threshold at the centre minus 0.5, including fractional centres.
When the first window is absent or differs across
slices, the display uses the full non-padding range. The initial preset
and polarity are available as `volume.dicom.window` and
`volume.dicom.photometric`. `volume.displayValue(modalityValue)` returns a
normalized level from 0 to 1 or `null` for padding. MONOCHROME1 reverses
these levels before colour mapping. The sampler always returns the
quantitative value regardless of window or polarity.

The classic viewer uses the absolute pixel spacing for raster dimensions.
Reflected and positive axes with the same spacing produce equally sized
images. At native zoom even a fractional spacing such as 0.72 mm preserves
the last sample. Load the plugin with the matching classic viewer build.

## Scope and limits

- Use Part 10 files with uncompressed implicit or explicit VR little endian
  and classic single-frame MONOCHROME1 or MONOCHROME2 biped images. Require
  consistent polarity, 8 or 16 bits allocated, right-aligned samples and
  complete patient geometry.
- Inconsistent orientation, repeated positions, tilt, irregular spacing and
  disagreement with Spacing Between Slices are rejected. Uniformly missing
  slices can still look regular without declared spacing.
- The transfer syntax is checked before parsing to exclude compressed
  datasets. Colour, enhanced and multi-frame images, mosaics, nonlinear
  windows and modality, VOI or presentation LUT sequences are unsupported.
- Defaults are 4,096 files and 512 MiB. The byte limit applies separately to
  total input, decoded storage and individual display buffers. The loader
  checks total input before sequential reads and holds parsed inputs through
  selection. Host-parsed images bypass file syntax and input byte checks.
  Parser overhead, cached slices and browser copies can increase peak memory.

## Privacy and verification

The plugin returns fixed error messages and codes, omits identifiers
and private tags from sampler and volume metadata, and rejects verbose
Daikon parsing. Use trusted inputs. The plugin does not de-identify files.
Burned-in text can remain visible in slices, screenshots and exported
pixels. Keep file access, identifiers and decisions about sharing in the
host application.

The default [browser tests](../../test/dicom/pilot.cjs) use two tiny
[pydicom-generated files](../../test/dicom/generate.py) with invented
identifier sentinels. They check both VR encodings, sampled and rendered
values, cancellation, memory limits and disclosure through console messages,
events, errors and exported metadata. The [landmark tests](../../test/dicom/verify.cjs)
and [original comparison](../../test/dicom/README.md) cover the spatial
regressions.

An [opt-in scanner check](../../test/dicom/scanner/README.md) compares four
physical phantom series with SimpleITK and GDCM. It checks 16,842,752
samples and displayed pixels, 676 physical probes and 83 slice origins.
Two axial acquisitions cover Siemens MRI, GE CT, reversed instance ordering
and CT padding. An oblique coronal MRI and a sagittal MRI add reversed
slice axes and a swap of the two in-plane axes. These latter series are
single-frame exports. They do not exercise multi-frame decoding.
Clinical and wider scanner validation remain open.
