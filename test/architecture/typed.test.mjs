// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import policy from "../../module-boundaries.json" with { type: "json" };
import geometry from "../../src/geometry/package.json" with { type: "json" };
import { checkModules } from "./typed.mjs";

test("typed sources follow the package policy and have no import cycles", () => {
  const files = new Map();
  for (const name of Object.keys(policy.packages)) {
    const dir = new URL("../../src/" + name + "/", import.meta.url);
    for (const file of readdirSync(dir).filter(f => f.endsWith(".mts"))) {
      files.set(name + "/" + file.replace(/\.mts$/, ".mjs"), readFileSync(new URL(file, dir), "utf8"));
    }
  }
  const graph = checkModules(files);
  const reachable = new Set(["viewer/index.mjs"]);
  for (const file of reachable) for (const dependency of graph.get(file)) reachable.add(dependency);
  for (const name of ["locales", "french", "error-fr"]) {
    assert.ok(!reachable.has("viewer/" + name + ".mjs"), name + " must stay optional for English hosts");
  }
  for (const [module, callers] of Object.entries(policy.privateGeometry)) {
    assert.ok(!Object.values(geometry.exports).includes("./dist/" + module), module + " must stay private");
    for (const caller of callers) {
      const used = [...graph].some(([id, deps]) => (caller === "*" || id === "viewer/" + caller) &&
        id.startsWith("viewer/") && deps.has("geometry/" + module));
      assert.ok(used, "Remove unused private permission for " + caller + " -> " + module);
    }
  }
});

test("type queries, dynamic imports, re-exports and host code obey the same boundaries", () => {
  for (const [file, code] of [
    ["geometry/a", 'import "../viewer/panels.mjs"'],
    ["geometry/a", 'export type { T } from "../viewer/panels.mjs"'],
    ["geometry/a", 'type T = import("../viewer/panels.mjs").T'],
    ["viewer/a", 'import "../geometry/sampling.mjs"'],
    ["viewer/a", 'export * from "../geometry/mgh.mjs"'],
    ["viewer/a", 'import("../geometry/index.mjs")'],
    ["viewer/a", 'import type { Hidden } from "../geometry/record.mjs"'],
    ["viewer/a", 'import "../geometry/input-wait.mjs"'],
    ["viewer/surface", 'import "./panels.mjs"'],
    ["viewer/surface", 'import("./surface-input.mjs")'],
    ["viewer/surface-input", 'import "./panels.mjs"'],
    ["viewer/surface-input", 'import type { Point } from "../geometry/index.mjs"'],
    ["viewer/a", 'import "./surface-input.mjs"'],
    ["viewer/panels", 'import "./volume3d.mjs"'],
    ["viewer/a", 'import("./volume3d.mjs")'],
    ["viewer/a", 'import("../../examples/host.mjs")'],
    ["viewer/a", 'import("vscode")'],
    ["viewer/a", "import(host.path)"],
    ["viewer/a", 'import host = require("vscode")'],
    ["viewer/a", 'require("bids-explorer")'],
    ["viewer/a", "acquireVsCodeApi()"],
    ["viewer/a", 'window?.["CBRAIN"]'],
    ["viewer/a", "globalThis.fetch(url)"]
  ]) {
    const files = new Map(["viewer/panels", "viewer/volume3d", "geometry/index", "geometry/mgh",
      "geometry/sampling", "geometry/record", "geometry/input-wait", "viewer/surface-input"].map(name => [name + ".mjs", ""]));
    files.set(file + ".mjs", code);
    assert.throws(() => checkModules(files), /cannot depend on/, code);
  }
});

test("cycles include type-only and lazy edges, without matching comments or local bindings", () => {
  const files = new Map([
    ["viewer/a.mjs", 'export * from "./b.mjs";'],
    ["viewer/b.mjs", '/* import "./a.mjs" */ function f(fetch) { return fetch("CBRAIN"); }']
  ]);
  checkModules(files);
  for (const code of ['import "./a.mjs"', 'import("./a.mjs")', 'import type { A } from "./a.mjs"']) {
    files.set("viewer/b.mjs", code);
    assert.throws(() => checkModules(files), /viewer\/a.mjs -> viewer\/b.mjs -> viewer\/a.mjs/);
  }
});


test("surface validation is a dependency-free private leaf", () => {
  const graph = checkModules(new Map([
    ["viewer/surface.mjs", 'import { validateShapeBuffers } from "./surface-input.mjs"'],
    ["viewer/surface-input.mjs", "export function validateShapeBuffers() {}"]
  ]));
  assert.deepEqual([...graph.get("viewer/surface.mjs")], ["viewer/surface-input.mjs"]);
  assert.equal(graph.get("viewer/surface-input.mjs").size, 0);
});
