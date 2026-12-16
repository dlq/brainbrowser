# What the experiments establish

[Assessment](README.md) · 16 December 2026 · synthetic data only

## Inputs and method

The read-only [reference tree](https://github.com/dlq/bids-explorer/tree/6f050996f27edf9092c93c5e128dd1a4db0244a9) matched the requested revision. Starting material included the [parity study](https://github.com/dlq/bids-explorer/blob/6f050996f27edf9092c93c5e128dd1a4db0244a9/docs/BRAINBROWSER_PARITY.md), [original report](https://github.com/dlq/bids-explorer/blob/6f050996f27edf9092c93c5e128dd1a4db0244a9/docs/evidence/brainbrowser/REPORT.md), [issue 47](https://github.com/dlq/bids-explorer/issues/47), RESEARCH.md, PLANS.md, docs/EXPLORER_REFERENCE.md and prototype/README.md. The web prototype uses a same-origin iframe, a port and complete bounded input. The extension adds progressive delivery, richer display controls and cutaway. The research issue tracks further host work.

Reproduction environment was macOS, Node 24.24.0 and Playwright headless Chromium 151.0.7922.34 with software WebGL enabled. Temporary browser routes served local TypeScript transpiled in memory, installed NiiVue 0.69.0 ESM and the checked-in BrainBrowser volume bundle at 671e08b. Its SHA-256 was `90dda74896009eb61db0b2aa333117066d4ef637e6eb411e081bb5b9241c17b8`. No build or writes in the reference tree. This was a targeted experiment, separate from the prototype's full browser-smoke.mjs.

| Reference files relative to the pinned tree | Role |
| --- | --- |
| prototype/web/brainbrowser.ts and niivue.ts | Fresh adapter instances, grayscale via synthetic file input in BrainBrowser, row layout in NiiVue |
| src/webview/niivueNavigation.ts and viewerState.ts | RAS dimensions and affine, coordinate commands, one-based playback state, zero-based renderer calls |
| prototype/web/viewer.ts, prototype/browser-smoke.mjs and src/webview/voxelSignal.ts | Position form, SVG plot and marker checks, timing and capped sampling |
| src/webview/niftiClient.ts and niftiStream.ts | Native controls, cutaway, screenshot and replacement reference, decoded stream used below |
| src/test/viewerFixture.ts | Known-value asymmetric fixture |

## Numeric comparison

1. Generate fresh viewerFixture(8) for each adapter and case. Use 32 × 40 × 24 little-endian int16, offset 352, translation (−32, −50, −36) mm. Change sform entries at bytes 280, 284, 296, 300 to the first two rows of the indicated XY transform. Z remains 3k.
2. Select zero-based frame 3 and adapter XYZ (9,17,8). Read coordinates and sample all eight frames. Within the fixture ellipsoid the oracle is 20 + i + 2j + 3k + 4t in **stored** coordinates. Outside it the oracle is zero.
3. Independently invert each signed permutation. For reflection the RAS X index maps to 31−X. For the rotated case stored (i,j,k) = (Y,39−X,Z). The legacy adapter reorders by axis name without the reversal. Evaluate the affine and formula separately.

| XY transform | Adapter | Stored i,j,k | Observed mm | Frame 3 | Observed signal, frames 0–7 |
| --- | --- | --- | --- | --- | --- |
| 2i, 2.5j | Both | 9,17,8 | −14,−7.5,−12 | 99 | 87,91,95,99,103,107,111,115 |
| −2i, 2.5j | BrainBrowser | 9,17,8 | −50,−7.5,−12 | 99 | 87,91,95,99,103,107,111,115 |
| −2i, 2.5j | NiiVue | 22,17,8 | −76,−7.5,−12 | 112 | 100,104,108,112,116,120,124,128 |
| −2.5j, 2i | BrainBrowser | 17,9,8 | −54.5,−16,−12 | 91 | 79,83,87,91,95,99,103,107 |
| −2.5j, 2i | NiiVue | 17,30,8 | −107,−16,−12 | 133 | 121,125,129,133,137,141,145,149 |

All samples match the respective stored coordinates. For reflected world point (−50,−7.5,−12), physicalToVoxel yielded (9,17,8) and (22,17,8) respectively, both sampling 99. This localizes a convention discrepancy. No conclusion about left/right pixel correctness follows.

**Independent check.** Open [coordinates.html](coordinates.html) from this checkout. Expect six PASS lines. It generates a different 5 × 7 × 4 × 4 phantom with values 1000t + 100k + 10j + i and translation (10,20,30). It uses the direct loader and no reference code. The two sets of expectations explicitly test legacy axis ordering and hand-calculated RAS remapping. All six passed in Chromium. The manual mappings are examples for these transforms only.

## Interaction and streaming checks

- The BrainBrowser adapter created three canvases. Advancing a controlled 5 fps clock through seven ticks selected renderer indices 1 through 7. In a separate real-time run, post the fixture with backend BrainBrowser and a MessageChannel to the prototype viewer page. The isolated harness supplied the same 64 MiB provider constant. Submit (0,17,8), then (9,17,8). The displayed value changed from 0 to 87 and the eight-point SVG changed from flat to rising. After Play at 2 fps, the 1.2 s observation showed 3/8, value 95 and marker x ≈ 130.71 on a 5–445 scale. This tests position-driven plot updates, not pointer picking or sustained throughput.
- Feed readNiftiStream exactly 61,792 decoded bytes (352 + 61,440). Withhold the remainder. In its callback open the preview, select (9,17,8), wait two animation callbacks and inspect one frame, three canvases and value 87. Only then enqueue the tail and close. The resulting 491,872 bytes opened in a fresh iframe. Manually restoring the position and selecting index 7 produced 115 across eight available frames. This proves buffer compatibility. Gzip integrity, actual first paint, transport cancellation and continuous replacement remain open.
- Independently run test/event-model-test.html and test/tree-store-test.html with their local QUnit 1.14.0 and source scripts. Chromium reported 83/83 and 7/7 assertions. These suites exercise neither image decoding nor rendering.
- Source inspection of the surface rendering module, mesh workers and volume panels found geometry rendering and Canvas slices. No 3D texture sampling or volume integration path was identified. The standalone phantom checks scalar access only. A rendered phantom comparison must wait for a voxel backend.
