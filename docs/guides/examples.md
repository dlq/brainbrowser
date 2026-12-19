# Examples

Start with a synthetic four-frame NIfTI. The examples use the same
installed viewer as a host application. No portal, network service or
personal scan is required. [Start the local site](getting-started.md)
to run them in a browser.

## First image

[Open a volume](../../examples/consumer/index.html) and check that the stored
voxel (24, 24, 24) has value **144**. Press and drag in one slice to see all
three crosshairs follow the pointer. Close the scan to dispose the viewer, then reload the
sample or choose a local scalar NIfTI.

[Viewer source](../../examples/consumer/index.mjs) · [Synthetic scan](../../examples/consumer/sample.mjs)

## Playback

[Open playback](../../examples/consumer/playback.html). At the centre,
seek to frame 4 and check for **192**. The slider counts from 1 and
the API counts from 0. Start playback and follow the selected value.

[Playback source](../../examples/consumer/playback.mjs) · [Frame timing](../../src/viewer/README.md#frame-timing)

## Reproducible findings

[Open findings](../../examples/consumer/findings.html). Save the current
selection, click another point and restore the saved finding. Compare
the voxel and measurement with the saved record. Use only the synthetic
sample when sharing this example.

[Findings source](../../examples/consumer/findings.mjs) · [Verify measurements across hosts](../../src/viewer/README.md#portable-findings)

## Reuse the examples

After `npm run docs:build`, run `node build/docs/serve.mjs`. To use only
the examples, copy `examples/consumer/` and add `vendor/` and `LICENSE`
from `build/docs/examples/`. Keep the adjacent viewer and geometry directories in
`vendor/` together. Serve `.mjs` as JavaScript. Keep the license and source
files with the examples. For an existing project, [mount the viewer in
your own application](integrations.md).
