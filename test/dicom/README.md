# D1 · DICOM candidate evaluation

This record describes the upstream candidates. The [fork plugin](../../docs/formats/dicom.md)
and its [regression tests](verify.cjs) address the ordering and geometry findings.
The upstream dev Daikon script matches the unminified browser distribution of
`daikon@1.2.45` byte for byte (SHA-256
`bbb6e463ec732be81878fa9f38082606f85984aec9bf8d16a113816c1d3e6c02`).

**Recommendation.** Retain the upstream work as an experimental loader. Correct the sagittal buffer layout and preserve the patient transform before enabling linked navigation or overlays. Quantitative use also needs an explicit distinction between stored and rescaled values.

The [source review](review.md) complements this browser experiment. Both [dev at a2c5e9e](https://github.com/aces/brainbrowser/tree/a2c5e9e0e1741061f2262938bc6c8a7677f71d2c) and [PR #376 at 46dfaeb](https://github.com/aces/brainbrowser/tree/46dfaeb406dd1b6fc7810c160ce8dfd7ad0b191d) produced the same findings. Their DICOM loader is identical. The Daikon bundles match after removing the PR's 36-line banner and trailing whitespace.

## Method and findings

The [generator](phantom.cjs) writes small Explicit VR Little Endian, signed 16-bit, MONOCHROME2 Part 10 fixtures in memory. These test selected tags, not full CT conformance. Each regular series contains 5 columns, 7 rows and 3 slices supplied in order 2, 0, 1. The stored value is 1000 + 100 × slice + 10 × row + column. Column, row and slice increments are 2, 3 and 4 mm. The first image position is (10, 20, 30) in LPS. Each input goes through the actual local File or File array path. The script reads the resulting volume without rendering.

| Case | Headless Chromium 151.0.7922.34 observations |
| --- | --- |
| Single axial slice | All 35 expected values. The landmark 1021 was at (2, 3, 0) mm in the viewer. |
| Shuffled axial stack | All 105 values matched the expected array. The first samples per slice were 1064, 1164 and 1264. The same landmark moved to (2, 3, −4) mm. |
| Reverse Instance Numbers | All 105 values still matched the expected spatial order. |
| Signed negative samples | Starting at −1000, all 105 samples matched. |
| Slope 2, intercept −7 | All 105 samples returned stored values. The raw landmark 1021 remained 1021 instead of the rescaled 2035. |
| Sagittal stack | 52 of 105 samples were zero despite every input being nonzero. Only 53 distinct nonzero values remained. |
| Two single-slice series in either order | Only one series was returned. Reversing the input switched the first sampled value from 1064 to 2064 in this run. The first completed read can determine the chosen series. |

The axial landmark at column 1, row 2, slice 0 should remain at LPS (12, 26, 30), equivalent to RAS (−12, −26, 30), regardless of slice count. The candidate instead centres each volume on zero and resets direction cosines. A successful coordinate round trip inside that centred frame cannot establish patient-space correctness.

**Effect of the shared coordinate fix.** Sagittal header order was Y, Z, X. The original inverse failed for 102 of 105 points. Substituting only [the corrected minc.js](https://github.com/dlq/brainbrowser/blob/eedbf1cf03cdb43d74588839145b0f44c5165b97/src/brainbrowser/volume-viewer/volume-loaders/minc.js) reduced this to zero failures on both candidates. The missing samples persisted. With strides (1, 3, 15), the candidate writes to indices at most 4 + 3 × 6 + 15 × 2 = 52. The intended buffer has 105 entries. This separate indexing error needs its own fix.

## Isolating buffer indexing from geometry

In a temporary copy of PR #376, change only the three offsets in the target index expression in `createDicomData`. Keep the original file ordering, flips, metadata, scaling and normalization. Repeat with and without the shared inverse fix.

```js
var targetIndex =
  x_idx * header[header.order[0]].offset +
  y_idx * header[header.order[1]].offset +
  z_idx * header[header.order[2]].offset;
```

| Sagittal variant | Missing raw values | Zero slots | Inverse failures | Wrong values at expected indices |
| --- | ---: | ---: | ---: | ---: |
| PR baseline | 52 | 52 | 102 | 105 |
| Inverse only | 52 | 52 | 0 | 105 |
| Offsets only | 0 | 0 | 102 | 100 |
| Both | 0 | 0 | 0 | 100 |

The offset change recovered the complete set of 105 raw values, but the original axis flips and slice direction still placed 100 at incorrect indices. In a positive Y, Z, X frame, header indices (i, j, k) correspond to stored column 4−i, row j and slice 2−k. The expected value is 1000 + 100 × (2−k) + 10 × j + (4−i). The landmark 1021 appeared at (−4, 2, 3) mm instead of RAS (−10, −22, 36). Adding slope 2 and intercept −7 retained the same raw landmark and all 105 values differed from the expected modality values. The indexing experiment is diagnostic only.

## Comparison record

The [compact results](observations.json) cover nine synthetic inputs for each of six runs. Each entry records the digest of the scripts evaluated, plus axial and sagittal error counts. Each count array follows the top-level case order. Null means the check did not apply. The two baseline result sets agreed, as did both runs with the inverse fix. Mixed-series ordering may vary between runs because reads complete asynchronously.

## Sampled decoder memory

On macOS arm64 with Node 24.24.0, Playwright 1.66.0 and headless Chromium
160.0.8195.19, we ran all nine inputs once per candidate with memory sampling
and once without. The script hashes matched the original [observations](observations.json).
The input bytes matched the [original generator](https://github.com/dlq/brainbrowser/tree/226c769/test/dicom)
in file order. A single slice used 878 input bytes and 70 output voxel
bytes. Each shuffled stack used 2,634 input bytes and 210 output bytes.

| Revision and input | V8 heap baseline → sampled peak (bytes) | Backing storage baseline → sampled peak (bytes) |
| --- | ---: | ---: |
| dev single | 5,891,280 → 6,603,932 | 3,763,939 → 3,789,480 |
| PR single | 5,895,248 → 6,608,012 | 3,767,793 → 3,793,334 |
| dev axial | 5,966,276 → 6,769,332 | 3,769,795 → 3,846,414 |
| PR axial | 5,970,244 → 6,773,412 | 3,773,649 → 3,850,268 |
| dev sagittal | 5,966,260 → 6,769,240 | 3,769,795 → 3,846,414 |
| PR sagittal | 5,970,228 → 6,773,320 | 3,773,649 → 3,850,268 |

`--memory` loads the scripts in a fresh page per case and requests garbage
collection before creating the files. Chromium pauses at loader entry
with the files ready (baseline), each Daikon parse, output allocation,
coordinate normalization and the completion callback before voxel checks.
The probe records `Runtime.getHeapUsage` at each pause and takes separate
maxima for used JavaScript heap and backing storage for ArrayBuffers and
external strings. Each input digest covers the concatenated files.

These isolate-wide counts include browser harness and debugger overhead.
They can miss transient peaks between pauses and exclude process-wide
native memory. They cannot establish a safe file count or a memory
advantage for either revision. Both still lost 52 sagittal samples,
failed 102 inverse checks and returned 105 incorrect values on the scaled
axial stack, with and without sampling.

## Reproduction

Use Node 24 and the locked Playwright and Chromium from the [test guide](../README.md). The original Chromium 151 run used Playwright 1.62.1. Run from the fork root with the two candidate commits and the fork fix available locally. If needed, fetch the candidate refs with `git fetch upstream dev refs/pull/376/head` and verify the pinned revisions below before testing. Only source code is extracted. The script executes the selected browser sources, so use reviewed revisions. No patient files, DICOM servers or installed DICOM libraries are involved.

```sh
set -e
out=$(mktemp -d)
git show eedbf1cf03cdb43d74588839145b0f44c5165b97:src/brainbrowser/volume-viewer/volume-loaders/minc.js > "$out/fixed.js"
for ref in a2c5e9e0e1741061f2262938bc6c8a7677f71d2c 46dfaeb406dd1b6fc7810c160ce8dfd7ad0b191d
do
  mkdir "$out/$ref"
  git archive "$ref" src/brainbrowser | tar -x -C "$out/$ref"
  node test/dicom/evaluate.cjs "$out/$ref/src/brainbrowser"
  node test/dicom/evaluate.cjs "$out/$ref/src/brainbrowser" --memory > "$out/$ref-memory.json"
  node test/dicom/evaluate.cjs "$out/$ref/src/brainbrowser" "$out/fixed.js"
done
```

For the offset experiment repeat the two Node commands without memory sampling with `--header-strides` appended. This substitutes only the three offset terms in the evaluated script in memory and fails if the expected expressions are absent or duplicated. The default path runs the unmodified candidate.

The [probe](evaluate.cjs) emits JSON including a SHA-256 of the concatenated script contents, header-order dimensions, first samples, distinct counts, zero counts and inverse mismatches. The landmark field appears when raw 1021 was found. The `missingStored` count compares the set of raw input values with the returned samples. The `valueErrors` count compares each axial or sagittal position to its expected quantitative value. A successful exit means the probe ran. Known discrepancies remain visible in the results. This is a characterization tool outside the passing default suite.

Unmeasured cases include real folder pickers, URL loading, compressed transfer syntaxes, oblique images, multi-frame inputs, display orientation, malformed input handling and resource ceilings.
