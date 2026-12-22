# Canadian English and French documentation

Readers should be able to follow the same instructions in either language
and recover the same measurement. Use Canadian English (`en-CA`) and
Canadian French (`fr-CA`) for the public site and offline guide. The first
French edition was prepared with AI assistance. Its translation baseline
records the text used for comparison. **Francophone scientific and linguistic
review is still open.**

## Update a translation

1. Run `npm run setup` from the repository root to install the pinned tools,
   then `node scripts/docs.mjs status`. Each guide key combines a page name
   with its English heading ID. Renaming a heading can produce both a removed
   key and an added key. Preserve the old bookmark and review both changes.
2. Edit the [source and translation together](pages.md#maintain-both-languages).
   For example, `examples#playback` pairs **Playback** in
   [examples.md](../guides/examples.md) with **Lecture** in
   [examples.md.in](../fr-CA/examples.md.in). Compare the task, control labels,
   numbers, units and caveats. If only one language needs a correction,
   explain why in the pull request.
3. Review the diff and rerun `node scripts/docs.mjs status`. Use
   `node scripts/docs.mjs accept 'page#section'` with the exact key of
   each section you checked. For the playback example, run

```sh
node scripts/docs.mjs accept 'examples#playback'
node scripts/docs.mjs check
```

The `status` command lists outstanding work. The `check` command also exits
with a failure when it finds any. The Pages workflow runs it on pull requests
and before publication. Both commands check the public and offline templates
in a temporary directory. They do not require private archives.

Resolve outstanding issues before publication. Inspect the diff for
`docs/fr-CA/freshness.json` and include only the reviewed baseline changes
with the source edits. Never regenerate the whole baseline to silence a failure.
The [section check](../../scripts/docs/freshness.mjs) tracks both languages
and the placement of shared examples. It flags missing section text and
whole passages copied unchanged from the other language. The [technical
checks](../../scripts/docs/facts.mjs) compare the guide’s claims with the
package versions, NIfTI versions, file picker, memory and sample limits,
and slice navigation keys. They also flag known misleading French terms in
prose and catalogues. Check what each key does in the running example. If the code inside an example changes,
check the surrounding instructions even when its section stays current.
Run the [public and offline checks](../../test/README.md#library-consumers)
and try the changed task in both languages. A passing check establishes
consistency with the baseline. Only people can approve the scientific
meaning and the language.

## Add a viewer language

The [private viewer](../../src/viewer/README.md#change-the-viewer-language)
uses a catalogue per mount. The public-site language links reload the page.
A host can switch an open image in place with `viewer.setLocale`. The
[examples](../../examples/consumer/viewer.mjs) load French only on a French
page. Keep private image names, paths and metadata out of catalogues.

1. In a project with the viewer installed, save the English template to
   a new file. Run this once before translating.

```sh
node --input-type=module -e 'import { enCA } from "@brainbrowser/viewer/locales"; console.log(JSON.stringify(enCA, null, 2))' > messages.json
```

2. Translate values, including instructions, recovery messages and the
   seconds unit. Keep each key and its named placeholders. For example,
   `storedVoxel` takes `{coordinates}`, `{frame}` and `{value}`. Position them
   where the language needs them. Keep sentences in plain text. Do not
   translate anatomical axis identifiers, keys in stored findings or API names.
3. For a TypeScript object use `satisfies ViewerMessages`. For JSON,
   validate the loaded object with `createViewerLanguage(tag, messages)`.
   It also checks placeholders at runtime. Load only the selected language,
   then call `viewer.setLocale(tag, messages)`. Test that invalid input
   leaves the current viewer usable. Language review is still necessary
   when the keys and placeholders match.
4. Verify the selected voxel and overlay values on an asymmetric image in
   slices, Lightbox and 3D. Check keyboard focus during playback. For
   right-to-left scripts verify the **visual** order of coordinates, minus
   signs and exponents. Confirm that a new display language leaves the
   serialized finding unchanged.
5. Use `duration` for a relative offset in seconds. Use `dateTime` only
   for an absolute instant provided by the host. Supply a time zone and
   check instants on both sides of local midnight. Displaying a date from
   a scan can reveal personal information. Use synthetic times for review.

To change the built-in catalogues, edit [English](../../src/viewer/english.mts)
and [French](../../src/viewer/french.mts) together and include [error text](errors.md#localized-error-events).
Run `npm run test:unit` for [catalogue and formatting checks](../../test/viewer-language.test.mjs)
and `npm run test:browser` for [live switching](../../test/verify-localization.mjs).
The dev.55 French viewer messages were prepared with AI assistance.

## Shared glossary

Write directly to the reader. Use **vous** in French instructions and an
infinitive for actions such as **Enregistrer**. Match the label the reader
will see. In English prose use *colour*, *centre*, *grey*, *neighbour*,
*behaviour*, *millimetre* and *licence* as a noun. Preserve identifiers
such as `colorMap`, filenames such as `LICENSE`, commands, literal errors,
JSON keys and code in both editions.

| Canadian English | Français canadien | Usage |
| --- | --- | --- |
| scan, image | image, volume d’imagerie | Use *acquisition* for the act of scanning. Specify the source dataset when a frame is also discussed. |
| T1-weighted MRI | IRM pondérée en T1 | The control reads **IRM T1**. |
| resting-state fMRI | IRMf au repos | Keep both fMRI and IRMf searchable. |
| slice, linked slices | coupe, coupes liées | Specify axial, sagittal or coronal when it matters. |
| crosshair | réticule | Use *curseur* for a slider. |
| keyboard focus, focused slice | focus clavier, coupe ayant le focus clavier | Focus is not activation, pointer position or voxel selection. |
| focus indicator, selection | indicateur de focus clavier, sélection | Distinguish the focused control from the selected voxel or tile. |
| voxel, stored indices | voxel, indices de stockage | Indices follow the file’s axis order and start at zero. |
| RAS-oriented voxel indices | indices de voxel réorientés selon RAS | `rasVoxel` is an index space, not physical millimetres. |
| world coordinates | coordonnées physiques | Give the space and units, for example RAS in millimetres. |
| frame, time series | image de la série, série temporelle | Use *image* for short controls. Not all 4D series are temporal. |
| frame number, frame index | numéro de l’image dans la série, indice de l’image dans la série | Playback starts at 1; the API and paired QC frame-index control start at 0. |
| signal, intensity | signal, intensité | Distinguish a sample from its colour on screen. |
| finding, saved finding | mesure, mesure enregistrée | The record includes the source revision and selection. |
| registration, registered images | recalage, images recalées | Matching dimensions alone cannot establish alignment. |
| displacement field | champ de déplacement | Specify direction and units. |
| overlay, segmentation boundaries | superposition, contours de segmentation | Identify the layer being measured. |
| label map, label boundaries, filled labels | carte d’étiquettes, contours des régions, régions remplies | Keep the existing control labels and distinguish categorical labels from scalar intensities. |
| checkerboard, flicker | damier, alternance | Two modes for comparing images. |
| quality control | contrôle de qualité | Include QC in search terms. |
| cortical mesh, vertex | maillage cortical, sommet | Distinguish a mesh vertex from a voxel. |
| 3D cutaway | rendu 3D en coupe | The control reads **Coupe 3D**. |
| lightbox | mosaïque | Preserve the API value `lightbox`. |
| viewer, host application | visionneuse, application hôte | Name the component responsible for each action. |
| package, archive | paquet, archive | The local archive has the extension `.tgz`. |
| mount, unmount, dispose | monter, démonter, libérer les ressources | Keep the method name `dispose()`. |
| loading, playback | chargement, lecture | **Play** is **Lecture**. |
| restore, reset | rétablir, réinitialiser | Restore a saved selection or reset to defaults. |

Use a decimal comma in French prose and retain literal program output in
examples. Keep coordinate triples unambiguous by quoting the program’s
tuple as code. Propose glossary changes with a real example from a guide
or control. Update affected labels, accessible names and search terms together.

## Review before a major release

Record human sign-off for both roles against the exact documentation
revision. A reviewer with both competencies can cover both roles. For an
AI-assisted draft, identify the affected sections and the assistance used.
Use public examples or synthetic data. Keep private findings and scans out
of translation tools and review records.

- **Francophone neuroimaging reviewer** — Follow the French instructions
  without referring to the English first. Compare the resulting voxel,
  laterality, frame, units and value with the English procedure. In the
  [synthetic example](../guides/installation.md#verify-an-installation),
  verify 144 at (24, 24, 24) on image 1 and 192 on image 4. Check that
  warnings about registration and interpretation survive translation.
- **Canadian French language reviewer** — Compare both renderings in context.
  Check idiom, terminology, numbers, links, search terms, accessible names,
  errors and recovery instructions. Exercise the public and offline editions.
  Record the English-only canvas announcements of frozen dev.53 separately.
  In dev.57, check the French announcements and verify the spoken order
  of coordinates, image numbers and decimal values. Use the [manual accessibility trials](../../test/accessibility/README.md#manual-release-checklist)
  to evaluate actual speech.

### Review record

Copy this record into the [private release evidence](../../PLANS.md#record-the-outcome).
Use one row per role. Leave unfinished work pending. Recheck affected
sections after corrections and record the revision that passed.

- Candidate and documentation commit, editions tested, browser and OS
- Sections, tasks and fixtures covered, exclusions and AI assistance
- Expected and observed results, corrections, remaining issues and owner

| Role | Reviewer and date | Decision (pending, changes requested, approved) | Evidence and retest revision |
| --- | --- | --- | --- |
| Scientific | | Pending | |
| Linguistic | | Pending | |
