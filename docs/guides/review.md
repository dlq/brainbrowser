# Reopen a measurement and compare registered scans

The embedded example compares two points in **one T1 scan**. Reloading
clears the saved point. To check a value step by step, see
[Reproduce a finding](reproducibility.md).

## Compare two scans in your browser

Open [Paired review](../../examples/consumer/review.html). It uses synthetic
scans with known measurements. No installation or personal scans are required.

1. At the starting point, A reads **600** and B reads **680**. The
   **Difference** view shows B − A. Move **Frame index** from 0 to 1
   and check that the difference changes from **80** to **100**.
2. Choose **Shifted 6 mm** under **Candidate scan**. Turn on
   **Segmentation boundaries**. Compare the edges with **Checkerboard**
   or **Flicker**. Pink outlines show the labels from A.
3. Choose **Save paired finding**, then **Reset view** and **Reopen
   finding**. Check that the point, frame, scan and comparison return.
4. Expand **Saved JSON**, change the number in `b.value` and reopen
   the finding. The viewer should reject the changed value. Reloading
   the page clears the record.

## Try a review

For the full set of exercises below, run the [local comparison](../../examples/review/)
from a BrainBrowser checkout. It uses the experimental
[geometry package](../../src/geometry/README.md) with a
reference scan, three candidate scans and a label map generated in memory.
The existing volume viewer bundle decodes these NIfTI-1 images.
It requires no portal, dataset or external services.

Use Node 24 and npm 11 in the repository root.

```sh
npm run setup
npm run review
```

1. Open [the comparison](http://127.0.0.1:8011/). At RAS (34, 0, 0) mm,
   A stores the value 600 at (130, 96, 4). B stores 680 at (62, 96, 4).
   B reverses the first file axis. Both scans have a known common frame.
2. Choose **Difference**. Orange marks increases in B, blue marks decreases.
   At the initial point B − A is 80 on frame 0 and 100 on frame 1.
   Select either image to make it the source for a finding.
3. Choose **Shifted 6 mm** and **Segmentation boundaries**. B stores Y first
   and samples X every 0.5 mm. The pink outlines follow the reference labels
   sampled every 2 mm. The upper feature in B moves 6 mm toward positive X.
   Switch to **Checkerboard** and change tile size, or use **Flicker** to
   alternate the right panel manually. **Play** swaps it once a second.
   The numerical readout under B always reports the candidate sample.
4. Choose 2× zoom, type a note and choose **Save paired finding**. Change
   case, then **Reopen saved finding**. One record stays in this tab.
   **Export** downloads that saved record. Notes require a separate opt-in
   on each export. Keep the file private if it contains sensitive information.
5. Reload and choose **Open JSON**. Try changing `b.value` or
   `a.state.source.revision` in a copy. Either change should block the
   entire restore. Flicker always reopens paused.
6. Turn off **Link views** to navigate independently. **Save finding** now
   captures the active scan alone. Imported single-source records also open
   independently. Relinking synchronizes the two cursors and frames.

Choose **Nonlinear shift** to apply a [supplied displacement field](deformation.md).
The landmark at (34, 0, 0) mm in A maps to (40, 0, 0) mm in B. Unlink the
views to see the native grid. Reopen a saved pair with the same field revision.

Focus a scan to use its arrow keys. Shift with left or right changes slice.
Shift with up or down changes frame. L toggles linking and C changes the
comparison mode. Use [ and ] to cycle through candidates with A pinned.
Changing case clears the draft note and stops playback. Switch between
neurological and radiological display to mirror the screen while preserving
the selection. These shortcuts apply only while a scan has focus.

### Inspect the measurements below the scans

- Choose a frame in **Voxel signal** to update the scan, timing, motion,
  events, diffusion directions and registered variant measurements. Open
  the separate 8,193-frame signal to recover a peak and dip in one bin.
  The [inspection guide](inspection.md) describes the acquisition data.
- Pick vertex 4 in **Synthetic surface**. It links to (34, 0, 0) mm in A.
  Move the cursor more than 5 mm from any vertex to clear the selection.
  Uncheck linking to browse the [surface](surface-link.md) independently.
  Switch to **Folded** and enter vertex 81409 to inspect the same landmark
  on a dense synthetic mesh. Enter **81410** and choose **Select ID**.
  The voxel stays at (130, 96, 4), while the scalar changes to 0.569.
  Choose **Save surface finding** and **Go to export**. Reload, open the
  JSON and check that it restores 81410. A new reverse search from the
  voxel centre would select 81409. Each save replaces the tab’s one
  saved record. Notes remain opt-in on export.
- **Load sample** starts a separate [progressive NIfTI read](../formats/progressive.md).
  **On demand** keeps one frame in the cache. Jump to the last frame.
  Choose **Preview and load all** to move the column during the preview
  or cancel and restart. The last three frames arrive after a delay. Open the report to see the measurement
  without any display settings or notes. Run `npm run report --prefix test --silent`
  from the repository root to generate the same report in Node at column 1.
  Expect 321 and 3321 at (12, 26, 42) mm, using the sform on frames 0 and 3.

## Reopen a voxel in the volume viewer

Open [the standalone viewer](http://127.0.0.1:8011/viewer/) with the same
server. On the first frame, enter stored voxel `56, 36, 36`, choose **Go**
and check for value 240. Choose **Finding**, add an optional note and
choose **Save finding**. Move away, then use **Open finding** to select
the downloaded JSON. The [viewer](../../src/viewer/README.md#portable-findings)
verifies the sample before showing the note and returning to the base slices.
Moving away clears an unchanged restored note. An edited draft remains until
you replace the scan or open another finding.

For a local file, open the identical scan first. The demonstration computes
a fingerprint on the first save or restore. It reads consecutive 1 MiB blocks,
hashes each block with SHA-256, then hashes their concatenated binary digests
with SHA-256. The revision is `blocks-v1.` followed by the lowercase hex result.
Cancel the read to stop after the current block. Renaming the scan works.
Recompressing it changes its identity. The sample uses a fixed versioned ID.
Imports are limited to 32 KiB and to zoom levels offered by this page.

The JSON includes the note, location, grid, value and a linkable scan ID.
It omits filenames and image data. Keep it private. The ID checks for changed
bytes and provides no proof of authorship or right of access. Applications with
a trusted catalogue can use their own opaque revisions without hashing an
entire file. See the [editor to Rails trial](portal.md#reopen-an-editor-finding-in-rails).

## Save a selection or a finding

The code examples use the geometry module [included in the viewer](installation.md).

Use a [decoded NIfTI-1 volume](../formats/nifti-volume.md) and an independent source
reference from the host. A state preserves one image's selection and display.
A finding adds a finite scalar and a plain-text note.

```js
import {
  createNiftiGeometry, captureViewerState, restoreViewerState,
  captureFinding, parseFinding, verifyFinding
} from "@brainbrowser/viewer/geometry";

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
const form = parsed.state.grid.form;
if (form === "affine") throw new Error("Resolve the original scalar image with its own decoder");
const target = createNiftiGeometry(loaded, form ?? "auto");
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
- Grids from `createScalarImage`, `createClassicImage` and `decodeMgh` use
  `form: "affine"`, `code: null` and `units: "mm"`. Reopen them with the
  matching decoder and pass the decoded image directly to `verifyFinding`.
  Readers predating the affine option reject these records. NIfTI selections
  retain the previous form names and codes. Bind changes to display presets
  or polarity to a new source revision.
- The display defaults to three planes, neurological orientation, automatic
  window and zoom 1. Other supported layout names are axial, sagittal and
  coronal. Explicit windows are increasing low/high pairs. A host can reject
  settings it cannot reproduce. The example supports a fixed axial view,
  zoom 1, 2 or 4 and window [0, 1000].
- Restore requires matching identity, revision, dimensions, frame count,
  selected form, code, units and exact affine coefficients. The redundant
  world point must agree within 10⁻⁶ mm per axis. With no usable physical
  transform, index-only selection remains available and world is null.
- `brainbrowser.finding` adds the nearest decoded value and a note of up to
  2,048 UTF-16 code units. Verification checks exact finite value equality
  after loader scaling. Zero is a valid observation. Changed data elsewhere
  requires an updated revision from the host.
- A [`brainbrowser.surface-finding`](surface-link.md#save-a-surface-finding)
  links one volume finding to a registered vertex and its scalar. The
  example checks the mesh, reference A and mapping before restoring them.
  Scan B stays independent.
- A `brainbrowser.paired-finding` wraps two single-source findings. Its
  shared note, registration, units confirmation, anchor side and comparison
  settings travel together. A visible segmentation requires its own source
  ID and revision. No record contains a timer, a camera or an access grant.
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
import { createComparison } from "@brainbrowser/viewer/geometry";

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
Otherwise inspect `differenceReason`.

## Save and verify the pair

Capture the anchor first. Map its **snapped centre** to the other grid.
Map in the opposite direction when the observation starts in B. The
library supports independent frame numbers. The example links both frames.
Keep the probe's `nearestStoredVoxel` for the partner, including when the
images share a world frame. Two voxel positions just either side of a
boundary can round to the same world point. Adapters wrapping `locate`
should pass the original position through unchanged so the sampler
can use the original coordinates to resolve the tie. If a host changes
the returned world point, that point takes precedence.

```js
import { captureViewerState, capturePairedFinding, verifyPairedFinding } from "@brainbrowser/viewer/geometry";

const a = captureViewerState(reference, {
  source: sourceA, position: { space: "worldMM", xyz: [34, 0, 0] }, frame: 0
});
// These two images share a known world frame and intensity units.
const partner = pair.probe({
  from: "a", position: { space: "storedVoxel", xyz: a.storedVoxel }, frameA: 0, frameB: 1
}).b.location?.nearestStoredVoxel;
if (!partner) throw new RangeError("The anchor lies outside the candidate scan");
const b = captureViewerState(candidate, {
  source: sourceB, position: { space: "storedVoxel", xyz: partner }, frame: 1
});
const record = capturePairedFinding(reference, candidate, {
  a, b, from: "a", registration: "same-world", commonUnits: true,
  view: { mode: "checkerboard", tileSize: 16, flickerSide: "b", boundaries: true },
  segmentation: labelSource, note: "Check the edge"
});
const reopened = verifyPairedFinding(reference, candidate, {
  a: sourceA, b: sourceB, registration: "same-world", commonUnits: true,
  segmentation: labelSource
}, JSON.parse(JSON.stringify(record)));
```

Use `parsePairedFinding` on decoded input for structure and point consistency.
Resolve both sources and any segmentation independently. Obtain the expected
registration and units policy from the host. Verification checks exact
affine coefficients after normalizing three rows to four. For nonlinear
maps it checks the host field ID, revision and mapped partner using the
live field. Parsing JSON alone cannot verify the mapping. An explicit
identity matrix and a shared-world declaration are distinct. Check support
for the saved display settings before committing any UI changes. A label
revision must change whenever its data or spatial relationship changes.

## Reslice onto a shared plane

```js
import { reslice, checkerboard, differencePlane, segmentationBoundaries } from "@brainbrowser/viewer/geometry";

const plane = {
  origin: [-96, 96, 0], column: [1, 0, 0], row: [0, -1, 0],
  width: 193, height: 193
};
const options = { registration: "same-world", interpolation: "linear", frame: 0 };
const first = reslice(reference, plane, options);
const second = reslice(candidate, plane, options);
const tiles = checkerboard(first, second, 16);
const delta = differencePlane(first, second, { commonUnits: true });
const mask = segmentationBoundaries(reslice(labels, plane, { ...options, interpolation: "nearest" }));
```

`origin` is the first pixel centre in target world millimetres. The two
step vectors may be oblique. For different world frames pass
`registration: { aToB: matrix }` mapping the target plane into the sampled
image's world. Any scalar adapter implementing `ResliceVolume` can supply
dimensions, a frame count, `transform.affineMM` and a stored-voxel sampler.
The operation accepts up to 4,194,304 pixels (36 MiB for one result).
For nonlinear reslicing use a [directed displacement field](deformation.md).
The library applies an existing registration. The host estimates it.

Results are row-major Float64 values with a byte validity mask. A missing
pixel has mask 0 and value NaN. Zero intensity is valid. Trilinear sampling
requires all contributing neighbours to be finite and in bounds. Nearest
sampling rounds ties up in stored space. Use nearest for discrete labels.
Boundary pixels are inside a nonzero label with a different valid horizontal
or vertical neighbour. Adjacent nonzero regions contribute both edges.
Missing neighbours and the image exterior contribute no artificial border.

Composite only results sampled on the same target plane. The checkerboard
starts with A at the upper left. Flicker switches which cached plane is
displayed. The [example controller](../../examples/review/review.mjs) owns the
timer and stops it on manual swap, unlink, case change, mode exit, restore
or page hide.

See the [acceptance criteria](../design/acceptance.md#research-review-priorities) for
extensions and the [test guide](../../test/README.md) for reproducible checks.
