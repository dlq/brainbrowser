// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import coverage from "istanbul-lib-coverage";
import instrument from "istanbul-lib-instrument";
import { changes } from "./coverage/changes.mjs";
import { locations, report, trend, verifyLcov } from "./coverage/report.mjs";

function counts(hit) {
  const metric = { total: 1, covered: hit, skipped: 0, pct: hit * 100 };
  return { lines: metric, statements: metric, branches: metric, functions: metric };
}

test("coverage cross-checks the records even when the LCOV totals look right", () => {
  const summary = { "src/a.js": counts(1) };
  const record = "SF:src/a.js\nDA:10,1\nLF:1\nLH:1\nBRDA:7,0,1,1\nFNDA:1,f\nend_of_record\n";
  verifyLcov(record, summary);
  for (const broken of ["", record + record, record.replace("10,1", "10,0"),
    record.replace("0,1,1", "0,1,-"), record.replace("FNDA:1", "FNDA:0")]) {
    assert.throws(() => verifyLcov(broken, summary));
  }
});

test("new unexecuted files affect component floors and comparisons", () => {
  const base = { "build/viewer/a.mjs": counts(1), "src/plugins/old.js": counts(1), total: counts(1) };
  const current = { "build/viewer/a.mjs": counts(1), "build/viewer/new.mjs": counts(0), total: counts(0) };
  const { markdown, failures } = report(current, base);
  assert.match(markdown, /Viewer \| 50% \(-50\)/);
  assert.match(markdown, /new.mjs` \(new\) \| 0%/);
  assert.match(markdown, /old.js` \| removed/);
  assert.ok(failures.includes("Geometry lines below 99%"));
  assert.ok(failures.includes("Geometry branches below 98%"));
  assert.ok(failures.includes("Viewer lines below 97%"));
  assert.ok(failures.includes("Viewer branches below 95%"));
  assert.ok(failures.includes("Classic lines below 98%"));
  assert.ok(failures.includes("Classic branches below 93%"));
  assert.ok(failures.includes("Plugins branches below 99%"));
});

test("missed branches and functions link to TypeScript even on a covered line", () => {
  const path = "build/viewer/sample.mjs";
  const tool = instrument.createInstrumenter();
  tool.instrumentSync("const scale = x => x ? 2 * x : 0;", path);
  const fc = tool.lastFileCoverage();
  fc.s[0] = 1;
  const map = coverage.createCoverageMap({ [path]: fc });
  const maps = new Map([[path, { version: 3, sources: ["../../src/viewer/sample.mts"], names: [], mappings: "AAEA" }]]);
  const changed = new Map([["src/viewer/sample.mts", n => n === 3]]);
  const { uncovered: result, patch } = locations(map, maps, "../../", changed);
  assert.doesNotMatch(result, /Lines \(/);
  assert.match(result, /Branches \(2\)/);
  assert.match(result, /Functions \(1\)/);
  assert.equal(result.match(/src\/viewer\/sample.mts#L3/g).length, 3);
  assert.match(patch, /1 of 1 changed/);
  assert.equal(patch.match(/src\/viewer\/sample.mts#L3/g).length, 1);
  assert.match(patch, /functions, branches/);
  assert.match(locations(map, maps, "../../", new Map()).patch, /No runtime counters/);
  assert.equal(locations(map, maps, "../../").patch, "");
});

test("patch coverage compares staged, unstaged and new sources without counting deleted lines", t => {
  const dir = mkdtempSync(join(tmpdir(), "coverage-diff-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const git = (...args) => execFileSync("git", args, { cwd: dir, encoding: "utf8" }).trim();
  const put = (name, contents) => writeFileSync(join(dir, "src", name), contents);
  git("init", "-q", "-b", "main");
  mkdirSync(join(dir, "src"));
  put("a.js", "const old = 1;\nconst keep = 2;\nconst removed = 3;\nconst end = 4;\n");
  git("add", "src");
  git("-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid",
    "commit", "--no-gpg-sign", "-qm", "Base");
  put("a.js", "const added = 1;\nconst keep = 2;\nconst end = 4;\n");
  put("b.js", "first();\nsecond();\n");
  git("add", "src");
  put("a.js", "const added = 1;\nconst keep = 2;\nconst end = 4;\nlast();\n");
  put("new.mts", "export const answer = 42;\n");
  const { revision, lines } = changes(dir, "HEAD");
  assert.equal(revision, git("rev-parse", "HEAD"));
  assert.deepEqual([1, 2, 3, 4].filter(lines.get("src/a.js")), [1, 4]);
  assert.deepEqual([1, 2, 3].filter(lines.get("src/b.js")), [1, 2]);
  assert.ok(lines.get("src/new.mts")(1));
  const tool = instrument.createInstrumenter();
  tool.instrumentSync("const added=1;\nconst keep=2;\nconst end=4;\nlast();", "src/a.js");
  const fc = tool.lastFileCoverage();
  fc.s[0] = 1;
  const { patch } = locations(coverage.createCoverageMap({ "src/a.js": fc }), new Map(), "../../", lines);
  assert.match(patch, /1 of 2 changed/);
  assert.match(patch, /src\/a.js#L4/);
  assert.doesNotMatch(patch, /#L[123]/);
});

test("coverage history follows a matching base, stays bounded and ignores untrusted text", () => {
  const sha = n => n.toString(16).padStart(40, "0");
  const summary = { total: counts(1) };
  let history = [];
  for (let n = 1; n <= 14; n++) {
    ({ history } = trend(summary, sha(n), summary, sha(n - 1), history));
  }
  assert.equal(history.length, 10);
  assert.equal(history[0].revision, sha(5));
  assert.equal(history.at(-1).revision, sha(14));
  const other = trend(summary, sha(18), summary, sha(16), history);
  assert.deepEqual(other.history.map(p => p.revision), [sha(16), sha(18)]);
  history[7].lines = "unsafe";
  const next = trend(summary, sha(15), summary, sha(14), history);
  assert.doesNotMatch(next.markdown, /unsafe/);
  assert.equal(next.history.length, 9);
  assert.equal(trend(summary, sha(6)).markdown, "");
});
