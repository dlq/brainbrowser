// SPDX-License-Identifier: AGPL-3.0-or-later
// Inspect the current private candidates in place. Never extract or execute
// archive members. Only the optional revision lookup invokes an external tool.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { lstatSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { resolve } from "node:path";
import { gunzipSync } from "node:zlib";

const root = resolve(import.meta.dirname, "..");
const maxBytes = 32 * 1024 * 1024;
const sha256 = bytes => createHash("sha256").update(bytes).digest("hex");
const records = new Map();

function read(path) {
  const absolute = resolve(root, path);
  const stat = lstatSync(absolute);
  assert.equal(realpathSync(absolute), absolute, "Unexpected symlink in " + path);
  assert(stat.isFile() && stat.size > 0 && stat.size <= maxBytes, "Invalid candidate file " + path);
  return readFileSync(absolute);
}

function record(path) {
  if (!records.has(path)) {
    const data = read(path);
    records.set(path, { path, bytes: data.length, sha256: sha256(data) });
  }
  return records.get(path);
}

const json = path => JSON.parse(read(path));
const catalog = paths => [...new Set(paths)].sort().map(record);
const digest = files => sha256(JSON.stringify(files));

function files(base, recursive = false) {
  return readdirSync(resolve(root, base), { recursive, withFileTypes: true })
    .filter(item => !item.isDirectory())
    .map(item => resolve(item.parentPath, item.name).slice(root.length + 1).replaceAll("\\", "/"))
    .sort();
}

// The revision names the committed tree. The hashes always describe the
// actual working files, including local edits or newly added sources.
function revision(inputs) {
  const git = args => spawnSync("git", args, { cwd: root, encoding: "utf8" });
  const head = git(["rev-parse", "--verify", "HEAD"]);
  if (head.status !== 0) return { commit: null, differingPaths: null };
  const commit = head.stdout.trim();
  // Query whole dynamically enumerated directories as well as current
  // files. Otherwise deleting a loader before rebuilding hides it from
  // both sides of the comparison.
  const tree = git(["ls-tree", "-rz", commit, "--", "src/brainbrowser", "src/geometry",
    "src/viewer", target, theme, ...inputs.map(file => file.path)]);
  assert.equal(tree.status, 0, "Could not inspect candidate sources at HEAD");
  const blobs = new Map(tree.stdout.split("\0").filter(Boolean).map(row => {
    const [meta, path] = row.split("\t");
    return [path, meta.split(" ")[2]];
  }));
  const algorithm = commit.length === 64 ? "sha256" : "sha1";
  const differingPaths = inputs.filter(({ path, bytes }) => {
    const hash = createHash(algorithm).update("blob " + bytes + "\0").update(read(path)).digest("hex");
    return hash !== blobs.get(path);
  }).map(file => file.path);
  const present = new Set(inputs.map(file => file.path));
  for (const path of blobs.keys()) {
    if (present.has(path)) continue;
    if (/^src\/brainbrowser\/.*\.js$/.test(path) || /^src\/(geometry|viewer)\/[^/]+\.mts$/.test(path) ||
        path.startsWith(target + "/") || path.startsWith(theme + "/")) differingPaths.push(path);
  }
  return { commit, differingPaths: differingPaths.sort() };
}

// npm currently emits short USTAR paths and regular files. Fail closed on
// other tar types, PAX extensions, duplicates, invalid checksums and tails.
function inspectArchive(path, expected) {
  const tar = gunzipSync(read(path), { maxOutputLength: maxBytes });
  const block = 512;
  const names = new Set();
  const members = [];
  let offset = 0;
  while (offset < tar.length && tar[offset]) {
    const header = tar.subarray(offset, offset + block);
    const octal = (start, size) => {
      const field = header.toString("latin1", start, start + size).replace(/[\0 ]+$/, "").trimStart();
      assert(/^[0-7]+$/.test(field), "Invalid tar number in " + path);
      return Number.parseInt(field, 8);
    };
    const checksum = header.reduce((sum, byte, i) => sum + (i >= 148 && i < 156 ? 32 : byte), 0);
    assert.equal(checksum, octal(148, 8), "Invalid tar checksum in " + path);
    assert.equal(header.toString("latin1", 257, 263), "ustar\0");
    assert.equal(octal(100, 8), 0o644, "Unexpected package file permissions");
    assert(header[156] === 48 && !header.subarray(345, 500).some(Boolean), "Expected short regular files");
    const name = header.toString("latin1", 0, 100).replace(/\0+$/, "");
    assert(expected.has(name) && !names.has(name), "Unexpected or duplicate member in " + path);
    names.add(name);
    const size = octal(124, 12);
    offset += block;
    const data = tar.subarray(offset, offset + size);
    const next = offset + Math.ceil(size / block) * block;
    assert(data.length === size && !tar.subarray(offset + size, next).some(Boolean), "Invalid tar payload");
    const local = record(expected.get(name));
    assert.equal(sha256(data), local.sha256, "Stale or modified " + path + " member " + name);
    members.push({ path: name, bytes: size, sha256: local.sha256 });
    offset = next;
  }
  assert.equal(names.size, expected.size, "Missing package files in " + path);
  assert(tar.length % block === 0 && tar.length - offset >= 2 * block &&
    !tar.subarray(offset).some(Boolean), "Invalid end of tar in " + path);
  return members.sort((a, b) => a.path < b.path ? -1 : 1);
}

const inputs = ["LICENSE", "license-header.txt", "package.json", "package-lock.json",
  "src/geometry/package-lock.json", "test/package.json", "test/package-lock.json",
  "scripts/build-classic.mjs", "src/geometry/scripts/prepare-dist.mjs", "scripts/prepare-viewer.mjs",
  ...files("src/brainbrowser", true).filter(path => path.endsWith(".js"))];

function candidate(id) {
  const dir = "src/" + id;
  const manifest = json(dir + "/package.json");
  const { name, version, license } = manifest;
  assert.equal(name, "@brainbrowser/" + id);
  assert(/^[0-9]+\.[0-9]+\.[0-9]+-dev\.[0-9]+$/.test(version), "Expected private candidate version");
  assert.equal(manifest.private, true);
  assert.equal(license, "AGPL-3.0-or-later");
  for (const key of ["dependencies", "optionalDependencies", "bundleDependencies", "bundledDependencies", "peerDependencies"]) {
    assert(!manifest[key], "Unexpected runtime dependency field " + key);
  }
  for (const key of ["preinstall", "install", "postinstall"]) assert(!manifest.scripts?.[key], "Unexpected " + key);
  const expected = new Map([["package/LICENSE", "LICENSE"]]);
  for (const file of ["package.json", "README.md"]) {
    inputs.push(dir + "/" + file);
    expected.set("package/" + file, dir + "/" + file);
  }
  const viewer = id === "viewer";
  for (const group of viewer ? ["geometry", "viewer"] : ["geometry"]) {
    for (const file of files("src/" + group)) {
      if (!file.endsWith(".mts") && !file.endsWith("/tsconfig.json")) continue;
      inputs.push(file);
      const base = file.split("/").at(-1);
      expected.set("package/" + (viewer ? "dist/source/" + group + "/" : "") + base, file);
      if (!base.endsWith(".mts")) continue;
      const output = "dist/" + (viewer ? group + "/" : "") + base.slice(0, -4);
      for (const ext of [".mjs", ".mjs.map", ".d.mts", ".d.mts.map"]) {
        expected.set("package/" + output + ext, dir + "/" + output + ext);
      }
    }
  }
  for (const target of [manifest.types, ...Object.values(manifest.exports)]) {
    assert(target.startsWith("./dist/") && expected.has("package/" + target.slice(2)), "Unknown export " + target);
  }
  const path = "build/" + id + "/brainbrowser-" + id + "-" + version + ".tgz";
  const members = inspectArchive(path, expected);
  return { name, version, license, private: true, ...record(path), members };
}

function requireText(path, ...fragments) {
  const data = read(path).toString("utf8");
  for (const fragment of fragments) assert(data.includes(fragment), "Missing " + fragment + " in " + path);
}

const pkg = json("package.json");
assert.equal(pkg.private, true);
assert(/^\d+\.\d+\.\d+$/.test(pkg.version), "Unexpected classic version");
const target = "build/brainbrowser-" + pkg.version;
const viewers = ["volume", "surface"].map(name => target + "/brainbrowser." + name + "-viewer.min.js");
const workers = files("src/brainbrowser/workers").filter(path => path.endsWith(".js"))
  .map(path => path.replace("src/brainbrowser", target));
const classic = catalog([...viewers, ...workers]);
assert.deepEqual(files(target, true), classic.map(file => file.path), "Unexpected classic assets");
const reader = target + "/workers/gifti-reader.js";
for (const { path } of classic) {
  if (path !== reader) requireText(path, "BrainBrowser v" + pkg.version, "GNU Affero General Public License");
}
const theme = "examples/css/ui-darkness";
const css = theme + "/jquery-ui.min.css";
const images = [...read(css).toString().matchAll(/url\("(images\/ui-[\w.-]+\.png)"\)/g)]
  .map(match => theme + "/" + match[1]);
assert(images.length > 0, "Missing theme images");
assert.deepEqual(files(theme, true), [...new Set([css, ...images])].sort(), "Unexpected UI theme files");
const demo = catalog([css, ...images, ...["jquery", "jquery-ui"].flatMap(name =>
  ["examples/js/" + name + ".min.js", "examples/js/" + name + ".LICENSE.txt"])]);

const lock = json("package-lock.json").packages;
const notices = ["pako", "jquery", "jquery-ui"].map(name => {
  const { version, license, integrity } = lock["node_modules/" + name];
  assert.equal(pkg.devDependencies[name], version);
  const paths = name === "pako" ? ["src/brainbrowser/lib/pako.js", ...viewers] :
    ["examples/js/" + name + ".LICENSE.txt"];
  for (const path of paths) requireText(path, "Permission is hereby granted",
    name === "pako" ? "pako " + version : "OpenJS Foundation");
  return { name, version, license, integrity, paths, status: "notice markers present" };
});
requireText(viewers[1], "three.js authors", "The MIT License");
const sax = lock["node_modules/sax"];
assert.equal(pkg.devDependencies.sax, sax.version);
const xmlPaths = ["src/brainbrowser/workers/gifti-reader.js", reader];
for (const path of xmlPaths) requireText(path, "sax " + sax.version, "Blue Oak Model License",
  "https://blueoakcouncil.org/license/1.0.0");
notices.push(
  { name: "three.js", version: "r69 modified", paths: [viewers[1]], status: "review local patches and MIT notice" },
  { name: "sax", version: sax.version, license: sax.license, integrity: sax.integrity,
    paths: xmlPaths, status: "notice markers present" }
);

const packages = ["geometry", "viewer"].map(candidate);
const source = catalog(inputs);
const content = digest([source, classic, demo, packages.map(pkg => pkg.sha256)]);
const baseline = "docs/research/baseline.json";
const historical = json(baseline);
const report = {
  schemaVersion: 1,
  scope: "private candidates only",
  contentSha256: content,
  source: { ...revision([...source, ...classic, ...demo]), sha256: digest(source), files: source },
  classic, demo, packages, notices,
  historical: { ...record(baseline), commit: historical.commit, guide: "docs/research/inventory.md" },
  outstanding: [
    "Confirm source attribution and redistribution terms for translated NIfTI routines and vendored worker code.",
    "Review matching source, local changes and notice delivery for each proposed distribution.",
    "Review example datasets, icons, colour maps, host libraries and optional codecs separately. They are outside this candidate."
  ]
};
if (process.argv.includes("--check")) {
  assert.deepEqual(report.source.differingPaths, [], "Expected candidate inputs to match the current Git commit");
  console.log("Verified private candidate", content, "at", report.source.commit);
  for (const pkg of packages) console.log(pkg.name, pkg.version, pkg.sha256);
} else {
  console.log(JSON.stringify(report, null, 2));
}
