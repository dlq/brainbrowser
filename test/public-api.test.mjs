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
    "src/viewer/package.json": manifest("viewer", "./dist/viewer/index.mjs", { "./geometry": "./dist/geometry/index.mjs" }),
    "build/geometry/index.mjs": 'export { sample } from "./sample.mjs";',
    "build/geometry/index.d.mts": 'export { sample, type Options } from "./sample.mjs";',
    "build/geometry/sample.mjs": "export function sample() {} export function helper() {} export function detail() {}",
    "build/geometry/detail.d.mts": "export type Scale = number;",
    "build/geometry/sample.d.mts": `type Limit = number;
      export interface Options { max?: Limit; scale?: import("./detail.mjs").Scale }
      export declare function sample(options: Options): string;
      export declare function sample(): string;
      export declare function detail(): void;
      /** @internal Low-level helper. */
      export declare function helper(): void;`,
    "build/geometry/mirror.mjs": 'export { sample } from "./sample.mjs";',
    "build/geometry/mirror.d.mts": 'export { sample, type Options } from "./sample.mjs";',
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
  return publicAPI(root, { internalHelpers: ["helper"], previewHelpers: ["detail"] });
}

test("report the affected export, type, overload, viewer member or supporting declaration", async t => {
  const expected = await fixture(t);
  assert.match(expected, /helper \w+ @internal function geometry\/sample/);
  const types = "build/geometry/sample.d.mts";
  for (const [file, before, after, reason] of [
    ["src/geometry/package.json", '"./sample"', '"./other"', /@brainbrowser\/geometry\/other/],
    ["build/geometry/sample.mjs", "function sample() {}", "const sample = {};", /sample \w+ object/],
    [types, "max?", "max", /Options \w+ type/],
    [types, "Limit = number", "Limit = string", /Limit \w+ support/],
    ["build/geometry/detail.d.mts", "number", "string", /Scale \w+ support/],
    [types, "export declare function sample(): string;", "", /sample \w+ function/],
    ["build/viewer/index.d.mts", "options:", "options?:", /viewer\.load/]
  ]) {
    const actual = await fixture(t, { [file]: [before, after] });
    assert.throws(() => checkAPI(actual, expected), reason);
  }
  checkAPI(await fixture(t, { [types]: ["max?", "/** Small maximum. */   max ?"] }), expected);
});

test("both geometry roots must expose the same types and runtime bindings", async t => {
  const mirror = { "src/viewer/package.json": ["geometry/index.mjs", "geometry/mirror.mjs"] };
  await fixture(t, mirror);
  await assert.rejects(fixture(t, {
    "src/viewer/package.json": ['"./geometry"', '"./other"']
  }), /Both geometry roots/);
  await assert.rejects(fixture(t, {
    ...mirror, "build/geometry/mirror.d.mts": [", type Options", ""]
  }), /mirror geometry export Options/);
  await assert.rejects(fixture(t, {
    ...mirror, "build/geometry/mirror.d.mts": [", type Options", ", type Options, type Options as Extra"]
  }), /mirror geometry export Extra/);
  await assert.rejects(fixture(t, {
    ...mirror, "build/geometry/mirror.mjs": ['{ sample } from "./sample.mjs";', "function sample() {}"]
  }), /mirror geometry export sample/);
});

test("helpers stay on standalone geometry subpaths even through aliases", async t => {
  for (const name of ["helper", "detail"]) {
    await assert.rejects(fixture(t, {
      "build/geometry/index.mjs": ["{ sample", "{ " + name + ", sample"],
      "build/geometry/index.d.mts": ["{ sample", "{ " + name + ", sample"]
    }), /Unexpected helper export geometry /);
    const alias = 'export { ' + name + ' as exposed } from "../geometry/sample.mjs";';
    await assert.rejects(fixture(t, {
      "build/viewer/index.mjs": ["export function", alias + " export function"],
      "build/viewer/index.d.mts": ["import type", alias + " import type"]
    }), /Unexpected helper export viewer exposed/);
  }
  await assert.rejects(fixture(t, {
    "src/viewer/package.json": ['"./geometry":', '"./slices":"./dist/geometry/sample.mjs","./geometry":']
  }), /Unexpected helper export viewer\/slices/);
  await assert.rejects(fixture(t, {
    "build/viewer/index.mjs": ["function createViewer() {}", '{ detail as createViewer } from "../geometry/sample.mjs";']
  }), /Unexpected helper binding viewer createViewer/);
});

test("only reviewed standalone geometry helpers may sit outside the root", async t => {
  const types = "build/geometry/sample.d.mts";
  await assert.rejects(fixture(t, { [types]: ["@internal", ""] }), /Unexpected helper export .* helper/);
  await assert.rejects(fixture(t, {
    [types]: ["export declare function detail(): void;", ""],
    "build/geometry/sample.mjs": ["export function detail() {}", ""]
  }), /Missing geometry preview helper detail/);
  await assert.rejects(fixture(t, {
    [types]: ["function detail", "function extra"],
    "build/geometry/sample.mjs": ["function detail", "function extra"]
  }), /Unreviewed geometry subpath export .* extra/);
  await assert.rejects(fixture(t, {
    "build/geometry/index.d.mts": [", type Options", ""]
  }), /Unreviewed geometry subpath export .* Options/);
});

test("reject mismatches between runtime and declared exports before accepting a baseline", async t => {
  const file = "build/geometry/sample.mjs";
  await assert.rejects(fixture(t, { [file]: ["function helper", "function extra"] }), /Undeclared runtime export .* extra/);
  await assert.rejects(fixture(t, { [file]: ["export function helper", "function helper"] }), /Missing runtime export .* helper/);
  await assert.rejects(fixture(t, {
    "build/geometry/index.mjs": ['{ sample } from "./sample.mjs"', "const sample = 42"]
  }), /Inconsistent runtime re-export .* sample/);
});
