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
