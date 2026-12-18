# What the host trials verified

These observations come from disposable copies of pinned applications.
They describe compatibility experiments, including temporary changes to
those copies. Neither application changed its default. The [active
checks](../../PLANS.md#compatibility-with-host-applications) exercise the
library through its public APIs. Each host project owns its integration.

## BIDS Explorer

The editor trials used revision `00360cf` and VS Code 1.96 and 1.151.
The ordinary VSIX fell back to NiiVue. Staged builds exercised both engines
and rollback. Restricted Mode prevented activation on both editor versions.

- **Synthetic scans.** The dev.23 trial passed 68 cases across ordinary
  and staged installations with background throttling suppressed. Both
  staged profiles matched 10,240 Lightbox PNG samples each. Separate
  installed webviews cancelled six stalled streams and twelve interrupted
  voxel traces. Two dev.22 profiles exercised all eight cut directions.
  Across 84 exports, 23,149 rays matched exactly. The comparison excluded
  1,127 samples near boundaries.
- **Coordinate conventions.** All 934 ordinary samples agreed in each
  comparison. At an exact reflected half-voxel boundary, BrainBrowser
  selected the higher stored index and read 125. The NiiVue adapter
  selected the higher RAS index and read 124. Record the coordinate space
  and rounding rule when comparing picks.
- **Visibility.** Eight dev.17 public-scan sessions completed 15 cases
  each. Six used a test flag to suppress backgrounding of covered windows.
  In an additional run both engines stayed on frame 1 while another process
  covered the window. NiiVue resumed when uncovered. BrainBrowser waited
  for Play. Focus alone did not predict playback. A separate staged build
  with a named slider and Play/Pause focus transfer passed keyboard checks
  at high contrast and zoom +2.

See the [isolated replay](../../test/explorer/README.md) for the analytical
landmarks and the [webview fixture](../guides/webview.md) for transport.

## CBRAIN

The trials used portal revision `d0699037d` and neuro plugin `e35d97565`.
Precompiled Rails with SQLite exercised the pilot enabled and disabled at
both `/` and `/portal` in Chromium and WebKit. Disabled pages made zero
pilot requests. Checks covered independent same-file panels, QC notes,
CIVET navigation, preview cancellation, recovery, access denial and return
to the original canvas. The trial included temporary asset-path, control
label and frame-numbering changes. MariaDB also passed the signed-in QC
and permission checks under `/portal`.

- **Panel layout.** A page-wide width limit and automatic height shrank
  the 3D canvas to one pixel. Viewer dev.22 passed centre and off-centre
  picks with the original CSS. The [library regression](../../test/verify-volume3d.mjs)
  checks a capped page and odd widths.
- **Host controls.** After an interrupted draw the viewer restored frame 1
  but the host slider still showed 2. A temporary control change restored
  the thumb and cleared the warning on retry. Keyboard trials with temporary
  Play/Pause buttons kept the focused slider visible at widths of 770 and
  385 pixels and revealed it on the next arrow key after CSS zoom.
  Horizontal page scrolling remained. The [Rails replay](../guides/portal.md#exercise-rails-and-jquery-ujs)
  records template lookup and duplicate panel ID issues separately.
- **Concurrent viewing.** With one initialized synthetic account, Chromium
  and WebKit simultaneously verified dev.23 on an oblique scan. The value
  moved from 1044 to 891.5 after navigation and to 6651.5 on frame four.
  Changing frames at fixed contrast raised mean axial grey by 191.24
  levels against an expected 191.25. Closing the pilot restored the same
  classic canvas in each browser.
- **First sign-in.** In a disposable MariaDB fixture, nine fresh accounts
  each acquired duplicate `all_licenses_signed` records when two browsers
  signed in simultaneously. Both pages loaded. Distinct accounts and
  sequential initialization yielded one record each. Delaying one
  validation by 250 ms reproduced a duplicate-key validation error before
  any scan or viewer request. The cause of the original sign-in failure
  remains unconfirmed. This observation belongs to the portal project.

## Cross-application measurements

In the dev.17 trials, both hosts reproduced 108, 57 and 109 on frames 1,
2 and 72 of the reflected public diffusion image. The classic portal plugin
numbers those frames 0, 1 and 71. Stored IJK (47, 63, 34) corresponds to
RAS voxel (64, 63, 34) at (17.9240, 23.2537, −6.6270) mm. The scaled T1
reference at (0, −18, 18) mm was 3820.002.

These trials used local fixtures. Production sign-in, live providers,
remote deployments and host usability require evaluation by each project.
