// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { checkFreshness, initializeFreshness } from "../scripts/docs/freshness.mjs";

const guide = {
  key: "viewer", source: "src/viewer/README.md",
  english: "# Viewer\n\n## Load\nOpen a file.\n\n## Close\nRelease it.",
  french: "# Visionneuse\n\n## Charger\nOuvrez un fichier.\n\n## Fermer\nLibérez-le."
};

function fixture(t, guides = [guide]) {
  const dir = mkdtempSync(join(tmpdir(), "brainbrowser-freshness-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "freshness.json");
  initializeFreshness(guides, { file });
  return {
    file, read: () => readFileSync(file, "utf8"),
    check: (pages, accept) => checkFreshness(pages, { file, accept })
  };
}

test("guide reviews are deterministic and only the named section can be updated", t => {
  const second = { ...guide, key: "demo", source: "docs/guides/demo.md" };
  const { check, read, file } = fixture(t, [guide, second]);
  const original = read();
  assert.equal(fixture(t, [second, guide]).read(), original);
  assert.throws(() => initializeFreshness([guide], { file }), { code: "EEXIST" });
  const pages = [{ ...guide,
    english: guide.english.replace("Open a file.", "Open a local file."),
    french: guide.french.replace("Libérez-le.", "Libérez la ressource.")
  }, second];
  const report = check(pages);
  assert.equal(report.issues.length, 2);
  assert.match(report.issues[0], /viewer#load English changed.*src\/viewer\/README.md:3.*docs\/fr-CA\/viewer.md.in:3/);
  assert.match(report.issues[1], /viewer#close French changed.*accept 'viewer#close'/);
  assert.equal(report.current, 4);
  assert.equal(report.currentPages, 1);
  for (const target of ["", "*", "viewer", "viewer#*", "viewer#missing"]) {
    assert.throws(() => check(pages, target), /Unknown guide section/);
  }
  assert.equal(read(), original);
  assert.equal(check(pages, "viewer#load").issues.length, 1);
  assert.match(check(pages).issues[0], /viewer#close/);
  assert.deepEqual(check(pages, "viewer#close"), { issues: [], current: 6, total: 6, pages: 2, currentPages: 2 });
  assert.equal(read(), fixture(t, pages).read());
});

test("headings in shared code are ignored, duplicate headings match published IDs", t => {
  const example = { ...guide,
    english: "# [Viewer](guide.md)\n\n## `load()`\n\n```sh\n# Comment\n<!-- code -->\n```\n\n## Load",
    french: "# Visionneuse\n\n## Charger\n\n<!-- code -->\n\n## Charger"
  };
  const { read, check } = fixture(t, [example]);
  assert.deepEqual(Object.keys(JSON.parse(read())), ["viewer#viewer", "viewer#load", "viewer#load-1"]);
  const code = example.english.replace("# Comment", "## Different\nrun command");
  assert.deepEqual(check([{ ...example, english: code.replaceAll("\n", "\r\n") }]).issues, []);
  const renamed = { ...example, french: example.french + " un autre fichier" };
  assert.match(check([renamed]).issues[0], /viewer#load-1 French changed/);
});

test("additions, removals and moves leave unrelated sections current", t => {
  const { check, read } = fixture(t);
  const moved = [{ ...guide,
    english: "# Viewer\n\n## Close\nRelease it.\n\n## Load\nOpen a file.",
    french: "# Visionneuse\n\n## Fermer\nLibérez-le.\n\n## Charger\nOuvrez un fichier."
  }];
  assert.equal(check(moved).current, 1);
  assert.match(check(moved).issues[0], /viewer#close reordered/);
  assert.deepEqual(check(moved, "viewer#close").issues, []);
  const edited = [{ ...moved[0], english: moved[0].english.replace("## Close", "## Reset"),
    french: moved[0].french.replace("## Fermer", "## Réinitialiser") }];
  const result = check(edited);
  assert.equal(result.issues.length, 2);
  assert.match(result.issues[0], /viewer#reset added/);
  assert.match(result.issues[1], /viewer#close removed/);
  assert.equal(check(edited, "viewer#reset").issues.length, 1);
  assert.deepEqual(check(edited, "viewer#close").issues, []);
  assert.equal(read(), fixture(t, edited).read());
  assert.equal(check([]).issues.length, 3);
});

test("a review moves only the named section even when neighbouring sections also moved", t => {
  const original = { ...guide, english: "# Viewer\n## A\n## B\n## C", french: "# Visionneuse\n## A\n## B\n## C" };
  const { check, read } = fixture(t, [original]);
  const pages = [{ ...guide, english: "# Viewer\n## C\n## B\n## A", french: "# Visionneuse\n## C\n## B\n## A" }];
  check(pages, "viewer#c");
  assert.deepEqual(Object.keys(JSON.parse(read())), ["viewer#viewer", "viewer#c", "viewer#a", "viewer#b"]);
  assert.deepEqual(check(pages, "viewer#a").issues, []);
});

test("missing translations, misplaced examples and broken fences cannot be approved", t => {
  const other = { ...guide, key: "webview", source: "docs/guides/webview.md" };
  const { check, read } = fixture(t, [guide, other]);
  const original = read();
  for (const edit of [
    { french: "" },
    { french: guide.french.replace("Ouvrez un fichier.", "") },
    { french: guide.french.replace("Ouvrez un fichier.", "Open a file.") },
    { french: guide.french + "\n## Autre" },
    { french: guide.french.replace("## Fermer", "### Fermer") },
    { french: guide.french + "\n<!-- code -->" },
    { french: guide.french + "\n```js\nrun()\n```" },
    { english: guide.english + "\n```js\nrun()" },
    { english: guide.english + "\n~~~sh\n# Hidden heading\n~~~" },
    { english: guide.english + "\n<!-- MRI preview -->",
      french: guide.french.replace("## Charger", "## Charger\n<!-- MRI preview -->") },
    { english: guide.english + "\n```js\nrun()\n```",
      french: guide.french.replace("## Charger", "## Charger\n<!-- code -->") }
  ]) {
    const pages = [{ ...guide, ...edit }, other];
    const report = check(pages);
    assert.match(report.issues[0], /docs\/fr-CA\/viewer.md.in/);
    assert.equal(report.issues.length, 1);
    assert.equal(report.currentPages, 1);
    assert.throws(() => check(pages, "viewer#close"), /viewer/);
    assert.equal(read(), original);
  }
});


test("comments, bookmarks and inline code do not join neighbouring prose", t => {
  const original = { ...guide,
    english: "# Viewer\nOpen<!-- note\nmore -->a file. <a id=\"x\"></A >",
    french: "# Visionneuse\nOpen a file."
  };
  assert.throws(() => fixture(t, [original]), /missing or identical section text/);
});
