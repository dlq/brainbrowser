# DICOM source review

**Keep the loader experimental.** Patient-space navigation and quantitative readouts need independent validation before a host can safely rely on them. This review covers the code in [dev at a2c5e9e][dev] and [PR #376 at 46dfaeb][pr]. It describes what the code does and what to verify, separate from browser results.

## Integration decisions

1. **Keep patient geometry separate from display centering.** Every normal load ends with [normalization][normalize] that replaces the starts, direction cosines and signed steps with a centred, axis-aligned grid. A correct inverse can still return a plausible answer in this artificial space. Removing normalization alone leaves [position and direction handling][directions] to repair. Derive the stored-to-patient transform from the original slices, retain its coordinate frame and reserve centering for the camera. With incomplete geometry, expose index-only navigation.
2. **Preserve sample order.** The [axis choice][axes] depends mainly on the slice axis. [Copying][copy] always puts column, row and slice into X, Y and Z offsets, even for a sagittal or coronal grid. Reversing the slice loop uses the same reversed index on both sides. For a sagittal stack with 5 columns, 7 rows and 3 slices, the resulting strides are (1, 3, 15). The largest written offset is 4 + 3 × 6 + 15 × 2 = 52. Only 53 destinations can hold 105 samples. Preserve file-order samples with explicit strides, or apply one tested permutation to both samples and geometry. Check all voxels of unequal-sized, non-axial stacks for lost or duplicated samples.
3. **Make series selection deterministic.** The [directory][directory] and [file][files] paths filter on the first parsed image's [composite ID][series]. Completion order can decide which stack survives. Group by study, series, frame of reference and compatible geometry. Return candidates for explicit selection. Test delayed reads, mixed echoes, localizers, duplicate or missing slices, and repeated positions over time. An [absolute median step][step] cannot by itself validate a regular stack.
4. **Bound the first supported format.** Start with explicitly supported uncompressed, single-frame monochrome inputs. The loader uses [one slice per image object][dims] and [reads a raw tag buffer][copy]. Daikon's [decompression path][decode] is separate. Reject unsupported transfer syntaxes, enhanced multi-frame objects, mosaics and colour layouts before allocating or sampling. Require an independent reference case for each additional codec. A decoder present in the bundle does not establish working support.
5. **Separate stored, modality and display values.** [Datatype selection][dtype] considers allocation and signedness. The copy path has no explicit handling of byte order, view bounds, Bits Stored, padding, modality LUT or rescale. Compare signed 12-in-16 samples, changing per-slice slope/intercept and MONOCHROME1 display polarity with an independent reference. Preserve raw values and apply modality scaling exactly once. See [DICOM image pixels][pixel] and [modality transforms][lut].

## Geometry oracle for tests

For each conventional biped frame, use zero-based column `i` and row `j`. Let `X` and `Y` be the first and second direction vectors of Image Orientation (Patient), and `S` the frame's Image Position (Patient). For Pixel Spacing `[dr, dc]`, evaluate `LPS = S + i·dc·X + j·dr·Y` in millimetres. For an RAS consumer negate the first two components, including the translation. Compare with known landmarks in each frame, independently of the viewer. Sort parallel slices by the projection of `S` onto `X × Y`, validate adjacent displacement vectors and report unsupported irregular geometry. Slice thickness alone does not determine centre spacing. See [DICOM PS3.3 §C.7.6.2][plane].

## Embedding and release gates

- **Bound memory and work.** The loader starts all reads together, holds parsed images, then [allocates a second dense buffer][allocate]. Use a host-supplied manifest or files, bounded concurrent reads, checked input and decoded sizes, an abort signal and one completion or error. Test partial failures, unmount during decode and peak memory on low-memory devices.
- **Respect host permissions.** [HEAD plus HTML listing discovery][discovery] assumes an index page and selected filename extensions. Keep this in a demo adapter. Support explicit inputs in offline webviews without directory APIs. Test restrictive content security policy, local workers and a multiple-file picker on mobile.
- **Limit disclosure.** Current error paths include [file names][files] and [URLs][url]. Return structured error codes without paths, query strings or DICOM metadata. Exercise synthetic identifiers through logs, events and export. Burned-in text is a separate pixel risk under [DICOM PS3.15 §E.3][privacy]. The [demo][demo] credits Papaya. Verify provenance, permission and de-identification before distributing samples.
- **Verify the dependency.** The [PR's Daikon notice][notice] says the exact upstream version is unknown. Removing those 36 introductory lines and trimming trailing whitespace yields identical source to dev. Preserve notices, establish a reproducible upstream version, inventory embedded codecs and test a lazy optional import before distribution.

[dev]: https://github.com/aces/brainbrowser/blob/a2c5e9e0e1741061f2262938bc6c8a7677f71d2c/src/brainbrowser/volume-viewer/volume-loaders/dicom.js
[pr]: https://github.com/aces/brainbrowser/blob/46dfaeb406dd1b6fc7810c160ce8dfd7ad0b191d/src/brainbrowser/volume-viewer/volume-loaders/dicom.js
[series]: https://github.com/aces/brainbrowser/blob/46dfaeb406dd1b6fc7810c160ce8dfd7ad0b191d/src/brainbrowser/lib/daikon.js#L19279-L19316
[decode]: https://github.com/aces/brainbrowser/blob/46dfaeb406dd1b6fc7810c160ce8dfd7ad0b191d/src/brainbrowser/lib/daikon.js#L19459-L19484
[notice]: https://github.com/aces/brainbrowser/blob/46dfaeb406dd1b6fc7810c160ce8dfd7ad0b191d/src/brainbrowser/lib/daikon.js#L1-L36
[demo]: https://github.com/aces/brainbrowser/blob/a2c5e9e0e1741061f2262938bc6c8a7677f71d2c/examples/volume-viewer-demo.js#L27-L29
[plane]: https://dicom.nema.org/medical/dicom/current/output/chtml/part03/sect_C.7.6.2.html
[pixel]: https://dicom.nema.org/medical/dicom/current/output/chtml/part03/sect_C.7.6.3.html
[lut]: https://dicom.nema.org/medical/dicom/current/output/chtml/part03/sect_C.11.html
[privacy]: https://dicom.nema.org/medical/dicom/current/output/chtml/part15/sect_E.3.html
[normalize]: https://github.com/aces/brainbrowser/blob/46dfaeb406dd1b6fc7810c160ce8dfd7ad0b191d/src/brainbrowser/volume-viewer/volume-loaders/dicom.js#L840-L882
[directions]: https://github.com/aces/brainbrowser/blob/46dfaeb406dd1b6fc7810c160ce8dfd7ad0b191d/src/brainbrowser/volume-viewer/volume-loaders/dicom.js#L609-L671
[axes]: https://github.com/aces/brainbrowser/blob/46dfaeb406dd1b6fc7810c160ce8dfd7ad0b191d/src/brainbrowser/volume-viewer/volume-loaders/dicom.js#L377-L396
[copy]: https://github.com/aces/brainbrowser/blob/46dfaeb406dd1b6fc7810c160ce8dfd7ad0b191d/src/brainbrowser/volume-viewer/volume-loaders/dicom.js#L739-L806
[directory]: https://github.com/aces/brainbrowser/blob/46dfaeb406dd1b6fc7810c160ce8dfd7ad0b191d/src/brainbrowser/volume-viewer/volume-loaders/dicom.js#L44-L89
[files]: https://github.com/aces/brainbrowser/blob/46dfaeb406dd1b6fc7810c160ce8dfd7ad0b191d/src/brainbrowser/volume-viewer/volume-loaders/dicom.js#L145-L187
[step]: https://github.com/aces/brainbrowser/blob/46dfaeb406dd1b6fc7810c160ce8dfd7ad0b191d/src/brainbrowser/volume-viewer/volume-loaders/dicom.js#L526-L560
[dims]: https://github.com/aces/brainbrowser/blob/46dfaeb406dd1b6fc7810c160ce8dfd7ad0b191d/src/brainbrowser/volume-viewer/volume-loaders/dicom.js#L480-L517
[dtype]: https://github.com/aces/brainbrowser/blob/46dfaeb406dd1b6fc7810c160ce8dfd7ad0b191d/src/brainbrowser/volume-viewer/volume-loaders/dicom.js#L314-L343
[allocate]: https://github.com/aces/brainbrowser/blob/46dfaeb406dd1b6fc7810c160ce8dfd7ad0b191d/src/brainbrowser/volume-viewer/volume-loaders/dicom.js#L684-L720
[discovery]: https://github.com/aces/brainbrowser/blob/46dfaeb406dd1b6fc7810c160ce8dfd7ad0b191d/src/brainbrowser/volume-viewer/volume-loaders/dicom.js#L234-L267
[url]: https://github.com/aces/brainbrowser/blob/46dfaeb406dd1b6fc7810c160ce8dfd7ad0b191d/src/brainbrowser/volume-viewer/volume-loaders/dicom.js#L104-L136
