# BIDS Explorer replay

Run this optional check from the BrainBrowser root after
[setup](../../README.md). Supply a trusted local BIDS Explorer clone that
contains [10cde4f](https://github.com/dlq/bids-explorer/tree/10cde4f7b747c8ab97c9766cd6238edaafdf1e78).
The checkout can be on a different branch. No host build is required.

```sh
npm run browsers -- chromium webkit
node test/explorer/check.mjs ../bids-explorer chromium webkit
node test/explorer/check.mjs ../bids-explorer --control chromium webkit
```

`--control` also exercises the original NiiVue adapter. It requires
WebGL2 and the existing NiiVue 0.69.0 ESM bundle in that clone's
`node_modules`. The [runner](check.mjs) verifies its SHA-256 before use.
The default replay needs only Git objects from that clone. The
[reference workflow](../../.github/workflows/reference-browsers.yml) runs
that mode in Chromium, Firefox and WebKit. Both modes
use synthetic inputs and intercept all browser requests locally.

## What runs

The test packs and installs the private viewer offline in a temporary
directory. It checks the [test adapter](adapter.mts) against the installed
declarations and the host’s actual `ViewerAdapter` interface with strict
TypeScript. It transpiles the remaining host modules for this trial only.
No host source is added to the packages or written to the host checkout.

The host custom element opens a synthetic functional scan through its own
dataset tree, provider, message port and iframe. Its position form,
playback, voxel trace, marker and metadata display run unchanged. The
test serves the adapter in place of the prototype's classic BrainBrowser
adapter. It uses RAS-oriented indices for the host's voxel fields, retains
the original storage order for sampling and rejects ambiguous orientations.

At RAS voxel **(9, 17, 8)** the [historical discrepancy](../../docs/research/evidence.md#numeric-comparison)
has these analytical controls. Inside the ellipsoid the expected value is
`20 + i + 2j + 3k + 4t` in stored indices and zero-based frames.

| Case | Stored indices | RAS mm | Value at t = 3 |
| --- | --- | --- | ---: |
| Native | 9, 17, 8 | −14, −7.5, −12 | 99 |
| Reflected | 22, 17, 8 | −76, −7.5, −12 | 112 |
| Permuted | 17, 30, 8 | −107, −16, −12 | 133 |

Both backends must reproduce the readouts across all eight frames and
return to the same point by physical coordinate entry. BrainBrowser
also checks axial pixels, accessible stored indices, a keyboard move and
a pointer pick. A singular transform must leave no viewer iframe.

## Native imaging sidebar

The [sidebar replay](sidebar.mjs) loads the same revision’s imaging and
signal plot clients, CSS and toolbar markup. Two same-origin documents
use a [message bridge](bridge.mjs) in place of the VS Code extension
process. The [test adapter](native.mts) uses the installed viewer and
the host’s own coordinate validation and voxel inspection. The
`--control` run also loads the original NIfTI client with the pinned
NiiVue bundle. All data, screenshots and messages stay in the fixture.

On the reflected 32 × 40 × 24 scan, two valid centres differ by one voxel.
BrainBrowser's default stored centre (16, 20, 12) corresponds to RAS
(15, 20, 12) at X = −64 mm and has value 112. With
[`centerSpace: "rasVoxel"`](../../src/viewer/README.md#choose-a-centre-on-load-and-reset)
the initial and reset selection is RAS (16, 20, 12), X = −62 mm, value
111, matching the original client. Saved and entered points remain exact.

- Enter RAS (9, 17, 8) and check X = −76 mm and the series 100 through
  128 in steps of four at times 0 through 14 seconds. Advance to volume
  4, move one voxel right, and return by physical coordinates.
- Exercise the three singles, three planes together, orientation, crosshair,
  window and colour map, playback and reset. Check the 24-slice coronal
  mosaic, rejection of 25 slices and a captioned PNG.
- With WebGL2, verify the quad, full volume and all eight corners. The
  original client exposes clip depths and camera angles. BrainBrowser
  exposes the [native voxel cut](../../docs/guides/cutaway.md) and camera
  in session state. Rendering correctness is tested separately with
  [analytical rays](../verify-volume3d.mjs). Raster sizes and transfer
  functions can differ between renderers.

The browser bridge delivers the scan in one chunk. The editor trial
below uses the host's own file transport.

## Installed editor trial

From the fork root, use a trusted local checkout containing the same
commit. The editor runs with a disposable profile and no open workspace.

```sh
BB_EXPLORER_SOURCE="$PWD/../bids-explorer" BB_VSCODE_VERSION=stable npm run test:vscode --prefix test
```

To reuse a local installation, set [`BB_VSCODE_EXECUTABLE`](../../docs/guides/webview.md#run-the-integration-check)
in place of the version. The [builder](editor.mjs) reads pinned Git
objects, compiles the original preview manager, Imaging view and sidebar
client in temporary storage, and supplies the [test renderer](native.mts)
at the expected NIfTI entry point. Each case uses a separate synthetic
dataset outside the webviews’ resource roots.
The [extension test](editor.cjs) observes the actual panels and messages.

- Open each URI twice concurrently and require a single panel. Check
  first-frame preview and continuation over the host's 256 KiB reads.
- Use physical coordinates to find the native and reflected landmarks
  in plain NIfTI and gzip respectively. Verify all eight signal values,
  their times, the sidebar canvas and the last frame.
- Capture each PNG in memory. No file picker or screenshot write occurs.
- Stop a 48-frame load at preview and verify the cancellation message
  before the last read. Truncate a separate file by one byte. In both
  cases verify that the controls and plot withdraw the partial result.

### Sidecar timing

The [fixture](metadata.cjs) writes JSON files at the dataset root and in
`sub-01/func`. Explorer’s pinned [inheritance implementation](https://github.com/dlq/bids-explorer/blob/10cde4f7b747c8ab97c9766cd6238edaafdf1e78/src/sources/logicalInheritance.ts)
walks the local directories, reads applicable files and verifies revisions.
The test checks the resolver result and all eight plotted times. The installed
macOS trial gave these results with a 2 s NIfTI header interval.

| Case | Applicable metadata | Sidebar axis | Eighth frame |
| --- | --- | --- | ---: |
| Plain | Image `RepetitionTime` of 1.25 s overrides the root’s 2.5 s | JSON RepetitionTime | 8.75 s |
| Reflected gzip | Irregular `VolumeTiming` takes precedence over inherited `RepetitionTime` | JSON frame times | 9.25 s |
| Missing | Only the sidecar for another task is present | NIfTI header | 14 s |
| Ambiguous | Two applicable files in `func` cause Explorer to withhold all three sources’ values | NIfTI header | 14 s |

The gzip case deliberately supplies conflicting timing to test precedence.
The [editor-to-Rails check](../../docs/guides/webview.md#export-a-synthetic-finding)
uses this case to verify a finding independently of the plot’s time axis.

The [editor workflow](../../.github/workflows/webview.yml) enables the
Explorer trial on Linux for stable VS Code and loopback Code OSS on push
and manual dispatch. The [build helper](metadata-build.mjs) disables archive
reads. Full dataset indexing, archives and production remote transport
still need validation in the host application.

## Progressive input

The [stream trial](stream.mjs) separately exercises the extension’s
`readNiftiStream` and the package’s native stream loader. For NIfTI-1
and NIfTI-2 the response withholds its tail until both the selected
value and the canvas pixel can be read on frame zero. Both must be 87
and become 115 at 14 seconds. A missing final byte rejects the load.
The test explicitly withdraws the host's separate preview on failure
and reapplies its position after successful replacement. The package
does both within one load.

The prototype uses a complete in-memory scan. The native adapter reads
a demand-driven stream and queries [the viewer's resident image](../../src/viewer/README.md#measure-the-loaded-image).
It publishes a provisional selection and waits for a validated series
before sending a trace. No host checkout or default renderer changes.
