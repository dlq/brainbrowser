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
  for (const file of ["LICENSE", "scripts/prepare-viewer.mjs", "scripts/api-reference.mjs",
    "scripts/api-guide.mjs", "scripts/api-support.mjs", "scripts/docs/escape-html.mjs",
    "src/viewer/package.json",
    "src/viewer/NOTICE.txt", "src/viewer/README.md"]) copy(file);
  for (const dir of ["src/geometry", "src/viewer"]) {
    for (const name of readdirSync(join(root, dir))) {
      if (name.endsWith(".mts") || name === "tsconfig.json") copy(join(dir, name));
    }
  }
  mkdirSync(join(temp, "test"));
  symlinkSync(resolve(import.meta.dirname, "../node_modules"), join(temp, "test/node_modules"), "junction");
  const host = join(temp, "host");
  mkdirSync(host);
  npm(join(temp, "src/viewer"), join(temp, "cache"), "pack", "--pack-destination", host, "--loglevel=error");
  const archives = readdirSync(host).filter(file => file.endsWith(".tgz"));
  assert.equal(archives.length, 1);
  return installArchive(host, join(host, archives[0]));
}

function npm(cwd, cache, ...args) {
  const command = process.env.npm_execpath ? [process.execPath, process.env.npm_execpath] : ["npm"];
  const env = { ...process.env, npm_config_offline: "true", npm_config_cache: cache,
    npm_config_update_notifier: "false", NO_UPDATE_NOTIFIER: "1" };
  execFileSync(command[0], [...command.slice(1), ...args], { cwd, env, timeout: 45000, stdio: "inherit" });
}

// Exercise package resolution from a new host, even for a previously built tarball.
export function installArchive(host, archive) {
  host = realpathSync(host);
  writeFileSync(join(host, "package.json"), '{"private":true,"type":"module"}');
  npm(host, join(host, "cache"), "install", "--offline", "--ignore-scripts", "--no-audit", "--no-fund",
    "--no-save", "--no-package-lock", resolve(archive));
  const entry = createRequire(join(host, "client.mjs")).resolve("@brainbrowser/viewer");
  assert.equal(entry, join(host, "node_modules/@brainbrowser/viewer/dist/viewer/index.mjs"));
  return dirname(dirname(entry));
}
