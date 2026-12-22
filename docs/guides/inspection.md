# Inspect quantitative data across time and acquisitions

The public [fMRI example](examples.md#playback) plots one voxel across
eight frames. Its slider starts at 1. The first code example below uses
a longer synthetic signal so you can verify the exact frame of a spike.

The [viewer](installation.md) includes these geometry functions. They work in
Node and in a browser without a renderer and use zero-based frame indices.
Hosts supply signals, timing, registration, acquisition parameters and
gradient conventions.
The library has no dependency on dataset discovery, sidecar inheritance or a
particular portal.

## Find a short spike without losing its frame

```js
import { temporalEnvelope, inspectFrame } from "@brainbrowser/viewer/geometry";

const signal = new Float32Array(8193).fill(8);
signal[4099] = 77;
signal[4101] = -21;
const series = {
  signal,
  times: Float64Array.from(signal, (_, frame) => 0.75 * frame),
  motion: new Float32Array(signal.length),
  confounds: { drift: new Float32Array(signal.length) },
  events: [{ label: "cue", onset: 3074.5, duration: 0 }]
};
const bin = temporalEnvelope(signal, 128)[64];
const selected = inspectFrame(series, bin.max.frame);
// Frame 4099, time 3074.25 s, value 77 and the cue.
// bin.min.frame is 4101, even though the dip shares the same bin.
```

Each bin covers frames from `start` inclusive to `end` exclusive. Draw both
extrema at their original frames. For ties the first frame wins. `null` and
nonfinite samples are missing. A fully missing bin has `null` extrema. The
envelope scans all input samples and returns at most the requested number of
bins. Series loading and sampling costs remain unchanged.

Supply one strictly increasing start time in seconds per frame. Motion and
each confound must already align one-to-one with the frames. Events use the
same clock. A duration event appears in every interval it overlaps. An
instantaneous event at a boundary belongs to the later frame. Supply
`endTime` to define the final interval. Without it, the final frame reports
events active at its start only.

## Compare registered contrasts

```js
import { inspectContrasts } from "@brainbrowser/viewer/geometry";

const rows = inspectContrasts(reference, { space: "worldMM", xyz: [12, 26, 42] }, [
  { id: "te1", label: "First echo", volume: early, frame: 0,
    registration: "same-world", parameters: [{ name: "echo time", value: 12, unit: "ms" }] },
  { id: "te2", label: "Corrected echo", volume: late, frame: 1,
    registration: { aToB: referenceToLate },
    parameters: [{ name: "echo time", value: 25, unit: "ms" }] }
]);
```

Use [loaded images](../formats/nifti-volume.md) for `reference`, `early` and `late`.
Only assert `same-world` when the host knows both frames coincide.
An explicit affine maps reference millimetres into the target image's
millimetres. Keep the label, frame and parameter list together for each echo,
flip angle, inversion time or pipeline variant. Each unique ID retains its
input order. A missing image, absent registration or invalid frame yields a
row with a `null` value and a reason. Display these rows as unavailable.
Sampling uses the nearest voxel in each image. The module performs no
automatic intensity or parameter unit conversion.

## Preserve diffusion frame identity

```js
import { diffusionTable, reorderDiffusion, rotateDiffusion } from "@brainbrowser/viewer/geometry";

const table = diffusionTable(3, [
  { frame: 2, bValue: 2000, gradient: [0, 1, 0] },
  { frame: 0, bValue: 0, gradient: [0, 0, 0] },
  { frame: 1, bValue: 1000, gradient: [1, 0, 0] }
], "scanner");
const ordered = reorderDiffusion(table, [2, 0, 1]);
const corrected = rotateDiffusion(ordered, [[0, -1, 0], [1, 0, 0], [0, 0, 1]], "corrected");
// corrected[0] retains sourceFrame 2 and bValue 2000, now pointing along negative X.
```

Supply one row per image frame, b-values in s/mm² and gradients in a declared
coordinate frame. The table checks indices and counts. The zero-weight
baseline requires a zero vector. Positive b-values require unit vectors
within 0.0001. Use the same permutation for the image data. Match processed
frames to their originals using `sourceFrame`, even after repeated reordering.

For a shared change of basis use `rotateDiffusion`. For frame-specific
motion use `rotateDiffusionByFrame` on the original directions or any
permutation of them. Each supplied rotation maps a direction in the
declared source space into the target space as a column vector.

```js
import { rotateDiffusionByFrame } from "@brainbrowser/viewer/geometry";

const unit = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
const aligned = rotateDiffusionByFrame(ordered, {
  sourceSpace: "scanner", targetSpace: "reference",
  rotations: [
    { sourceFrame: 0, rotation: unit },
    { sourceFrame: 1, rotation: [[0, 0, 1], [0, 1, 0], [-1, 0, 0]] },
    { sourceFrame: 2, rotation: [[0, -1, 0], [1, 0, 0], [0, 0, 1]] }
  ]
});
// Direction order is now −X, zero, −Z. Frame IDs still read 2, 0, 1.
```

Supply exactly one proper 3 × 3 rotation per original frame, including
each baseline. Duplicate IDs, source space mismatches, affine translations,
reflections, shear and scale fail validation. The host supplies the
rotations and matching image data. Verify direction and coordinate
conventions with the pipeline that produced them. Do not correct gradients
twice. BrainBrowser leaves the image and original gradient table unchanged.

The [SciPy reference](../../test/registration/motion.py) uses five synthetic
frames, including two baselines. The default suite compares the corrected
gradients after two permutations with the [saved directions](../../test/registration/motion.json).
Regenerate with the [reference environment](../../test/registration/README.md)
and pipe the script output to `cmp - test/registration/motion.json`.

See the [temporal tests](../../test/temporal.test.mjs) and
[acquisition tests](../../test/acquisition.test.mjs) for reproducible checks.
