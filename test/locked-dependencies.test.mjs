// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { lockedDependencies } from "../scripts/locked-dependencies.mjs";

const read = path => readFileSync(new URL("../" + path, import.meta.url));
const json = path => JSON.parse(read(path));

test("distribution roles distinguish the classic build, demo and test fixtures", () => {
  const all = ["", "test/", "src/geometry/"].flatMap(dir => {
    const path = dir + "package-lock.json", lock = json(path);
    const entries = lockedDependencies(path, lock, json(dir + "package.json"),
      file => createHash("sha256").update(read(file)).digest("hex"));
    assert.equal(entries.length, Object.keys(lock.packages).length - 1);
    return entries;
  });
  const byRole = role => all.filter(entry => entry.role === role).map(entry => entry.name);
  assert.deepEqual(byRole("classic"), ["pako", "sax"]);
  assert.deepEqual(byRole("demo"), ["jquery", "jquery-ui"]);
  assert(all.some(entry => entry.role === "test" && entry.name === "pako" && !entry.direct));
  assert(all.some(entry => entry.role === "build" && entry.optional));
  const missing = all.filter(entry => entry.license === null);
  assert.deepEqual(missing.map(entry => entry.notice.path), ["test/node_modules/xss/MIT-License"]);
});

test("unknown license gaps, changed notices, unpinned or unexpected download sources fail", () => {
  const path = "test/package-lock.json", manifest = json("test/package.json");
  const check = (lock, verify) => lockedDependencies(path, lock, manifest, verify);
  assert.throws(() => check(json(path), () => "changed"), /Unexpected xss notice/);
  for (const change of [{ license: "" }, { resolved: "file:another" }, { integrity: "sha512-short" },
    { dev: false }, { version: "*" }]) {
    const lock = json(path);
    Object.assign(lock.packages["node_modules/daikon"], change);
    assert.throws(() => check(lock), assert.AssertionError);
  }
});

test("geometry and viewer builds lock the same compiler and every platform it declares", () => {
  const compiler = json("test/node_modules/typescript/package.json");
  const geometry = json("src/geometry/package-lock.json").packages;
  const viewer = json("test/package-lock.json").packages;
  // The installed compiler manifest also catches a platform removed from
  // both the optional dependency list and the corresponding lock entries.
  assert.deepEqual(viewer["node_modules/typescript"].optionalDependencies, compiler.optionalDependencies);
  for (const name of ["typescript", ...Object.keys(compiler.optionalDependencies)]) {
    const path = "node_modules/" + name;
    assert.equal(viewer[path]?.version, compiler.version, name);
    assert.deepEqual(geometry[path], viewer[path], name);
  }
});

test("a platform compiler must remain installable even when checking on another platform", () => {
  const name = "@typescript/typescript-win32-x64", binary = "node_modules/" + name;
  for (const dir of ["src/geometry/", "test/"]) {
    const path = dir + "package-lock.json", manifest = json(dir + "package.json");
    const check = (change, reason = /typescript-win32-x64/) => {
      const lock = json(path);
      change(lock.packages);
      assert.throws(() => lockedDependencies(path, lock, manifest), reason);
    };
    check(packages => { delete packages["node_modules/typescript"].optionalDependencies; }, /platform dependencies/);
    check(packages => { delete packages[binary]; });
    check(packages => { packages["node_modules/typescript"].optionalDependencies[name] = "0.0.0"; });
    for (const change of [{ version: "0.0.0" }, { optional: false }, { os: ["linux"] }, { cpu: ["arm64"] }, { dev: false }]) {
      check(packages => Object.assign(packages[binary], change));
    }
  }
});
