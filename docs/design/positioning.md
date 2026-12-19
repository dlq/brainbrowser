# BrainBrowser product direction

**Follow a point through the brain and see where each measurement comes from.**

BrainBrowser is a web library for research teams building neuroimaging tools.
Every view should help a researcher answer two questions. **Which part
of the scan am I looking at? How did the software get this value?**

Our design goal is to let a researcher select a point on a slice, inspect its
signal over time and find the corresponding location on a registered cortical
surface. At each step the application should be able to show the source data,
coordinate system, transformation and sampling choice behind the result.

## What a developer can use today

| Need | What BrainBrowser offers | Evidence and limits |
| --- | --- | --- |
| Check a measurement | Inspect stored indices, RAS-oriented indices and world millimetres separately. See both NIfTI transforms, which one was selected and whether they disagree. | The [NIfTI-1 prototype](../formats/nifti-volume.md) reads a loaded scalar image. It can report a missing coordinate or an ambiguous orientation while preserving available samples. |
| Work with existing research data | The slice viewer reads MINC, NIfTI-1 and MGH. The separate mesh viewer supports MNI OBJ, FreeSurfer and GIFTI data, with picking and scalar overlays. | See the [format inventory](../research/README.md#technical-audit). [Linked probing](../guides/surface-link.md) requires an explicit registration. |
| Use the data without adopting a particular UI | A host can compute geometry and sample a decoded time series without mounting a viewer, moving a cursor or loading a renderer. | The [private geometry package](../../src/geometry/README.md) runs in an ordinary JavaScript or TypeScript project. The [scalar codec](../formats/nifti-codec.md) works without a viewer. |

## One landmark, two formats

In our synthetic sagittal stack, column 1, row 2, slice 0 holds **1021**.
Its position in RAS millimetres is **(−10, −22, 36)**. The same point in
an independently encoded NIfTI image lives at stored index **(2, 2, 1)**.
The sample there must also be 1021. A flip or change of storage order should
change how we address the data while preserving what the researcher measures.

The [cross-format test](../../test/dicom/verify.cjs)
checks 315 positions in axial, sagittal and oblique fixtures. This is a
controlled experiment with a known common frame. The [DICOM plugin](../formats/dicom.md)
is experimental and accepts a limited set of regular monochrome stacks.
Matching coordinates alone cannot establish registration for unrelated scans.

## What to demonstrate in an embedded viewer

The [local example](../guides/review.md) covers measurements, registered pairs,
traces and surface picks on synthetic fixtures. Use these checks to extend it
to three planes and independent embedding.

1. Show a labelled landmark on three slices alongside its stored indices,
   RAS position, millimetres, transform source and sampled value.
2. Switch display convention and scrub the time axis. Keep the same physical
   point selected and mark the current sample on the signal trace.
3. Add a mesh with a supplied registration and a known vertex. Selecting
   that vertex should recover the same landmark. Remove the registration
   and show why linking is unavailable while keeping each view usable.
4. Repeat the numerical checks without a canvas using the same public API.
   Package the example with generated data so a new host can reproduce it locally.

## How we choose features

Prioritize changes that make a measurement easier to verify, preserve a
research format or let another application reuse a capability independently.
Each new renderer should demonstrate what it selects, how it handles missing
geometry and whether the selection survives switching views.

## Where NiiVue fits

NiiVue already offers [volume and mesh scenes](https://niivue.com/docs/guide/loading/),
[time series](https://niivue.com/docs/gallery/vox-4d/) and
[voxel sampling](https://niivue.com/docs/api/nvimage/classes/NVImage/).
The opportunity for BrainBrowser is to make the explanation of a measurement
as easy to obtain as the value itself. Start with the MINC and MNI surface
workflows our users already have, and make each new format demonstrate
the same behaviour with known landmarks.

Use the [pinned NiiVue 0.69.0 comparison](../research/evidence.md) to identify regressions and assess
whether BIDS Explorer can switch libraries. Keep that host decision separate
from BrainBrowser's [own milestones](../../PLANS.md). A plain web page, a CBRAIN
portal and a webview should be able to share the same measurement code while
choosing their own controls, storage and access policies.

## Make the first use worth comparing

Our goal is for a developer to embed a working image and for a researcher
to verify a measurement without opening the library source. Start with
the [first image](../guides/getting-started.md). It runs locally on an
identified synthetic scan, gives an expected value and shows who supplies
each control. A failure should leave an actionable next step.

Compare both libraries on the same computer, browser, scan, hosting
constraints and task descriptions. Pin both versions. Record how each was
obtained, including any build or registration steps. Time acquisition
separately from use of a prepared package. Offer the same amount of help.
Alternate library order between participants and keep their first attempts.

| Participant | Task | Evidence |
| --- | --- | --- |
| Researcher | Open the synthetic scan, move a crosshair with a keyboard and return to the centre. Select the fourth frame. | The centre reads 144 initially and 192 on frame four. Record any confusion between displayed and stored coordinates or frame numbers. |
| Researcher | Save a point, move away and recover it. | Compare the selected location, frame and value. Record what the host must save and any unsupported steps separately. |
| Developer | Start with a blank app, display three linked slices and read a selected value. | Time to a correct first image, installation steps, guide searches, copy edits and host code required. |
| Developer | Try a truncated file, replace it with a good scan, then close and reopen during loading. | Record the visible error, route to recovery, stale messages, duplicate canvases and any lost keyboard focus. |

Report correct unaided completions, elapsed time, requests for help and
unresolved errors per task. Separate results for people with prior experience.
Record accessibility barriers and the participant's own explanation of
the displayed value. Automated tests verify the examples and expected
values. They cannot establish that people find one library easier to use.
