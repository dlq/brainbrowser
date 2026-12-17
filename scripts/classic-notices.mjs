// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { createHash } from "node:crypto";

// pako's LICENSE contains its MIT text. The port's Zlib notice survives in
// the locked UMD source map, even though the minified script omits it.
export function zlibNotice({ sources, sourcesContent }) {
  let notice;
  for (const [i, path] of sources.entries()) {
    if (!path.includes("/src/zlib/")) continue;
    const block = sourcesContent[i]?.match(/^\/\/ \(C\) [^\n]+(?:\n\/\/[^\n]*)*/m)?.[0];
    assert(block?.endsWith("any source distribution."), "Missing Zlib notice in " + path);
    notice ??= block;
    assert.equal(block, notice, "Different Zlib notice in " + path);
  }
  assert(notice, "Missing Zlib sources in pako map");
  return notice;
}

// Pin complete comment blocks and standalone files so a partial notice in
// both source and build still fails. Review these hashes on vendor updates.
const hashes = {
  pako: "2007386bdc3646f424e26118b5de9b773a048061d4fefd32d714468665d98026",
  sax: "47c5ac825c5bb7132bf5c9665eff7dcc0c8fc6acac9b70263ae197a3e50114d4",
  "three.js": "14af5fe8391b29328bf59a1a0433122e812d319e1849fe941b9bfac5bab9ab9e",
  nifticlib: "8021306198e76a3442762556c017e88a95e53f96e24eb8261c0cd839435e4b11",
  jquery: "d4db9ebe6f29f5168eac45ad713f055623ac5d0dcd5ba92da23d650ae012020d",
  "jquery-ui": "f649025cf65c8dcd8588b0937883ba7a52bdb6d35129464a36a1602eb00250f1"
};

export function classicNotices(read, target, versions, lock) {
  const volume = target + "/brainbrowser.volume-viewer.min.js";
  const surface = target + "/brainbrowser.surface-viewer.min.js";
  assert.equal(read(target + "/LICENSE"), read("LICENSE").trimEnd() + "\n", "Classic LICENSE differs from source");
  function check(name, paths, marker) {
    const sha256 = hashes[name];
    for (const path of paths) {
      let text = read(path);
      if (marker) {
        const start = text.indexOf(marker);
        const end = text.indexOf("*/", start);
        assert(start >= 0 && end > start, "Missing " + name + " notice in " + path);
        text = text.slice(start, end + 2);
        // The classic minifier strips trailing whitespace from three.js.
        if (name === "three.js") text = text.replace(/[ \t]+$/gm, "");
      }
      assert.equal(createHash("sha256").update(text).digest("hex"), sha256,
        "Changed " + name + " notice in " + path);
    }
    if (name === "three.js") return { name, version: "r69 modified", paths, sha256,
      status: "MIT notice verified, review local patches" };
    if (name === "nifticlib") return { name, version: null, paths, sha256,
      status: "Quaternion translation credited, matches 2.0.0 calculation, original revision unknown" };
    const { version, license, integrity } = lock["node_modules/" + name];
    assert.equal(versions[name], version);
    return { name, version, license, integrity, paths, sha256, status: "notice verified" };
  }
  return [
    check("pako", ["src/brainbrowser/lib/pako.js", volume, surface], "/*! pako " + versions.pako + " "),
    check("sax", ["src/brainbrowser/workers/gifti-reader.js", target + "/workers/gifti-reader.js"],
      "/*! sax " + versions.sax + " "),
    check("three.js", ["src/brainbrowser/surface-viewer/lib/three.js", surface], "/*\n* The MIT License"),
    check("nifticlib", ["src/brainbrowser/volume-viewer/volume-loaders/nifti1.js", volume],
      "/*! NIfTI-1 quaternion conversion"),
    check("jquery", ["examples/js/jquery.LICENSE.txt"]),
    check("jquery-ui", ["examples/js/jquery-ui.LICENSE.txt"])
  ];
}
