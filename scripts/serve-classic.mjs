// SPDX-License-Identifier: AGPL-3.0-or-later
// Serve the tracked classic examples with their precompressed sidecars. Do
// not expose untracked local scans or depend on checkout symlink support.
import { execFileSync } from "node:child_process";
import { once } from "node:events";
import { createReadStream, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, resolve } from "node:path";
import { pipeline } from "node:stream";

const root = resolve(import.meta.dirname, "..");
const files = new Map();
const types = {
  ".js": "text/javascript", ".html": "text/html", ".css": "text/css",
  ".png": "image/png", ".gif": "image/gif", ".txt": "text/plain", ".json": "application/json"
};
const tracked = execFileSync("git", [
  "ls-files", "-z", "--", "examples", "src/brainbrowser", "scripts/minc2volume-viewer.*"
], { cwd: root, encoding: "utf8" });
for (const file of tracked.split("\0")) {
  if (!file || file.startsWith("examples/review/") || file === "examples/scripts" ||
      file === "examples/js/brainbrowser") continue;
  const path = "/" + file.replace(/^examples\//, "").replace(/^src\//, "js/");
  files.set(path, file);
}
files.set("/", "examples/index.html");

function serveFile(request, response) {
  if (!["HEAD", "GET"].includes(request.method)) return response.writeHead(405).end();
  // Classic worker URLs sometimes append a slash to a configured directory.
  const path = request.url.split("?")[0].replace(/\/{2,}/g, "/");
  const gzip = !files.has(path);
  const file = files.get(gzip ? path + ".gz" : path);
  const name = file && resolve(root, file);
  const info = name && statSync(name, { throwIfNoEntry: false });
  if (!info?.isFile()) return response.writeHead(404).end();
  if (gzip) response.setHeader("Content-Encoding", "gzip");
  response.writeHead(200, {
    "Content-Type": types[extname(path)] ?? "application/octet-stream",
    "Content-Length": info.size, "Cache-Control": "no-store"
  });
  if (request.method === "HEAD") return response.end();
  pipeline(createReadStream(name), response, () => {});
}

export async function serveClassic(port = 0) {
  const server = createServer(serveFile);
  server.listen(port, "127.0.0.1");
  await once(server, "listening");
  return { server, url: "http://127.0.0.1:" + server.address().port + "/" };
}

if (import.meta.main) {
  const { url } = await serveClassic(Number(process.env.PORT ?? 8000));
  console.log("Classic examples at " + url);
}
