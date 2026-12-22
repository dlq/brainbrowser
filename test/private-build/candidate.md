# BrainBrowser private development preview · viewer dev.57

Keep this kit private. It includes geometry dev.37, bilingual documentation
and four synthetic examples. It includes no scans or classic viewer binaries.
Keep the stable build and the frozen evaluation available for rollback.

| Role | Viewer | Geometry | Source commit |
| --- | --- | --- | --- |
| Stable reference | dev.43 | dev.29 | `7b02c3b6d4fa727818a26e9236eb9269eb69973a` |
| Frozen evaluation | dev.53 | dev.37 | `3888a226a79d40d6482b5cde644ae32f7650822b` |
| Previous localization preview | dev.54 | dev.37 | `289e39f4f68e4fcfa366e7f95cac0514e1001870` |
| Localization preview | dev.55 | dev.37 | `0436f37f456ef1038673288f4d9b6b42a167096e` |
| Compatibility preview | dev.56 | dev.37 | `8927b4d3d7be4b88dc64dfb527412b3a15d368e8` |
| This preview | dev.57 | dev.37 | `@REVISION@` |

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
npm install --offline --ignore-scripts --no-audit --no-fund /path/to/kit/docs/brainbrowser-viewer-0.0.0-dev.57.tgz
```

Use `@brainbrowser/viewer/geometry` with this viewer. For a separate
headless project install `docs/brainbrowser-geometry-0.0.0-dev.37.tgz`
instead. Record where you needed help to install, open an image, inspect
a voxel and dispose of the viewer.

## Bilingual review protocol

Use the same fixture in both languages. Review the French procedure first,
without consulting the English result. Record the public-site UI revision
separately from this private preview; do not treat a published dev.53
screen-reader message as evidence for dev.57.

| Task / tâche | Expected / résultat attendu |
| --- | --- |
| Public T1: centre, right arrow, left arrow / centre, flèche droite, flèche gauche | (88, 96, 88): 48; (89, 96, 88): 39; (88, 96, 88): 48 |
| Offline centre, frames 1–4 / centre hors ligne, images 1 à 4 | (24, 24, 24): 144, 160, 176, 192 |
| Offline axial focus, right arrow / focus clavier sur la coupe axiale, flèche droite | (25, 24, 24): 144; focus stays on the canvas |
| Seek image 4, save, change position/frame, restore / image 4, enregistrer, déplacer, rétablir | (25, 24, 24), API index 3, value 192; slider 4; French announcement « Indice de l’image 3 » |
| Change language during playback / changer de langue pendant la lecture | Source, frame, stored voxel, intensity, serialized finding and focus unchanged |
| Reject a truncated synthetic file / refuser un fichier synthétique tronqué | Localized recovery message, no stale value; reopen sample successfully |

Check laterality, axis order, physical millimetres, stored/RAS index spaces,
contrast versus intensity, overlay alignment warnings, accessible control
names and recovery terminology against the actual display. Do not use
personal scans or identifying output.

| Role / rôle | Reviewer, date, revision / personne, date, révision | Decision / décision | Evidence / preuve |
| --- | --- | --- | --- |
| Scientific / scientifique | | Pending / en attente | |
| Canadian French linguistic / linguistique (fr-CA) | | Pending / en attente | |

For each task record the browser, OS, input method, expected and actual
result, pass/fail/untested, and correction or retest owner. The AI-assisted
audit and automated checks are not human approval. See
`docs/design/localization.md` for the complete review record.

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
compare dev.57 and check any differences against dev.43. Follow these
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
