// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import test from "node:test";
import { releaseReport, requiredJobs, selectRuns } from "../scripts/release-report.mjs";
import references from "./private-build/references.json" with { type: "json" };
import images from "./registration/sample-digests.json" with { type: "json" };

const { frozen } = references;
const commit = "1".repeat(40);
const viewer = { name: "@brainbrowser/viewer", version: frozen.viewer, sha256: frozen.packages["@brainbrowser/viewer"] };
const inventory = {
  schemaVersion: 1, source: { commit, differingPaths: [] }, packages: [{ ...viewer, private: true }]
};
const samples = {
  schemaVersion: 1, status: "verified", commit, viewer, samplesPerOrder: 91962338, images,
  tools: { python: "3.14.0", numpy: "2.5.5", nibabel: "5.5.0", npm: "11.21.3", node: "v24.24.0" }
};

function fixtures() {
  const job = (name, ...steps) => ({
    head_sha: commit, name, conclusion: "success", steps: steps.map(name => ({ name, conclusion: "success" }))
  });
  return selectRuns([], commit).map(({ name }, id) => {
    let jobs = requiredJobs[name].map(title => job(title));
    if (name === "private-build") jobs = [
      job("candidate (ubuntu-24.04)", "Rehearse npm installs on loopback", "Reject invalid source archives",
        "Rebuild the packages from the public source download"),
      job("frozen", "Reproduce the frozen evaluation ZIP"),
      job("candidate (macos-15)", "Rehearse npm installs on loopback"),
      job("candidate (windows-2025)", "Rehearse npm installs on loopback"),
      ...["ubuntu-24.04", "macos-15", "windows-2025"].map(os =>
        job("reproduce (" + os + ")", "Reproduce the stable ZIP and check both consumers")),
      job("compare-kits", "Require identical evaluation ZIPs on all three platforms")
    ];
    if (name === "atlas") jobs = [job("atlas", "Verify every scalar in stored and closest RAS order through the installed viewer")];
    if (name === "pages") jobs = [job("build", "Test guides and examples in Chromium, Firefox and WebKit"), job("publish")];
    return { name, id: id + 1, head_sha: commit, event: "push", conclusion: "success", jobs,
      path: ".github/workflows/" + name + ".yml" };
  });
}

test("report separates successful automation from release approval and distinguishes frozen bytes from the checkout", () => {
  const report = releaseReport(inventory, samples, fixtures(), { ...samples, commit: frozen.commit });
  assert.equal(report.frozenReplay.commit, frozen.commit);
  assert.equal(releaseReport(inventory, undefined, fixtures(), report.frozenReplay).automated, "incomplete");
  assert.equal(releaseReport(inventory, samples, fixtures(), samples).automated, "failed");
  assert.equal(report.automated, "passed");
  assert.equal(report.jobCount, 34);
  assert.equal(releaseReport(inventory, samples, fixtures(), null).automated, "failed");
  assert.notEqual(report.references.frozen.commit, report.tested.commit);
  assert(report.tested.packages[0].matchesFrozen);
  assert.equal(report.science.samplesPerOrder, 91962338);
  assert.equal(report.distribution, "private");
  assert(report.open.length > 0);
});

test("missing or skipped source verification and pending workflows cannot count as a pass", () => {
  const runs = fixtures();
  assert.equal(releaseReport(inventory, samples).automated, "incomplete");
  assert.equal(releaseReport(inventory, undefined, runs).checks.wholeImage, "missing");
  runs[0].jobs[0].steps[2].conclusion = "skipped";
  const report = releaseReport(inventory, samples, runs);
  assert.equal(report.checks.sourceDownload, "skipped");
  assert.equal(report.automated, "incomplete");
  assert.equal(report.ci[0].jobs[0].exceptions[0].result, "skipped");
  runs[0].jobs[0].steps.splice(2, 1);
  assert.equal(releaseReport(inventory, samples, runs).checks.sourceDownload, "missing");
});

test("a reduced successful matrix still reports the missing check", () => {
  const runs = fixtures();
  const browsers = runs.find(run => run.name === "browser-tests");
  browsers.jobs = browsers.jobs.filter(job => job.name !== "safari");
  const report = releaseReport(inventory, samples, runs);
  assert.equal(report.automated, "incomplete");
  assert.deepEqual(report.ci.find(run => run.name === browsers.name).missingJobs, ["safari"]);
});

test("keep the newest matching attempt, surface job failures and refuse foreign evidence", () => {
  const runs = fixtures();
  const replacement = { ...runs[0], event: "workflow_dispatch", id: 90, conclusion: null };
  runs.push(replacement, { ...runs[0], id: 91, event: "schedule" }, { ...runs[0], id: 92, head_sha: frozen.commit });
  assert.equal(releaseReport(inventory, samples, runs).automated, "incomplete");
  replacement.conclusion = "failure";
  assert.equal(releaseReport(inventory, samples, runs).automated, "failed");
  replacement.jobs[0].head_sha = frozen.commit;
  assert.throws(() => releaseReport(inventory, samples, runs), /different source/);
});

test("mismatched scientific evidence is withheld and changed packages cannot reuse the frozen version", () => {
  const res = releaseReport(inventory, { ...samples, commit: frozen.commit }, fixtures());
  assert.equal(res.automated, "failed");
  assert.equal(res.science, undefined);
  assert.throws(() => releaseReport({ ...inventory, packages: [{ ...viewer, private: true, sha256: "0".repeat(64) }] }),
    /Frozen archive changed/);
});

test("the separated frozen reproduction must succeed independently", () => {
  const runs = fixtures();
  const frozenJob = runs[0].jobs.find(job => job.name === "frozen");
  frozenJob.steps[0].conclusion = "failure";
  assert.equal(releaseReport(inventory, samples, runs).checks.frozenKit, "failure");
  assert.equal(releaseReport(inventory, samples, runs).automated, "failed");
  runs[0].jobs = runs[0].jobs.filter(job => job !== frozenJob);
  const missing = releaseReport(inventory, samples, runs);
  assert.equal(missing.checks.frozenKit, "missing");
  assert.deepEqual(missing.ci[0].missingJobs, ["frozen"]);
});
