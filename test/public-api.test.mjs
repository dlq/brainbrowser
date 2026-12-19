// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { checkAPI, publicAPI } from "../scripts/check-public-api.mjs";

test("the current ESM entry points and declarations match the reviewed baseline", async () => {
  checkAPI(await publicAPI());
});

// Each case needs fresh URLs because Node caches imported ES modules.
function fixture(t, changes = {}) {
  const root = mkdtempSync(join(tmpdir(), "brainbrowser public api "));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const manifest = (id, entry, paths = {}) => JSON.stringify({
    name: "@brainbrowser/" + id, type: "module", types: entry.replace(".mjs", ".d.mts"),
    exports: { ".": entry, ...paths }
  });
  const files = {
    "src/geometry/package.json": manifest("geometry", "./dist/index.mjs", { "./sample": "./dist/sample.mjs" }),
    "src/viewer/package.json": manifest("viewer", "./dist/viewer/index.mjs"),
    "build/geometry/index.mjs": 'export { sample } from "./sample.mjs";',
    "build/geometry/index.d.mts": 'export { sample, type Options } from "./sample.mjs";',
    "build/geometry/sample.mjs": "export function sample() {} export function helper() {}",
    "build/geometry/detail.d.mts": "export type Scale = number;",
    "build/geometry/sample.d.mts": `type Limit = number;
      export interface Options { max?: Limit; scale?: import("./detail.mjs").Scale }
      export declare function sample(options: Options): string;
      export declare function sample(): string;
      /** @internal Low-level helper. */
      export declare function helper(): void;`,
    "build/viewer/index.mjs": "export function createViewer() {}",
    "build/viewer/index.d.mts": `import type { Options } from "../geometry/sample.mjs";
      export declare function createViewer(): { load(options: Options): Promise<void>; };`
  };
  for (const [path, source] of Object.entries(files)) {
    const file = join(root, path);
    mkdirSync(dirname(file), { recursive: true });
    const [before, after] = changes[path] ?? [];
    writeFileSync(file, before ? source.replace(before, after) : source);
  }
  return publicAPI(root);
}

test("report the affected export, type, overload, viewer member or supporting declaration", async t => {
  const expected = await fixture(t);
  assert.match(expected, /helper \w+ @internal function geometry\/sample/);
  const types = "build/geometry/sample.d.mts";
  for (const [file, before, after, reason] of [
    ["src/geometry/package.json", '"./sample"', '"./other"', /@brainbrowser\/geometry\/other/],
    ["build/geometry/sample.mjs", "function sample() {}", "const sample = {};", /sample \w+ object/],
    ["build/geometry/index.d.mts", ", type Options", "", /Options \w+ type geometry\/sample/],
    [types, "max?", "max", /Options \w+ type/],
    [types, "Limit = number", "Limit = string", /Limit \w+ support/],
    ["build/geometry/detail.d.mts", "number", "string", /Scale \w+ support/],
    [types, "export declare function sample(): string;", "", /sample \w+ function/],
    [types, "@internal", "", /helper \w+ function/],
    ["build/viewer/index.d.mts", "options:", "options?:", /viewer\.load/]
  ]) {
    const actual = await fixture(t, { [file]: [before, after] });
    assert.throws(() => checkAPI(actual, expected), reason);
  }
  checkAPI(await fixture(t, { [types]: ["max?", "/** Small maximum. */   max ?"] }), expected);
});

test("reject mismatches between runtime and declared exports before accepting a baseline", async t => {
  const file = "build/geometry/sample.mjs";
  await assert.rejects(fixture(t, { [file]: ["function helper", "function extra"] }), /Undeclared runtime export .* extra/);
  await assert.rejects(fixture(t, { [file]: ["export function helper", "function helper"] }), /Missing runtime export .* helper/);
  await assert.rejects(fixture(t, {
    "build/geometry/index.mjs": ['{ sample } from "./sample.mjs"', "const sample = 42"]
  }), /Inconsistent runtime re-export .* sample/);
});
