// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { checkFacts, checkFrenchTerminology } from "../scripts/docs/facts.mjs";

function check(key, english, french) {
  return checkFacts([{ key, source: `docs/guides/${key}.md`, english, french }]);
}

const english = "Choose `.nii` or `.nii.gz` for NIfTI-1 and NIfTI-2.\n\nDefault **256 MiB**. Example 400 MiB.";
const french = "Choisissez `.nii` ou `.nii.gz` pour NIfTI-1 et NIfTI-2.\n\nLimite de **256 Mio**. Exemple de 400 Mio.";

test("a 512 MiB EN limit conflicts with the loader even when FR is correct at 256 Mio", () => {
  assert.deepEqual(check("formats", english, french), []);
  const errors = check("formats", english.replace("256", "512"), french);
  assert.equal(errors.length, 1);
  assert.match(errors[0], /docs\/guides\/formats\.md.*maxBytes.*256 MiB.*512 MiB/);
  const both = check("formats", english.replace("256", "512"), french.replace("256", "512"));
  assert.equal(both.length, 2, "agreeing translations can still contradict the implementation");
  assert.match(both[1], /fr-CA\/formats\.md\.in.*256 Mio.*512 Mio/);
  assert.deepEqual(check("dicom", "512 MiB", "512 Mio"), []);
});

test("picker extensions and NIfTI versions are independent of other file types", () => {
  assert.deepEqual(check("troubleshooting", english + "\n\nUse `.mjs`.", french), []);
  const errors = check("formats", english, french.replace(".nii.gz", ".hdr").replace("NIfTI-2", "NIfTI-3"));
  assert.equal(errors.length, 2);
  assert.match(errors[0], /file picker extensions.*\.nii\.gz.*\.hdr/);
  assert.match(errors[1], /NIfTI versions.*NIfTI-2.*NIfTI-3/);
});

const en = `| Key | Action |
| --- | --- |
| Arrow keys | Move |
| Page Up or Page Down | Step |
| Home or End | Jump |

4,096 frames, up to 4,096 evenly spaced frames`;
const fr = `| Touche | Action |
| --- | --- |
| Flèches | Déplacer |
| Page préc. ou Page suiv. | Avancer |
| Début ou Fin | Aller |

4\u202f096 images, au plus 4 096 images`;

test("the shortcut table must cover the viewer's slice keys in each language", () => {
  assert.deepEqual(check("controls", en, fr), []);
  const errors = check("controls", en, fr.replace("Début ou Fin", "Entrée"));
  assert.equal(errors.length, 1);
  assert.match(errors[0], /fr-CA\/controls.*slice shortcuts.*Home.*Entrée/);
});

test("both localized cap spellings track sampleSeries, including repeated claims", () => {
  assert.deepEqual(check("controls", en, fr), []);
  assert.match(check("controls", en, fr.replace("4 096", "2 048"))[0], /maxSamples.*4096.*2048/);
});

test("install archive names follow each package and allow historical comparisons", () => {
  for (const id of ["viewer", "geometry"]) {
    const { version } = JSON.parse(readFileSync(new URL(`../src/${id}/package.json`, import.meta.url)));
    const file = `brainbrowser-${id}-${version}.tgz`;
    const stale = `brainbrowser-${id}-0.0.0-dev.1.tgz`;
    const key = id === "geometry" ? "geometry" : "installation";
    assert.deepEqual(check(key, "npm install ./" + file, file), []);
    const errors = check(key, file, file + " " + stale);
    assert.equal(errors.length, 1);
    assert.ok(errors[0].includes(file) && errors[0].includes(stale));
    assert.deepEqual(check("migration", stale, stale), []);
  }
});

test("French focus and physical coordinates must not be described as cursor position or world coordinates", () => {
  const file = "guide.md.in";
  assert.deepEqual(checkFrenchTerminology("Placez le focus clavier sur une coupe. Coordonnées physiques.", file), []);
  assert.equal(checkFrenchTerminology("Placez le curseur sur une coupe avec Tab.", file).length, 1);
  assert.equal(checkFrenchTerminology("Activez **une coupe** avec Tab.", file).length, 1);
  assert.equal(checkFrenchTerminology("Les coordonnées du monde restent fixes.", file).length, 1);
  assert.deepEqual(checkFrenchTerminology("Activer la superposition.\n", file), []);
});
