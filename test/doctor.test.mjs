// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";

// A disposable checkout and empty PATH keep the tests independent of any
// installed browsers, developer tools or MINC distribution.
function checkout(t) {
  const root = mkdtempSync(join(tmpdir(), "brainbrowser first run-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const file = (path, content) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  };
  file(".nvmrc", "24.24.0\n");
  for (const dir of [".", "test", "src/geometry"]) {
    file(join(dir, "package.json"), JSON.stringify({ packageManager: "npm@11.21.3", devDependencies: { tool: "1.0.0" } }));
  }
  mkdirSync(join(root, "scripts"));
  copyFileSync(new URL("../scripts/doctor.mjs", import.meta.url), join(root, "scripts/doctor.mjs"));
  function run(...args) {
    const env = { PATH: root, npm_config_user_agent: "npm/11.0.0 node/v24" };
    const result = spawnSync(process.execPath, [join(root, "scripts/doctor.mjs"), ...args],
      { cwd: join(root, "test"), encoding: "utf8", env });
    assert.ifError(result.error);
    return result;
  }
  return { root, file, run };
}

test("doctor explains clean setup and checks all three installations on request", t => {
  const { file, run } = checkout(t);
  const before = run();
  assert.equal(before.status, 0, before.stderr);
  assert.match(before.stdout, /npm run setup/);
  assert.match(before.stdout, /Node 24\.24\.0 and npm 11\.21\.3/);
  for (const dir of [".", "test", "src/geometry"]) {
    const missing = run("--ready");
    assert.equal(missing.status, 1);
    assert.ok(missing.stdout.includes((dir === "." ? "root" : dir) + " (tool@1.0.0)"));
    file(join(dir, "node_modules/tool/package.json"), '{"version":"1.0.0"}');
  }
  assert.equal(run("--ready").status, 0);
  file("test/node_modules/tool/package.json", '{"version":"0.9.0"}');
  assert.equal(run("--ready").status, 1);
});

test("direct Node usage diagnoses a missing npm executable", t => {
  const { root } = checkout(t);
  const result = spawnSync(process.execPath, [join(root, "scripts/doctor.mjs")],
    { cwd: root, encoding: "utf8", env: { PATH: root } });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /add npm to PATH/);
});

test("doctor warns about text-file links and optional tools without blocking a viewer", t => {
  const { root, file, run } = checkout(t);
  for (const dir of [".", "test", "src/geometry"]) {
    file(join(dir, "node_modules/tool/package.json"), '{"version":"1.0.0"}');
  }
  file("test/brainbrowser", "../src/brainbrowser/");
  const ready = run("--ready");
  assert.equal(ready.status, 0, ready.stderr);
  assert.match(ready.stdout, /npm run dev/);
  assert.match(ready.stdout, /test\/brainbrowser/);
  assert.match(ready.stdout, /npm run browsers -- chromium/);
  assert.match(ready.stdout, /mincinfo, minctoraw/);
  if (process.platform !== "win32") assert.match(ready.stdout, /python3/);
  mkdirSync(join(root, "src/brainbrowser"));
  rmSync(join(root, "test/brainbrowser"));
  symlinkSync(join(root, "src/brainbrowser"), join(root, "test/brainbrowser"), "junction");
  assert.doesNotMatch(run("--ready").stdout, /test\/brainbrowser/);
});
