// SPDX-License-Identifier: AGPL-3.0-or-later
// This must work before installing any dependencies, even from another cwd.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const read = file => readFileSync(join(root, file), "utf8").trim();
const manifest = dir => JSON.parse(read(join(dir, "package.json")));
const ready = process.argv.includes("--ready");
const windows = process.platform === "win32";
function probe(command, ...args) {
  return spawnSync(command, args, { encoding: "utf8", timeout: 3000, windowsHide: true });
}

const nodePin = read(".nvmrc");
const npmPin = manifest(".").packageManager.split("@")[1];
const npm = process.env.npm_config_user_agent?.match(/^npm\/(\S+)/)?.[1] ||
  (windows ? probe("cmd.exe", "/d", "/c", "npm --version") : probe("npm", "--version")).stdout?.trim();
console.log(`Node ${process.versions.node} and npm ${npm || "(missing)"}`);
if (process.versions.node !== nodePin || npm !== npmPin) {
  console.log(`For reproducible CI builds use Node ${nodePin} and npm ${npmPin}.`);
}
if (!npm) {
  console.error(`Install npm ${npmPin} or add npm to PATH before setup.`);
  process.exitCode = 1;
}
if (typeof import.meta.main !== "boolean") {
  console.error(`Use Node ${nodePin} for import.meta.main support.`);
  process.exitCode = 1;
}

// Inspect each installation directly. Resolution from a parent node_modules
// can otherwise hide a missing package in one of the three projects.
const missing = [];
for (const dir of [".", "test", "src/geometry"]) {
  for (const [name, wanted] of Object.entries(manifest(dir).devDependencies)) {
    try {
      if (manifest(join(dir, "node_modules", name)).version === wanted) continue;
    } catch { /* Missing or unreadable package. */ }
    missing.push(`${dir === "." ? "root" : dir} (${name}@${wanted})`);
    break;
  }
}
if (missing.length) {
  console.log(`Run npm run setup to install or update dependencies in ${missing.join(", ")}.`);
  if (ready) process.exitCode = 1;
} else if (!process.exitCode) {
  console.log("Direct dependencies match. Start the viewer with npm run dev.");
}

// Git for Windows can check out a symlink as a text file. The bundled
// servers and automated tests already resolve their own asset paths.
const broken = [];
for (const [link, target] of [["examples/js/brainbrowser", "src/brainbrowser"],
  ["examples/scripts", "scripts"], ["test/brainbrowser", "src/brainbrowser"]]) {
  try {
    if (realpathSync(join(root, link)) === realpathSync(join(root, target))) continue;
  } catch { /* Missing link or target. */ }
  broken.push(link);
}
if (broken.length) {
  console.log(`Missing links — ${broken.join(", ")}. Use npm run classic or clone with Git symlink support.`);
}

console.log("For browser tests install Chromium with npm run browsers -- chromium.");
if (!windows && (!existsSync("/bin/sh") || probe("python3", "--version").status !== 0)) {
  console.log("The POSIX converter tests need python3 and /bin/sh.");
}
const minc = ["mincinfo", "minctoraw"].filter(command => probe(command, "-version").error);
if (minc.length) console.log("Optional MINC conversion needs these commands on PATH — " + minc.join(", ") + ".");
