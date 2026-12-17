// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, readdirSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";

// Run the real npm prepack in a scratch tree. No stale dist, root install,
// geometry dependencies, checkout writes or access to a warm npm cache.
export function installViewer(temp) {
  temp = realpathSync(temp);
  const root = resolve(import.meta.dirname, "../..");
  const copy = file => {
    mkdirSync(dirname(join(temp, file)), { recursive: true });
    copyFileSync(join(root, file), join(temp, file));
  };
  for (const file of ["LICENSE", "scripts/prepare-viewer.mjs", "src/viewer/package.json", "src/viewer/README.md"]) copy(file);
  for (const dir of ["src/geometry", "src/viewer"]) {
    for (const name of readdirSync(join(root, dir))) {
      if (name.endsWith(".mts") || name === "tsconfig.json") copy(join(dir, name));
    }
  }
  mkdirSync(join(temp, "test"));
  symlinkSync(resolve(import.meta.dirname, "../node_modules"), join(temp, "test/node_modules"), "junction");
  const host = join(temp, "host");
  mkdirSync(host);
  writeFileSync(join(host, "package.json"), '{"private":true,"type":"module"}');
  const npm = (cwd, ...args) => {
    const cli = process.env.npm_execpath ? [process.execPath, process.env.npm_execpath] : ["npm"];
    const env = { ...process.env, npm_config_offline: "true", npm_config_cache: join(temp, "cache"),
      npm_config_update_notifier: "false", NO_UPDATE_NOTIFIER: "1" };
    execFileSync(cli[0], [...cli.slice(1), ...args], { cwd, env, timeout: 45000, stdio: "inherit" });
  };
  npm(join(temp, "src/viewer"), "pack", "--pack-destination", host, "--loglevel=error");
  const archives = readdirSync(host).filter(file => file.endsWith(".tgz"));
  assert.equal(archives.length, 1);
  npm(host, "install", "--ignore-scripts", "--no-audit", "--no-fund", "--no-save", "--no-package-lock", "./" + archives[0]);
  const entry = createRequire(join(host, "client.mjs")).resolve("@brainbrowser/viewer");
  assert.equal(entry, join(host, "node_modules/@brainbrowser/viewer/dist/viewer/index.mjs"));
  return dirname(dirname(entry));
}
