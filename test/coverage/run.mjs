// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { appendFileSync, copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync,
  readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import coverage from "istanbul-lib-coverage";
import instrument from "istanbul-lib-instrument";
import report from "istanbul-lib-report";
import reports from "istanbul-reports";
import { locations, report as summarizeCoverage, trend, verifyLcov } from "./report.mjs";
import { changes } from "./changes.mjs";

const root = resolve(import.meta.dirname, "../..");
const output = join(root, "build/coverage");
const temp = mkdtempSync(join(tmpdir(), "brainbrowser-coverage-"));
const hits = join(temp, "hits");
const sources = new Map();
const sourceMaps = new Map();
const map = coverage.createCoverageMap({});

function run(directory, ...args) {
  execFileSync(process.execPath, args, {
    cwd: join(temp, directory), stdio: "inherit",
    env: { ...process.env, BB_COVERAGE_DIR: hits, BROWSER_ENGINE: "chromium", BB_REQUIRE_WEBGL2: "1" }
  });
}

// Read the working tree, including new tests and modules. Only take tracked
// example files. A local models directory may contain private scans.
function prepare() {
  mkdirSync(hits);
  function copy(...args) {
    const files = execFileSync("git", ["ls-files", "-z", "--cached", ...args], { cwd: root, encoding: "utf8" });
    for (const file of files.split("\0").filter(Boolean)) {
      const path = join(root, file);
      if (!existsSync(path) || !lstatSync(path).isFile()) continue;
      mkdirSync(dirname(join(temp, file)), { recursive: true });
      copyFileSync(path, join(temp, file));
    }
  }
  copy("--", ".nvmrc", "examples", "docs/guides/classic.md", "docs/research/baseline.json");
  copy("--others", "--exclude-standard", "--", "LICENSE", "license-header.txt",
    "package.json", "package-lock.json", "src", "scripts", "test");
  for (const path of ["node_modules", "test/node_modules"]) {
    symlinkSync(join(root, path), join(temp, path), "junction");
  }
  run(".", "test/node_modules/typescript/bin/tsc", "-p", "src/viewer");
}

function instrumentRuntime() {
  const vendor = new Set(["src/brainbrowser/lib/pako.js", "src/brainbrowser/surface-viewer/lib/three.js",
    "src/brainbrowser/workers/gifti-reader.js"]);
  const worker = readFileSync(join(import.meta.dirname, "worker.js"), "utf8");
  for (const dir of ["build/geometry", "build/viewer", "src/brainbrowser", "src/plugins"]) {
    const esm = dir.startsWith("build/");
    for (const name of readdirSync(join(temp, dir), { recursive: true }).sort()) {
      const file = dir + "/" + name.replaceAll("\\", "/");
      if (!file.endsWith(esm ? ".mjs" : ".js") || vendor.has(file)) continue;
      const path = join(temp, file);
      const code = readFileSync(path, "utf8");
      const tool = instrument.createInstrumenter({
        esModules: esm, coverageGlobalScope: "globalThis", coverageGlobalScopeFunc: false
      });
      const measured = tool.instrumentSync(code, file);
      sources.set(file, code);
      if (esm) sourceMaps.set(file, JSON.parse(readFileSync(path + ".map", "utf8")));
      // Include files with zero hits. Rebuild both bundles from exactly
      // these scripts so source and bundle hits share a denominator.
      map.addFileCoverage(tool.lastFileCoverage());
      writeFileSync(path, file.endsWith(".worker.js") ? worker + measured : measured);
    }
  }
  run(".", "scripts/build-classic.mjs");
}

function summarize() {
  const files = readdirSync(hits);
  for (const file of files) map.merge(JSON.parse(readFileSync(join(hits, file))));
  const context = report.createContext({ dir: output, coverageMap: map, sourceFinder: file => sources.get(file) });
  for (const format of ["html", "json-summary", "lcovonly", "text-summary"]) reports.create(format).execute(context);
  const read = file => readFileSync(file, "utf8");
  const counts = JSON.parse(read(join(output, "coverage-summary.json")));
  verifyLcov(read(join(output, "lcov.info")), counts);
  const saved = path => path && JSON.parse(read(path));
  const base = saved(process.env.BB_COVERAGE_BASE);
  const baseRevision = process.env.BB_COVERAGE_REVISION;
  const { failures, markdown } = summarizeCoverage(counts, base);
  for (const channel of ["node", "page", "worker"]) {
    if (!files.some(file => file.startsWith(channel + "-"))) failures.push("Missing " + channel + " coverage");
  }
  const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
  const revision = git("rev-parse", "HEAD");
  const dirty = git("status", "--porcelain", "--", "src", "test", "scripts", "package*.json");
  const repo = process.env.GITHUB_REPOSITORY;
  const links = repo && !dirty ? "https://github.com/" + repo + "/blob/" + revision + "/" : "../../";
  const diff = process.env.BB_COVERAGE_DIFF || (dirty && "HEAD");
  const comparison = diff && changes(root, diff);
  const { uncovered, patch } = locations(map, sourceMaps, links, comparison?.lines);
  const recent = dirty ? { history: [] } :
    trend(counts, revision, base, baseRevision, saved(process.env.BB_COVERAGE_HISTORY));
  const patchReport = patch ? "### Source changes since " + comparison.revision + "\n\n" + patch : "";
  const versions = JSON.parse(read(join(temp, "test/package.json"))).devDependencies;
  const summary = [
    "## Runtime coverage at " + revision + (dirty ? " (local edits)" : ""),
    "Node " + process.version + ", Chromium " + read(join(temp, "chromium-version")) +
      ", Playwright " + versions.playwright + ", TypeScript " + versions.typescript +
      ", istanbul-lib-instrument " + versions["istanbul-lib-instrument"],
    base ? "Compared with " + (baseRevision || "local baseline") + "." :
      "No base report available.",
    markdown, recent.markdown, patchReport
  ].filter(Boolean).join("\n\n") + "\n";
  writeFileSync(join(output, "uncovered.md"), uncovered);
  writeFileSync(join(output, "history.json"), JSON.stringify(recent.history, null, 2) + "\n");
  writeFileSync(join(output, "report.md"), summary);
  console.log(summary);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
  console.log("Report written to", join(output, "index.html"));
  assert.equal(failures.length, 0, failures.join(", "));
}

try {
  prepare();
  instrumentRuntime();
  const preload = "./coverage/collect.cjs";
  const tests = readdirSync(join(temp, "test")).filter(file => file.endsWith(".test.mjs"));
  run("test", "--require", preload, "--test", ...tests);
  run("test", "--require", preload, "--expose-gc", "benchmark-retention.mjs");
  run("test", "run-qunit.cjs");
  summarize();
} finally {
  rmSync(temp, { recursive: true, force: true });
}
