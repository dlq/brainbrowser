// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { test } from "node:test";
import coverage from "istanbul-lib-coverage";
import instrument from "istanbul-lib-instrument";
import { report, uncovered, verifyLcov } from "./coverage/report.mjs";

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
  assert.ok(failures.includes("Viewer lines below 92%"));
  assert.ok(failures.includes("Plugins branches below 87%"));
});

test("missed branches and functions link to TypeScript even on a covered line", () => {
  const path = "build/viewer/sample.mjs";
  const tool = instrument.createInstrumenter();
  tool.instrumentSync("const scale = x => x ? 2 * x : 0;", path);
  const fc = tool.lastFileCoverage();
  fc.s[0] = 1;
  const map = coverage.createCoverageMap({ [path]: fc });
  const maps = new Map([[path, { version: 3, sources: ["../../src/viewer/sample.mts"], names: [], mappings: "AAEA" }]]);
  const result = uncovered(map, maps, "../../");
  assert.doesNotMatch(result, /Lines \(/);
  assert.match(result, /Branches \(2\)/);
  assert.match(result, /Functions \(1\)/);
  assert.equal(result.match(/src\/viewer\/sample.mts#L3/g).length, 3);
});
