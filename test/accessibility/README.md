# Check keyboard and screen reader access

## Language changes in the private dev.57 preview

With `npm run docs:serve`, open the French playback example at
[localhost](http://127.0.0.1:8012/fr/examples/playback.html). Focus each
canvas and check the spoken plane, voxel, frame and value. Compare the same
point in English. Use the [host example](../../src/viewer/README.md#change-the-viewer-language)
to switch languages while a slice or the 3D target has focus. Confirm focus
remains on the same element and the next announcement uses the new language.
Check one negative value, a decimal fraction, an overlay and a loading
error. Record the chosen voices and whether automatic language switching
was enabled. Keep results separate from the English-only dev.53 viewer.

## Manual screen reader trial

Use a clean checkout and the [test toolchain](../README.md#command-line).
For a private evaluation, verify the [dev.53 candidate](../../docs/guides/candidate-inventory.md#assemble-the-dev53-evaluation-kit)
or [dev.43 reference](../../docs/guides/candidate-inventory.md#reproduce-the-private-zip)
and use the matching source checkout. Run `npm run setup` once per checkout.
The commands below compile the 12-frame review demo from source. The
dev.53 ZIP contains separate four-frame examples. Record the guide
revision for any [additional onboarding checks](../../PLANS.md#human-review).

```sh
git rev-parse HEAD
npm run review
```

Keep the server running. Open the [viewer](http://127.0.0.1:8011/viewer/)
with its synthetic NIfTI. Try the steps by keyboard, then repeat on a
fresh page with your screen reader. Record any keys that require pass-through.
Try VoiceOver with Safari and NVDA with Firefox or Chrome where available.
Include the target host or webview in a separate run.

1. Tab to axial slice 36. Check directions L/R/A/P (left/right/top/bottom)
   and the arrow instructions. Stored voxel (40, 48, 36) has value 136 at
   frame 0. Press Right. Listen for one update to (41, 48, 36), still 136.
2. Tab through coronal and sagittal to **3D volume**. Press Enter to aim,
   Right to increase the column by one, then Escape to cancel. Tab should
   reach **Coordinate system**. If 3D is unavailable, mark it untested.
3. Return to **Layout**, choose **Lightbox** and Tab to the grid. Press
   Page Down. Focus moves from tile 1 (slice 3) to tile 2 of 12 (slice 9)
   and selects (41, 48, 9), value 92. One Tab should leave the grid.
4. Reload the page for a changing signal. The last voxel stays at 92 throughout.
   Activate **Play** and listen for unwanted frame announcements. When
   playback stops, Tab to **Frame**. Check for frame 12 of 12 at 11 seconds.
5. Open **Voxel signal** and Tab to **Signal frame**. Press Home, Right,
   then End. After each key, compare both sliders using Shift+Tab and Tab.
   Expect frames 1, 2 and 12 of 12 at 0, 1 and 11 seconds, with values
   136, 137 and 147 respectively. Sliders count from one, panels from zero.

## Manual release checklist

Keep the same server running. Start each check with the [synthetic viewer](http://127.0.0.1:8011/viewer/)
at frame 1 of 12. These trials cover this demo and build. They do not establish
conformance or replace testing a host's controls.

- **Magnification and reflow.** Try browser zoom at 200% and a 320 CSS pixel
  viewport (400% from 1280 pixels). Tab through the controls, panels and
  Lightbox. Look for clipped labels, obscured focus, unreadable direction
  letters and horizontal scrolling needed to reach a control. Check that
  magnifying the page preserves the selection.
- **Forced colours.** With a system contrast theme active, check focus,
  buttons, selected options and sliders. Submit `56, 36` under **Stored voxel**.
  Expect a readable error and unchanged selection. Correct it to `56, 36, 36`
  and press Enter. Expect **Value 240** and no error. Inspect the crosshair
  and orientation letters separately. Canvas pixels can keep their own colours.
- **Without colour.** At `56, 36, 36`, choose **Segmentation** → **Moving sphere**.
  Switch from **Fill** to **Outline**. Read **Label 1** in both modes, then
  press End on **Frame** and check **Label 0**. These numbers describe the
  selected voxel. They cannot convey the shape of a region.
- **Reduced motion.** With Reduce Motion enabled, check that playback waits
  for **Play**, **Pause** stops it and **Frame** works one step at a time.
  In [Compare scans](http://127.0.0.1:8011/), choose **Flicker**. Expect a
  still image until you act. Use **Show A** and **Show B** to compare manually.
- **Without dragging.** Click or tap once inside a slice, then reach the same
  voxel by keyboard or coordinate entry. Check both readouts. Try a single
  click on the frame track and compare with keyboard steps. In 3D, arrows
  rotate and +/− zoom. Record the lack of a single-pointer alternative to
  free rotation separately, even when the keyboard works.

Stop the server with Ctrl+C. Copy this record per run. Include silence,
repeated speech, lost focus and barriers. For each failure, record the
affected task, workaround if any, issue or owner and retest result. Mark
unavailable modes untested and give the reason. Use only synthetic data.

```text
Date ____  Revision ____  ZIP hash if verified ____
OS/version ____  Browser/version ____  Screen reader/version and mode ____
Host ____  Input ____  Zoom/viewport ____  Contrast and motion settings ____
Step and input | Focus and displayed result | Actual speech | Pass, fail or untested and why
_____________ | __________________________ | _____________ | _____________________________
```

## Check the macOS accessibility tree

On a Mac with an active desktop, WebGL2, Xcode command line tools and
an existing Accessibility grant for the calling environment, run from the
repository root using the [test toolchain](../README.md#command-line).

```sh
npm ci --prefix test --ignore-scripts
node test/accessibility/check.mjs
```

The [runner](check.mjs) builds a temporary native executable and packs
the current viewer. It serves the [two mounted viewers](../embedding/host.mjs)
and a synthetic NIfTI ramp on a temporary loopback port with a strict
content security policy. No scan or patient data is needed. The command
does not enable Accessibility, VoiceOver or Safari automation. Exit code 2
indicates a missing macOS environment or Accessibility permission. A timeout,
unexpected tree or unavailable WebGL2 fails the test.

[The observer](WebView.m) starts one child with a nonactivating, nonpersistent
WKWebView. It reads the macOS accessibility (AX) tree rooted in that child's
document. It watches only the two native frame sliders for value changes.
The [test page](probe.mjs) sends synthetic keys within the document and
waits for the observer between steps. No system keystrokes are sent.

- Confirm opposite left and right labels across mounts, isolated focus,
  shortcuts and high-priority AX custom descriptions. Right moves the
  first volume from 122 to 123. Seeking to frame index 1 gives 1123 and
  the first slider reports frame 2 of 4 through AXValueChanged. The
  second slider remains at frame 1 of 4.
- Check two polite atomic regions. The active keyboard selection has one
  status message. Changing the frame clears it. Verify focus stays on
  the host slider when 3D opens, transfers if a focused slice disappears,
  returns on closing 3D and follows End to Lightbox tile 3. This exercises
  a document where the active element can differ from the CSS focus match.
- Check the central ray through five saturated voxels of 1 mm each. A
  registration shifts x by +1 mm, placing label 9 at the near face. The
  predicted red channel is 255 × (1 − exp(−5)). Green and blue are
  255 × (exp(−1) − exp(−5)). The right posterior superior cut removes the
  front 2.5 mm, leaving 255 × (1 − exp(−2.5)) for all three channels.
  Allow one byte level of rounding. The keyboard picks must report 102
  with label 9 and 122 with label 0, respectively.
- After disposal the host regions must remain and their sliders, panels,
  descriptions and polite regions must be gone.

This measures the installed WebKit framework and AX data exposed to a
client. A value change notification may occur more than once. The test
does not measure spoken announcements, screen reader key routing or
Safari browser behavior. Run the [manual trial](#manual-screen-reader-trial)
and [Safari check](../../docs/guides/embedding.md#verify-the-package-in-a-browser)
separately.
