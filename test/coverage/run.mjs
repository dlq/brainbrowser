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

const root = resolve(import.meta.dirname, "../..");
const output = join(root, "build/coverage");
const temp = mkdtempSync(join(tmpdir(), "brainbrowser-coverage-"));
const hits = join(temp, "hits");
const sources = new Map();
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
  copy("--", "examples");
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
  const groups = [
    ["Geometry", "build/geometry/", 95, 93],
    ["Viewer", "build/viewer/", 92, 89],
    ["Classic", "src/brainbrowser/", 80, 70],
    ["Plugins", "src/plugins/", 93, 84]
  ];
  const rows = ["| Runtime | Lines | Branches | Functions |", "| --- | ---: | ---: | ---: |"];
  const failures = ["node", "page", "worker"]
    .filter(source => !files.some(file => file.startsWith(source + "-")))
    .map(source => "Missing " + source + " coverage");
  function row(name, group) {
    rows.push("| " + name + " | " + [group.lines, group.branches, group.functions].map(m => m.pct + "%").join(" | ") + " |");
  }
  for (const [name, prefix, lines, branches] of groups) {
    const group = coverage.createCoverageSummary();
    for (const file of map.files().filter(file => file.startsWith(prefix))) {
      group.merge(map.fileCoverageFor(file).toSummary());
    }
    for (const [metric, floor] of Object.entries({ lines, branches })) {
      if (!(group[metric].total && group[metric].pct >= floor)) failures.push(name + " " + metric + " below " + floor + "%");
    }
    row(name, group);
  }
  row("Total", map.getCoverageSummary());
  const summary = rows.join("\n") + "\n";
  console.log(summary);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
  const context = report.createContext({ dir: output, coverageMap: map, sourceFinder: file => sources.get(file) });
  for (const format of ["html", "json-summary", "lcovonly", "text-summary"]) reports.create(format).execute(context);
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
