# BrainBrowser private development preview · viewer dev.54

Keep this kit private. It includes geometry dev.37, bilingual documentation
and four synthetic examples. It includes no scans or classic viewer binaries.
Keep the stable build and the frozen evaluation available for rollback.

| Role | Viewer | Geometry | Source commit |
| --- | --- | --- | --- |
| Stable reference | dev.43 | dev.29 | `7b02c3b6d4fa727818a26e9236eb9269eb69973a` |
| Frozen evaluation | dev.53 | dev.37 | `3888a226a79d40d6482b5cde644ae32f7650822b` |
| This preview | dev.54 | dev.37 | `@REVISION@` |

## Try it offline

Compare the ZIP's SHA-256 with the value supplied separately by the builder.
The archive is unsigned. Extract it into a new folder. In the directory
containing this README, run `shasum -a 256 -c SHA256SUMS` on macOS or
`sha256sum -c SHA256SUMS` on Linux. Stop if any file differs.

With Node 24.24.0, run `node docs/serve.mjs`. Open the
[local examples](http://127.0.0.1:8012/examples/) in the same browser
you use for work. Stop the server with Ctrl+C when finished.

- [ ] **First image.** Check for voxel (24, 24, 24) with value 144.
  Drag the crosshair and try the arrow keys. The three panels and readout
  should stay in sync. Close the scan and load the sample again.
- [ ] **Playback.** At the centre, step through frames 1–4. Expect 144, 160,
  176 and 192. Play from frame 1 and check that playback stops at frame 4.
- [ ] **Language.** Open the [French example](http://127.0.0.1:8012/fr/examples/).
  With a screen reader, focus a slice and check the orientation, voxel
  value and keyboard instructions in French. Compare the same selection
  with the English example.
- [ ] **Findings.** Save a point, move away and restore it. Check that both
  the stored voxel and value return to what you saved.
- [ ] **Recovery.** Try a truncated synthetic file, then reload the
  sample. Confirm there is one useful message, no old result and no
  file name in the status. Verify the centre again. Do not use a real scan.

For an embedding trial start with the [local quick start](http://127.0.0.1:8012/getting-started.html).
In an isolated project, substitute the absolute path to this kit.

```sh
npm install --offline --ignore-scripts --no-audit --no-fund /path/to/kit/docs/brainbrowser-viewer-0.0.0-dev.54.tgz
```

Use `@brainbrowser/viewer/geometry` with this viewer. For a separate
headless project install `docs/brainbrowser-geometry-0.0.0-dev.37.tgz`
instead. Record where you needed help to install, open an image, inspect
a voxel and dispose of the viewer.

## Rebuild from matching source

The `source.commit` field of `inventory.json` identifies the exact Git
revision. The inventory describes the build checkout, including classic and
demo inputs. Its two package hashes correspond to the files under `docs/`
with the same filenames. Use the [matching source](https://github.com/dlq/brainbrowser/tree/@REVISION@)
or ask the builder for that revision if it is only available locally.
See `LICENSE`, `CITATION.cff`, `SECURITY.md`, the notices under `notices/` and the
[credits](http://127.0.0.1:8012/support.html#source-and-license).

From a clean clone with the ZIP outside it, use Node 24.24.0, npm 11.21.3
and Python 3.9 or later. Setup needs the locked dependencies. The last
command rebuilds the kit and compares every byte without extracting it.

```sh
git checkout --detach @REVISION@
npm run setup
npm run test:release
python3 -I test/private-build/candidate.py --verify /path/to/kit.zip
```

## Independent checks in the source checkout

Keep the same device, fixtures and settings between runs. Use the Git
revisions above in separate checkouts. Start with the same task on dev.53,
compare dev.54 and check any differences against dev.43. Follow these
protocols in the preview checkout.

- [ ] **Anatomy.** Have an independent reviewer inspect T1 landmarks,
  laterality and MGZ labels using `test/registration/README.md`. Follow the
  fixture instructions and record any discrepancy in voxel and world coordinates.
- [ ] **Accessibility.** Follow both manual trials in `test/accessibility/README.md`
  with a keyboard and a screen reader. Record focus and actual announcements.
  Check reflow, forced colours, non-colour cues and pointer alternatives.
- [ ] **Graphics.** Repeat the volume camera regression from
  `docs/guides/benchmark-viewer.md` on a discrete GPU. Check picking, slice
  fallback, physical sleep and resume, and each panel of the exported PNG.
- [ ] **Rollback.** Follow `docs/guides/migration.md`. Reopen saved findings
  with each build and restore the original archive and lockfile.

Record the date, commit, ZIP hash, OS, browser, hardware, input method,
fixture and step. For each check write expected result, observed result and
**pass**, **fail** or **untested** with a reason. Keep any report private
and omit identifiers, scan files and sensitive screenshots. A successful
rebuild leaves the independent checks open.
