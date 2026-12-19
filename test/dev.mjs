// SPDX-License-Identifier: AGPL-3.0-or-later
import { spawnSync } from "node:child_process";
import { existsSync, watch } from "node:fs";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const compiler = resolve(root, "test/node_modules/typescript/bin/tsc");
const [, , option, value] = process.argv;
const port = Number(value ?? 8011);
const clients = new Set();
const watchers = [];
let timer, server;

const dev = {
  version: Date.now(),
  subscribe(response) {
    response.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-store" });
    response.write("data: " + dev.version + "\n\n");
    clients.add(response);
    response.on("close", () => clients.delete(response));
  }
};

function stop() {
  clearTimeout(timer);
  for (const watcher of watchers) watcher.close();
  for (const client of clients) client.end();
  server?.close();
}

function fail(error) {
  stop();
  console.error(error.code === "EADDRINUSE"
    ? "Port " + port + " is busy. Stop the other server or run npm run dev -- --port 0 for a free port."
    : error.message);
  process.exitCode = 1;
}

async function build() {
  // Serialize edits and serve only after tsc has finished writing. Both
  // projects use noEmitOnError so a failed edit leaves the last build intact.
  const result = spawnSync(process.execPath, [compiler, "-p", "src/viewer"], { cwd: root, stdio: "inherit" });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    console.error("Build failed. Fix the errors and save again to retry.");
    return;
  }
  if (!server) {
    // The review fixture imports the generated geometry module.
    const { serveReview } = await import("./review-server.mjs");
    const review = await serveReview(port, dev);
    server = review.server;
    console.log("Volume viewer " + review.url + "viewer/");
    console.log("Compare scans " + review.url);
    console.log("Watching TypeScript and examples/review. Press Ctrl+C to stop.");
    return;
  }
  dev.version++;
  for (const client of clients) client.write("data: " + dev.version + "\n\n");
  console.log("Build ready. Refreshing connected pages.");
}

try {
  if (option !== undefined && (option !== "--port" || !/^\d+$/.test(value) || port > 65535 || process.argv.length !== 4)) {
    throw Error("Use npm run dev or npm run dev -- --port 8012. Port 0 selects a free port.");
  }
  if (!existsSync(compiler)) throw Error("TypeScript is missing. Run npm run setup from the repository root first.");
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  for (const dir of ["src/geometry", "src/viewer", "examples/review"]) {
    const watcher = watch(resolve(root, dir), (_, file) => {
      if (file && !/\.(mts|mjs|html|css)$|^tsconfig\.json$/.test(file)) return;
      clearTimeout(timer);
      timer = setTimeout(() => build().catch(fail), 100);
    });
    watchers.push(watcher.on("error", fail));
  }
  await build();
} catch (error) {
  fail(error);
}
