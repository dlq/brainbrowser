# Reopen a measurement and compare registered scans

The [review example](../examples/review/) exercises the experimental
[geometry package](../src/geometry/README.md). It runs locally with two
generated scalar NIfTI-1 images and the existing volume viewer bundle.
It requires no portal, dataset or external services.

## Try a review

Use Node 24 and npm 11 in the repository root.

```sh
npm ci --prefix test --ignore-scripts
npm run review --prefix test
```

1. Open [the comparison](http://127.0.0.1:8011/). At RAS (34, 0, 0) mm,
   A stores the value 600 at (130, 96, 4). B stores 680 at (62, 96, 4).
   B reverses the first file axis. Both scans have a known common frame.
2. Choose **Difference**. Orange marks increases in B, blue marks decreases.
   At the initial point B − A is 80 on frame 0 and 100 on frame 1.
   Select either image to make it the source for a finding.
3. Turn off **Link views** to navigate each scan independently. The example
   suspends differences until you relink. The active scan then drives the other.
4. Type a note and choose **Save finding**. Move to another point and choose
   **Reopen saved finding**. One saved record stays in memory in this tab.
   **Export** downloads the last saved record including its note.
5. Reload the page and choose **Open JSON**. The example verifies the
   measurement before moving either cursor. Change `value` or
   `state.source.revision` in a copy and confirm that reopening fails without
   moving the current selection.

Focus a scan to use its arrow keys. Shift with left or right changes slice.
Shift with up or down changes frame. L toggles linking and C changes the
comparison mode. Switch between neurological and radiological display to
mirror the screen while preserving the selection.

## Save a selection or a finding

Use a [decoded NIfTI-1 volume](nifti-volume.md) and an independent source
reference from the host. A state preserves one image's selection and display.
A finding adds a finite scalar and a plain-text note.

```js
import {
  createNiftiGeometry, captureViewerState, restoreViewerState,
  captureFinding, parseFinding, verifyFinding
} from "@brainbrowser/geometry";

const image = createNiftiGeometry(volume);
const source = { id: "phantom-a", revision: "1" };
const state = captureViewerState(image, {
  source, position: { space: "worldMM", xyz: [34, 0, 0] }, frame: 1,
  display: { layout: "axial", convention: "neurological", window: [0, 1000], zoom: 1 }
});
const portableState = JSON.stringify(state);
const portableFinding = JSON.stringify(captureFinding(image, source, state, "Check this point"));

// A receiving application resolves and authorizes the source independently.
const parsed = parseFinding(JSON.parse(portableFinding));
const { volume: loaded, source: current } = await host.resolve(parsed.state.source.id);
const target = createNiftiGeometry(loaded, parsed.state.grid.form ?? "auto");
const verified = verifyFinding(target, current, parsed);
// For a standalone state without an observation, validate it separately.
const restored = restoreViewerState(target, current, JSON.parse(portableState));
```

Here `host.resolve` represents the application's own data provider. Use
`parseViewerState` or `parseFinding` on decoded JSON to validate structure.
Check the current source and capabilities before applying a result. The
functions return immutable data and never move a viewer themselves.

### Version 1 contract

- `brainbrowser.viewer-state` stores the source ID and revision, dimensions,
  frame count, selected form and code, original spatial units and selected
  affine, stored voxel, world millimetres when available, frame and display.
  Capture snaps to the nearest stored voxel centre, with half ties toward
  the higher index. Frame and voxel indices start at zero.
- The display defaults to three planes, neurological orientation, automatic
  window and zoom 1. Other supported layout names are axial, sagittal and
  coronal. Explicit windows are increasing low/high pairs. A host can reject
  settings it cannot reproduce. The example supports a fixed axial view,
  zoom 1 and window [0, 1000].
- Restore requires matching identity, revision, dimensions, frame count,
  selected form, code, units and exact affine coefficients. The redundant
  world point must agree within 10⁻⁶ mm per axis. With no usable physical
  transform, index-only selection remains available and world is null.
- `brainbrowser.finding` adds the nearest decoded value and a note of up to
  2,048 UTF-16 code units. Verification checks exact finite value equality
  after loader scaling. Zero is a valid observation. Changed data elsewhere
  requires an updated revision from the host.
- A finding concerns **one source**. The other panel, registration, comparison
  mode, camera, overlays and QC decisions remain outside this first format.
  A changed note or a coherently edited record cannot be detected by resampling.
  Treat these as replay checks. Authenticity and authorship require host controls.

Use opaque tokens of 1–128 ASCII letters, digits, dots, underscores, colons
or hyphens starting with a letter or digit. Use a distinct ID per member of
a collection. Never include paths, credentials or participant identifiers.
The format omits pixels and raw headers. Notes and measurements may still
be sensitive. Render notes as plain text. Limit incoming file size before
parsing (32 KiB in this example). The host controls sharing and retention.

## Compare measurements

```js
import { createComparison } from "@brainbrowser/geometry";

const pair = createComparison(reference, candidate, {
  registration: "same-world", commonUnits: true
});
const result = pair.probe({
  from: "a", position: { space: "worldMM", xyz: [34, 0, 0] },
  frameA: 0, frameB: 1
});
```

Only declare `"same-world"` for known registered images. Alternatively
supply `registration: { aToB: matrix }` mapping A world millimetres to B
world millimetres. Use three or four rows of four numbers acting on column
vectors. Probes from B use the inverse. The probe maps the continuous
point first, then selects the nearest voxel independently on each grid.
Equal dimensions or matching orientation labels never enable linking.

Check `linked` and `reason` for a spatial match. Check `a.reason` and
`b.reason` separately for unavailable frame or scalar data. The signed
`difference` is always B minus A. It requires finite samples and explicit
confirmation of comparable intensities through `commonUnits: true`.
Otherwise inspect `differenceReason`. The example's pixel overlay is specific
to the two matched sampling grids. General reslicing and nonlinear
registration remain future work.

See the [roadmap](modernization/roadmap.md#research-review-priorities) for
extensions and the [test guide](../test/README.md) for reproducible checks.
