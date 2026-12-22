// SPDX-License-Identifier: AGPL-3.0-or-later
// Read-only. No publication settings, job logs, host data or archive contents.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { committedInventory } from "./check-private-release.mjs";
import { verifySamples } from "../test/registration/check-samples.mjs";
import references from "../test/private-build/references.json" with { type: "json" };

const systems = ["ubuntu-24.04", "windows-2025", "macos-15"];
const engines = ["chromium", "firefox", "webkit"];
const matrix = (name, values) => values.map(value => name + " (" + value + ")");
// Keep the expected matrix independent of the jobs returned by GitHub. An
// empty or reduced matrix must not silently remove a release check.
export const requiredJobs = {
  "private-build": [...matrix("reproduce", systems), ...matrix("candidate", systems), "frozen", "compare-kits"],
  atlas: ["atlas"],
  pages: ["build", "publish"],
  "geometry-package": ["advisories", "minc-converters", "compare-builds",
    ...matrix("install-and-test", systems.slice(0, 2)), ...matrix("onboarding", systems)],
  "browser-tests": ["safari", ...matrix("qunit", engines)],
  "reference-browsers": ["references", ...matrix("upgrade", engines)],
  webview: matrix("webview", ["ubuntu-22.04, code-oss-loopback",
    ...["ubuntu-22.04", "windows-2025", "macos-15"].flatMap(os => [os + ", stable", os + ", 1.96.0"])])
};
const workflows = Object.keys(requiredJobs);
const result = item => item.conclusion ?? "pending";

// Use the newest push or explicit run for this revision, never a green job
// from another commit, scheduled run or older attempt.
export function selectRuns(runs, commit) {
  return workflows.map(name => runs.filter(run => run.head_sha === commit &&
    run.path === ".github/workflows/" + name + ".yml" &&
    ["push", "workflow_dispatch"].includes(run.event))
    .sort((a, b) => b.id - a.id)[0] ?? { name, conclusion: "missing" });
}

function verdict(states) {
  if (states.some(state => !["success", "missing", "pending", "skipped"].includes(state))) return "failed";
  return states.every(state => state === "success") ? "passed" : "incomplete";
}

export function releaseReport(inventory, samples, runs = [], frozenSamples) {
  const commit = inventory.source.commit;
  assert.match(commit, /^[a-f0-9]{40}$/);
  assert.deepEqual(inventory.source.differingPaths, []);
  const packages = inventory.packages.map(({ name, version, sha256, bytes, private: local }) => {
    assert.equal(local, true);
    const pinned = references.frozen;
    const matchesFrozen = pinned.packages[name] === sha256;
    if (version === pinned[name.split("/")[1]]) assert(matchesFrozen, "Frozen archive changed");
    return { name, version, sha256, bytes, matchesFrozen };
  });
  const selected = selectRuns(runs, commit);
  const ci = selected.map((run, index) => ({
    name: run.name, url: run.html_url, attempt: run.run_attempt, result: result(run),
    missingJobs: requiredJobs[workflows[index]].filter(name => !run.jobs?.some(job => job.name === name)),
    jobs: (run.jobs ?? []).map(job => {
      assert.equal(job.head_sha, commit, "Job belongs to a different source revision");
      return { name: job.name, url: job.html_url, result: result(job),
        exceptions: job.steps.filter(step => result(step) !== "success")
          .map(step => ({ step: step.name, result: result(step) })) };
    })
  }));
  // A successful workflow can still contain a skipped job or source check.
  const checks = {};
  function step(id, workflow, job, title) {
    const run = selected[workflows.indexOf(workflow)];
    const found = run.jobs?.find(item => item.name === job)?.steps.find(item => item.name === title);
    checks[id] = found ? result(found) : "missing";
  }
  for (const os of systems) {
    step("stable-" + os, "private-build", "reproduce (" + os + ")", "Reproduce the stable ZIP and check both consumers");
    step("registry-" + os, "private-build", "candidate (" + os + ")", "Rehearse npm installs on loopback");
  }
  const linux = "candidate (ubuntu-24.04)";
  step("sourceControls", "private-build", linux, "Reject invalid source archives");
  step("sourceDownload", "private-build", linux, "Rebuild the packages from the public source download");
  step("frozenKit", "private-build", "frozen", "Reproduce the frozen evaluation ZIP");
  step("matchingKits", "private-build", "compare-kits", "Require identical evaluation ZIPs on all three platforms");
  step("accessibility", "pages", "build", "Test guides and examples in Chromium, Firefox and WebKit");
  step("installedViewer", "atlas", "atlas", "Verify every scalar in stored and closest RAS order through the installed viewer");
  function verify(input, expected) {
    if (input === undefined) return "missing";
    try {
      verifySamples(input, expected);
      return "success";
    } catch {
      return "failure";
    }
  }
  checks.wholeImage = verify(samples, inventory);
  if (frozenSamples !== undefined) {
    const name = "@brainbrowser/viewer";
    const { commit, viewer, packages } = references.frozen;
    checks.frozenReplay = verify(frozenSamples, {
      schemaVersion: 1, source: { commit, differingPaths: [] },
      packages: [{ name, private: true, version: viewer, sha256: packages[name] }]
    });
  }
  const jobs = ci.flatMap(run => run.jobs);
  const automated = verdict([...Object.values(checks), ...ci.map(run => run.result),
    ...ci.map(run => run.missingJobs.length ? "missing" : "success"), ...jobs.map(job => job.result)]);
  return {
    schemaVersion: 1, distribution: "private", references,
    tested: { commit, contentSha256: inventory.contentSha256, packages },
    automated, checks, ci, jobCount: jobs.length,
    science: checks.wholeImage === "success" ? samples : undefined,
    frozenReplay: checks.frozenReplay === "success" ? frozenSamples : undefined,
    open: ["Independent anatomy and DICOM review", "First-use and screen-reader trials",
      "Discrete GPU and physical sleep/resume", "Attribution, license and example rights review",
      "ACES ownership, registry access, signing, support and confidential reporting"],
    noticeReview: inventory.outstanding
  };
}

const read = file => JSON.parse(readFileSync(file, "utf8"));
function github(repo, commit, localSamples) {
  assert.match(repo, /^[\w.-]+\/[\w.-]+$/);
  const api = path => JSON.parse(execFileSync("gh", ["api", "--method", "GET",
    "repos/" + repo + "/actions/" + path], { maxBuffer: 16 * 1024 * 1024 }));
  const { workflow_runs } = api("runs?head_sha=" + commit + "&per_page=100");
  const runs = selectRuns(workflow_runs, commit).filter(run => run.id);
  for (const run of runs) {
    const data = api("runs/" + run.id + "/jobs?per_page=100");
    assert.equal(data.jobs.length, data.total_count, "Incomplete jobs response");
    run.jobs = data.jobs;
  }
  const atlas = runs.find(run => run.path === ".github/workflows/atlas.yml");
  if (!atlas || localSamples !== undefined) return { runs, samples: localSamples };
  const name = "verified-samples-" + commit;
  const { artifacts } = api("runs/" + atlas.id + "/artifacts?name=" + name);
  if (!artifacts.some(item => item.name === name && !item.expired)) return { runs };
  const dir = mkdtempSync(join(tmpdir(), "brainbrowser-samples-"));
  try {
    execFileSync("gh", ["run", "download", String(atlas.id), "--repo", repo,
      "--name", name, "--dir", dir], { stdio: ["ignore", "ignore", "inherit"] });
    return { runs, samples: read(join(dir, "verified-samples.json")) };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  const { values } = parseArgs({ options: {
    github: { type: "string" }, samples: { type: "string" }, "frozen-samples": { type: "string" }
  } });
  const inventory = committedInventory();
  assert(!execFileSync("git", ["status", "--porcelain"], { encoding: "utf8" }), "Report from a clean checkout");
  const local = values.samples === undefined ? undefined : read(values.samples);
  const { runs, samples } = values.github ? github(values.github, inventory.source.commit, local) : { samples: local };
  const frozen = values["frozen-samples"];
  const report = releaseReport(inventory, samples, runs, frozen === undefined ? undefined : read(frozen));
  console.log(JSON.stringify(report, null, 2));
  if (report.automated === "failed" || (values.github && report.automated !== "passed")) process.exitCode = 1;
}
