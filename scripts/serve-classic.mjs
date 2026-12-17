// SPDX-License-Identifier: AGPL-3.0-or-later
// Only serve the listed demo assets. Source archives may have no Git metadata,
// and a developer's models directory can contain private scans.
import { once } from "node:events";
import { createReadStream, readFileSync, realpathSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, resolve } from "node:path";
import { pipeline } from "node:stream";

const root = resolve(import.meta.dirname, "..");
const files = new Map();
const types = {
  ".js": "text/javascript", ".html": "text/html", ".css": "text/css",
  ".png": "image/png", ".gif": "image/gif", ".txt": "text/plain", ".json": "application/json"
};
const assets = readFileSync(new URL("./classic-assets.txt", import.meta.url), "utf8");
for (const file of assets.trim().split(/\r?\n/)) {
  if (!/^(?:examples\/|src\/brainbrowser\/|scripts\/minc2volume-viewer\.)/.test(file) ||
      file.includes("..") || file.includes("\\")) throw new Error("Invalid classic asset path");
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
  let info;
  try {
    if (name && realpathSync(name) === name) info = statSync(name);
  } catch { /* Missing or inaccessible asset. */ }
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
