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
The default replay needs only Git objects from that clone. Both modes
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

## Progressive input

The [stream trial](stream.mjs) separately exercises the extension’s
`readNiftiStream` and the package’s native stream loader. For NIfTI-1
and NIfTI-2 the response withholds its tail until both the selected
value and the canvas pixel can be read on frame zero. Both must be 87
and become 115 at 14 seconds. A missing final byte rejects the load.
The test explicitly withdraws the host's separate preview on failure
and reapplies its position after successful replacement. The package
does both within one load.

The iframe adapter requires a complete in-memory scalar image for
synchronous value reads. The streamed tests use decoded synthetic bytes.
This leaves remote transport, archives, deployed VS Code integration,
host approval and any default viewer change outside this rehearsal.
