# Replace viewer panels in a CBRAIN page

The [portal check](../../test/portal/check.mjs) exercises an installed viewer
with the original [CBRAIN browser script](https://github.com/aces/cbrain/blob/d47750c02b71b5d318296af33ef7c7cf9bb30e15/BrainPortal/app/assets/javascripts/cbrain.js).
It can replay synthetic fragments or render the pinned portal's QC responses
with in-memory records. Both modes put two portal screens on the same page.
The application can replace a panel without unloading the surrounding document.
A mount that relies on `pagehide` alone would keep its listeners and reads alive.

## Ownership

Attach one [panel watcher](../../test/portal/panels.mjs) above the targets.
Have a host partial return an element marked `data-brainbrowser` containing
its own `output`. Scope viewer references to the element so the same file
can be opened independently in two panels.

- The watcher scans existing panels and listens for jQuery `new_content`
  events. Inspect the event target itself and descendants. Multiple events
  for the same element create only one mount.
- On replacement, abort the removed panel's signal. Also watch DOM removals
  so an empty response or error without a notification releases its mount.
  Hiding a panel preserves the viewer. Call the returned stop function when
  the page component releases its scope.
- The [host example](../../test/portal/host.mjs) passes the panel signal
  to `viewer.load` and registers its page-wide pause listener with that
  signal. An abort unsubscribes the readout and disposes the viewer.
  The host owns permissions, source resolution and decisions about which
  AJAX responses may replace a panel. Keep those decisions out of viewer code.

## Offline replay

After [installing dependencies and browsers](../../test/README.md#command-line),
run from the root of a BrainBrowser checkout with its history available.
Pass a local CBRAIN checkout containing the Git objects at
[`d47750c02`](https://github.com/aces/cbrain/tree/d47750c02b71b5d318296af33ef7c7cf9bb30e15).
Neither checkout needs to switch branches.

```sh
node test/portal/check.mjs ../cbrain chromium webkit firefox
```

Omit the engine names to run Chromium alone. The test packs and installs
the viewer offline in a temporary directory. It reads three pinned blobs
from CBRAIN using Git, including `cbrain.js` and Chosen. For compatibility
with the legacy jQuery handlers the isolated page uses CBRAIN's Swagger
copy of jQuery 1.8.0 and [historical jQuery UI 1.8.10](https://github.com/aces/brainbrowser/blob/671e08bf3581ed72bcf68114ee867dde4fe713c4/examples/js/jquery-ui-1.8.10.custom.min.js).
These test assets stay outside the packages. Only use the generated ramp
and fixed markup in this replay. Playwright fulfills a closed set of
requests locally and rejects any unexpected URL.

1. The [QC page](https://github.com/aces/cbrain/blob/d47750c02b71b5d318296af33ef7c7cf9bb30e15/BrainPortal/app/views/userfiles/quality_control.html.erb)
   uses `ajax_element` to POST for two panels. The test clicks their links
   in place of the [default partial's inline script](https://github.com/aces/cbrain/blob/d47750c02b71b5d318296af33ef7c7cf9bb30e15/BrainPortal/app/views/userfiles/_default_qc_panel.html.erb).
   The portal's handlers request and insert each viewer. Verify the landmark
   value, a grayscale pixel, independent navigation and hide/show recovery.
2. The [userfile selector](https://github.com/aces/cbrain/blob/d47750c02b71b5d318296af33ef7c7cf9bb30e15/BrainPortal/app/views/userfiles/show.html.erb#L256-L273)
   uses `request_on_change` and `#userfile_viewer`. Select a third viewer
   and switch back to a summary without disturbing either QC panel.
3. Supply 100 simulated jQuery UJS `ajax:success` responses to the left
   form. Its real handler replaces the panel. Hold a playback read until
   the first replacement finishes, verify its cancellation, then allow
   the old response to return. Confirm that the right viewer retains its
   identity and that each pause dispatch reaches exactly the mounted viewers.
4. Empty a panel silently, then stop the watcher twice. Subsequent updates
   must leave zero canvases and zero page-wide pause callbacks.

This mode prints a JSON record with 103 mounts, 103 disposals,
208 pause callbacks and zero stale writes. Chromium also samples heap,
backing storage, DOM nodes and listeners after forced collection every ten
updates. The measurements include page and test instrumentation. Other
engines report an empty memory array.

## Replay the QC controller and templates

For the second mode, add Ruby with ERB and JSON to the test environment.
The CBRAIN checkout must also contain the pinned controller, helper and
userfile view blobs. No Rails installation or application boot is needed.

```sh
node test/portal/check.mjs ../cbrain --templates chromium webkit firefox
```

The [offline renderer](../../test/portal/responses.rb) verifies the Git
object IDs before running the original
[quality_control_panel action](https://github.com/aces/cbrain/blob/d47750c02b71b5d318296af33ef7c7cf9bb30e15/BrainPortal/app/controllers/userfiles_controller.rb#L932-L993),
`submit_button`, `data_link` and `on_click_ajax_replace`. It runs the complete
[QC panel](https://github.com/aces/cbrain/blob/d47750c02b71b5d318296af33ef7c7cf9bb30e15/BrainPortal/app/views/userfiles/_quality_control_panel.html.erb),
default QC and display templates. Models, file status, Rails helpers and
plugin content are stand-ins. Each distinct response is generated once.
The test serves the generated activation script as a same-origin asset
after inserting the fragment and removes the empty inline click handler
and inline style to keep the viewer fixture's strict content security policy.

The browser checks the hidden file IDs, index and navigation buttons
before each of 100 alternating Next and Previous transitions. It simulates
the UJS response event and verifies the resulting display requests in
order. An unsynced third file must show a warning and release its mount.
The final totals are 105 display requests, 105 mounts and disposals,
211 pause callbacks and zero stale writes.

### Same file in both panels

The pinned default partial uses a document-wide `sub_viewer_1` ID for
file 1. With file 1 open on the left, selecting it on the right creates
two elements with that ID. The right panel's script targets the first
element, leaving a link on the right with no canvas or display request.
The test reproduces this failure and retries with a panel-specific ID.
For a custom QC partial use the controller's `@target` and file ID, for
example `sub_viewer_qc_right_panel_1`, consistently for the element ID,
the replacement target and the activation selector. The retry must open
two independently navigable viewers and preserve the first mount.

The scoped ID is a host-side trial in the fixture. CBRAIN is unchanged.
The outer Rails form, UJS transport, asset pipeline, authentication, real
file plugins, network and deployed policies still need a portal trial.
