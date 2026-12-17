# Compare mounted slice viewers

[Paired benchmark](../../test/benchmark-baseline.mjs) · [Protocol](../design/acceptance.md#testing-and-benchmarking) · [Lifecycle and GPU measurements](benchmark-viewer.md) · [Remote loading](benchmark-remote.md)

Measure the first usable axial slice and the first linked pick on the same
desktop browser. Each pair uses the
[pinned 2.5.6 bundle](https://github.com/aces/brainbrowser/blob/671e08bf3581ed72bcf68114ee867dde4fe713c4/build/brainbrowser-2.5.6/brainbrowser.volume-viewer.min.js)
and the local TypeScript build. The harness verifies the historical script's
SHA-256 before running it. It reads the Git object directly and leaves the
checkout in place.

## Run

Use a full checkout containing the pinned commit. Follow the
[setup instructions](../../README.md), then run these commands from the
repository root. Keep the machine idle and run one browser at a time.

```sh
npm run browsers -- chromium webkit
npm run build:viewer --prefix test
node test/benchmark-baseline.mjs --browser chromium > build/viewer/baseline-chromium.json
node test/benchmark-baseline.mjs --browser webkit > build/viewer/baseline-webkit.json
```

Keep the raw JSON with the tested build. Check the exit code and
`failures` before interpreting a report. The checkout revision identifies
the source tree at launch. Confirm that the listed module hashes match the
compiled files you intended to test. The candidate hash covers the sorted
list of module paths and digests actually served to the page.

## Fixture and interaction

The [fixture writer](../../test/nifti1-fixture.js) creates a 32 × 40 × 24 × 8
little-endian int16 NIfTI-1 in memory. Unit voxel steps and an sform
translation of (100, −10, −15) mm put stored voxel (8, 10, 12) at
(108, 0, −3) mm. Its intensity is `9200 + 100*t`. Other values follow
`(x + 13*y + 59*z + 1501*t) % 18000 - 10000`. The benchmark uses frame zero.

Both viewers mount three 512 px panels at device scale 1 on a 1600 × 900
viewport. The longest side of each image spans 448 px. The common axial and
coronal views show increasing X to the right. Both use a grayscale window
of −10,000 to 10,000 and hide the cursor. Classic loads a 256-entry map from
an intercepted URL and uses a transparent cursor. The typed viewer includes
its map and adds orientation labels. Sagittal conventions differ, so the
pixel comparisons use the two matching planes.

1. Read the axial landmark from the mounted canvas. Expect RGBA
   (245, 245, 245, 255). The coronal landmark must still be absent.
2. Send a trusted Playwright mouse click to the same axial pixel. The
   quarter-voxel offset lies inside both classic's rounded grid and the
   typed viewer's voxel cell. Verify the actual selection, frame, value
   and position. For this header the classic tuple uses Z, Y, X order.
3. Read the newly visible coronal landmark at its analytical projection.
   A missing pixel or incorrect selection fails the run.

A separate correctness check reverses the X step. The expected position
is then (92, 0, −3) mm. The pinned viewer displays the marker but returns
stored voxel (9, 10, 12), world (91, 0, −3) mm and intensity −9153.
The harness requires this exact historical result, records it as unsupported
and checks the typed viewer against the correct sample. Neither row
contributes to the timing summaries.

## Read the measurements

Playwright intercepts page requests locally. Data bytes and imported scripts
are ready before timing starts. Each observation starts in a fresh page and
browser context because the pinned viewer has no disposal API. The harness
closes every page. It records typed disposal separately. The first pair
(`cold`) and second pair (`warmup`) are separate from the 20 measured pairs.
The browser process stays open. Pair order alternates, ten runs per order.

| Millisecond field | Start | Stop |
| --- | --- | --- |
| `mount` | Viewer construction | Instance ready |
| `prepared` | Viewer construction | Map ready and classic render loop started |
| `ready` | In-memory load request | Classic load callback or typed promise |
| `usable` | In-memory load request | First animation-frame readback with the correct axial pixel |
| `mountToUsable` | Viewer construction | Same verified pixel, including map setup |
| `pick` | Mouse down in the page | Selection read after classic mouse down or typed click |
| `pickLinked` | Mouse down in the page | First animation-frame readback with the correct linked pixel |

The intervals overlap. The two viewers update selection and repaint at
different points in event dispatch. Compare `mountToUsable` and `pickLinked`
first. Callback times alone can miss work deferred to a later frame.
A zero duration can reflect timer resolution. Canvas readback includes
synchronization costs. Physical display latency remains unmeasured.

`summaryMS` includes the median and nearest-rank p95 per implementation and
for each candidate-minus-classic paired difference. A negative difference
means the candidate took less time for that measure. Repeat runs on matching
hardware and compare raw pairs before setting any threshold. This small
in-memory case establishes no network, GPU volume or large-series budget.
