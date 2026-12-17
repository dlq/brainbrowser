// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { classicNotices, zlibNotice } from "../scripts/classic-notices.mjs";

// Browser CI installs only the test dependencies. Inspect the tracked
// distribution independently of the root build and installed vendor files.
const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const { version, devDependencies } = JSON.parse(read("package.json"));
const { packages } = JSON.parse(read("package-lock.json"));
const target = "build/brainbrowser-" + version;
const inspect = load => classicNotices(load, target, devDependencies, packages);

test("classic notices reach each generated file and cannot be shortened", () => {
  const notices = inspect(read);
  const pako = notices.find(n => n.name === "pako");
  assert.equal(pako.paths.length, 3);
  for (const path of pako.paths) {
    assert.match(read(path), /Jean-loup Gailly and Mark Adler/);
  }
  const translation = notices.find(n => n.name === "nifticlib");
  assert.equal(translation.version, null);
  assert.deepEqual(translation.paths, ["src/brainbrowser/volume-viewer/volume-loaders/nifti1.js",
    target + "/brainbrowser.volume-viewer.min.js"]);
  const phrases = { "three.js": "* Permission is hereby granted", nifticlib: "Robert W. Cox" };
  for (const { name, paths } of notices) {
    for (const file of paths) {
      const phrase = phrases[name] ?? /permission/i;
      const corrupt = read(file).replace(phrase, "shortened");
      assert.throws(() => inspect(path => path === file ? corrupt : read(path)),
        { message: new RegExp("Changed " + name + " notice") });
    }
  }
  assert.throws(() => inspect(path => path === target + "/LICENSE" ? "" : read(path)), /Classic LICENSE/);
  // The former MIT-only banner still passes a search for the word "Zlib".
  assert.throws(() => inspect(path => read(path).replace(
    /\n\n\/\/ \(C\) 1995-2013 [^*]+any source distribution\./, "")), /Changed pako notice/);
});

test("every zlib module in the UMD map must supply the same notice", () => {
  const sources = ["../../src/zlib/a.mjs", "../../src/zlib/b.mjs"];
  const a = "// (C) Example\n// Keep in any source distribution.";
  const parse = b => zlibNotice({ sources, sourcesContent: ["// unrelated\n\n" + a, b] });
  assert.equal(parse(a), a);
  assert.throws(() => parse(""), /Missing Zlib notice/);
  assert.throws(() => parse(a.replace("Example", "Different")), /Different Zlib notice/);
  assert.throws(() => zlibNotice({ sources: [] }), /Missing Zlib sources/);
});
