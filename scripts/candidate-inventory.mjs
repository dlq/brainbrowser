// SPDX-License-Identifier: AGPL-3.0-or-later
// Inspect the current private candidates in place. Never extract or execute
// archive members. --check also verifies a clean TypeScript build.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { lstatSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { resolve } from "node:path";
import { inspectArchive } from "./archive-contents.mjs";
import { lockedDependencies } from "./locked-dependencies.mjs";
import { packageFiles, verifyBuild } from "./package-contents.mjs";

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

const inputs = ["LICENSE", "license-header.txt", "package.json", "package-lock.json",
  "src/geometry/package-lock.json", "test/package.json", "test/package-lock.json",
  "scripts/build-classic.mjs", "src/geometry/scripts/prepare-dist.mjs", "scripts/prepare-viewer.mjs",
  ...files("src/brainbrowser", true).filter(path => path.endsWith(".js"))];

function candidate(id) {
  const dir = "src/" + id;
  const manifest = json(dir + "/package.json");
  const { name, version, license } = manifest;
  const files = packageFiles(root, id, manifest);
  const expected = new Map();
  for (const [name, source] of files) {
    expected.set("package/" + name, record(source).sha256);
    if (!source.startsWith(dir + "/dist/")) inputs.push(source);
  }
  const path = "build/" + id + "/brainbrowser-" + id + "-" + version + ".tgz";
  const members = inspectArchive(path, read(path), expected, maxBytes);
  if (process.argv.includes("--check")) verifyBuild(root, id, files);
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

const dependencies = ["", "src/geometry/", "test/"].flatMap(dir => {
  const path = dir + "package-lock.json";
  return lockedDependencies(path, json(path), json(dir + "package.json"),
    process.argv.includes("--check") ? file => sha256(read(file)) : undefined);
});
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
  classic, demo, packages, notices, dependencies,
  historical: { ...record(baseline), commit: historical.commit, guide: "docs/research/inventory.md" },
  outstanding: [
    "Confirm source attribution and redistribution terms for translated NIfTI routines and vendored worker code.",
    "Review matching source, local changes and notice delivery for each proposed distribution.",
    "Review example datasets, icons, colour maps, host libraries and optional codecs separately. They are outside this candidate."
  ]
};
if (process.argv.includes("--check")) {
  assert.deepEqual(report.source.differingPaths, [], "Expected candidate inputs to match the current Git commit");
  console.log("Verified", dependencies.length, "locked dependency entries and corresponding license evidence");
  console.log("Verified private candidate", content, "at", report.source.commit);
  for (const pkg of packages) console.log(pkg.name, pkg.version, pkg.sha256);
} else {
  console.log(JSON.stringify(report, null, 2));
}
