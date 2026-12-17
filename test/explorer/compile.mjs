// SPDX-License-Identifier: AGPL-3.0-or-later
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const source = "10cde4f7b747c8ab97c9766cd6238edaafdf1e78";

export function pinnedSource(checkout) {
  const git = (...args) => execFileSync("git", ["--no-replace-objects", "-C", checkout, ...args],
    { env: { ...process.env, GIT_NO_LAZY_FETCH: "1" } }).toString();
  const read = path => git("cat-file", "blob", source + ":" + path);
  return { git, read };
}

export function compile(scratch, dist, read, add) {
  // Check the browser contract against the installed declarations and the
  // host's own ViewerAdapter interface. Both relative paths match the routes.
  const root = join(scratch, "contract");
  for (const dir of ["prototype/web", "src/core", "src/test", "src/webview"]) {
    mkdirSync(join(root, dir), { recursive: true });
  }
  symlinkSync(dist, join(root, "vendor"), "junction");
  const { sharedBids, sharedViewer } = JSON.parse(read("module-boundaries.json"));
  const paths = [
    ...sharedBids.map(name => "src/core/" + name),
    ...sharedViewer.map(name => "src/webview/" + name),
    "src/test/viewerFixture", "src/webview/niftiStream", "src/webview/niftiClient",
    "src/webview/imageViewClient", "src/webview/signalPlotClient",
    ...["viewer", "provider", "bids-explorer", "synthetic", "descriptions", "niivue"].map(n => "prototype/web/" + n)
  ];
  for (const path of paths) writeFileSync(join(root, path + ".ts"), read(path + ".ts"));
  const adapters = ["adapter", "native"];
  for (const name of adapters) copyFileSync(new URL(name + ".mts", import.meta.url), join(root, "prototype/web/" + name + ".mts"));
  const types = "src/webview/imageViewTypes.d.ts";
  writeFileSync(join(root, types), read(types));
  const tsc = (...args) => execFileSync(process.execPath, [join(import.meta.dirname, "../node_modules/typescript/bin/tsc"),
    "--module", "esnext", "--moduleResolution", "bundler", "--target", "ES2022", ...args], { cwd: root, stdio: "inherit" });
  tsc("--strict", ...adapters.map(name => "prototype/web/" + name + ".mts"));
  for (const name of adapters) {
    const path = "prototype/web/" + name + ".mjs";
    add(path, readFileSync(join(root, path)));
  }
  add("prototype/web/brainbrowser.js", 'export { openBrainBrowser } from "./adapter.mjs";');
  // Transpile only the selected host modules. The host has its own type
  // checks, package dependencies and build. None are invoked here.
  tsc("--noCheck", "--noResolve", ...paths.map(path => path + ".ts"));
  for (const path of paths) add(path + ".js", readFileSync(join(root, path + ".js")));
}
