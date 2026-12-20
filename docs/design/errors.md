# Error handling and recovery

The dev.53 review follows failures from the library into the three
[consumer examples](../guides/examples.md). Host applications control
their own notifications. Keep one visible status per operation, bind it
to the current load and display a measurement only while it remains valid.
The [troubleshooting guide](../guides/troubleshooting.md) explains each
recovery from the user's point of view.

## Localized error events

Starting with private dev.54, a typed viewer error event includes the
original `id`, `stage` and `cause` plus a stable `code` and a localized
`message`. Show the message as plain text. Never display or send the
exception automatically. Use the code to choose a recovery action.

| Code | Check first |
| --- | --- |
| `invalid-options` | Format, compression, loading mode and limits in the host request. |
| `input-limit` | A limit the reader knows was exceeded. |
| `image-read` | Completeness, format and configured limits. A decoder can report the same failure for a truncated or oversized image. |
| `load-failed` | Other load or display failures, including exceptions from the host. |
| `playback-failed` | The current selection and whether playback stopped. |
| `volume-failed` | Whether a valid slice view is still available. |

For a standalone `readScalarImage` rejection, handle cancellation first.
Use `viewerErrorCode(cause)` from the same module instance. For a known
code, `viewerErrorMessage(code, messages)` uses the host’s chosen catalogue,
including after a language change. Keep ordinary thrown exceptions for
developer diagnostics. See the [English](../../src/viewer/error-en.mts)
and [French](../../src/viewer/error-fr.mts) recovery text and
[error tests](../../test/viewer-errors.test.mjs).

## Typed viewer

| Operation | Failure signal | What the host can rely on |
| --- | --- | --- |
| [Open or replace](../../src/viewer/index.mts) | `load()` rejects. The active job can also emit an error at stage `load`. | A preview is provisional. Wait for completion before recording a result. Ignore a superseded job. A fatal redraw after loading can revoke the selection and its sampler. Clear values and disable dependent controls. |
| [Read a stream](../../src/geometry/stream.mts) | Invalid limits, malformed prefixes, corrupt compressed input or early EOF fail the read. Cancellation can interrupt an outstanding read. | A partial frame cannot stand in for the final image. Cancel the reader, release the source and offer a fresh load. Never infer that a failed decode means the scan is too large. |
| [Seek, edit or replay](../../src/viewer/index.mts) | Frame and restore requests can reject. Synchronous display edits can throw. | Restore controls from the last verified selection. If repaint or recovery also fails, handle the resulting load failure once. A stale or unverified finding must never silently select a different partner. |
| [Play](../../src/viewer/playback.mts) | Invalid parameters or immediate clock failures throw. A queued start or later tick can report stage `playback`. | The failed run stops. Read `playing` and the current selection. A rejected cancellation can still throw after the old callback is invalidated. An old run cannot own the new one. |
| [Draw a volume](../../src/viewer/index.mts) | Optional 3D failure can report stage `volume` and restore slices. | Check `volumeMode` and `selection` before offering another action. If the slices cannot be restored, clear the revoked scan. |
| [Export](../../src/viewer/png.mts) | Invalid size or panels, context loss or an encoder failure can reject the export. | Treat only a completed export as a new result. Keep the source view usable where possible. Never substitute a previous PNG. |
| [Edit a surface](../../src/viewer/surface.mts) | Invalid input and rendering engine operations can throw. | Avoid displaying a new measurement until the update succeeds. Release the owned attachment when done. The parent scene belongs to the host. |

A host callback can supply an exception containing private details. The
[installed viewer tests](../../test/verify-embedding.mjs) preserve the cause
for the caller while checking the example's output and console with synthetic
filenames, URLs and tokens. Never copy the cause into status text or a bug
report. Use the [private reporting route](../../SECURITY.md) if necessary.

## Classic viewers

- The [shared loader](../../src/brainbrowser/lib/loader.js) can notify
  page-wide error listeners, dispatch `failedToLoad` and call `onError`.
  It rechecks cancellation between callbacks. Handle a failure once and
  ignore a retired load. [Tests](../../test/loader-test.js) cover replacement
  from inside listeners and a cancelled decoder.
- The [volume loader](../../src/brainbrowser/volume-viewer/modules/loading.js)
  guards callbacks with the active batch. Catch synchronous setup failures
  and use the load's error callback for asynchronous failures. Suppress
  a later notification if the request was replaced.
- The [surface worker queue](../../src/brainbrowser/surface-viewer.js) clears
  worker handlers, releases the slot and drains the queue. A cancelled or
  disposed owner should receive no result. Keep worker exceptions and
  input-specific diagnostics out of page-wide messages.

## Verification scope

Run `npm run test:unit`, `npm run test:browser` and `npm run test:consumer`
after [setup](../../CONTRIBUTING.md#set-up-a-checkout). The [example checks](../../test/consumer-examples.mjs)
cover invalid input followed by retry, temporary and fatal canvas loss,
keyboard focus and status semantics. Synthetic failures cannot establish
which messages a screen reader will speak, how a particular GPU recovers
or which diagnostics a host application records. Repeat the
[manual trials](../../test/accessibility/README.md) in the target environment.
