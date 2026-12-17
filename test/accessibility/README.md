# Check the macOS accessibility tree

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
Safari browser behavior. Keep the [manual trial and Safari check](../../docs/guides/embedding.md#verify-the-package-in-a-browser)
as separate release checks.
