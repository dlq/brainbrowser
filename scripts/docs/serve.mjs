// SPDX-License-Identifier: AGPL-3.0-or-later
import { createHash } from "node:crypto";
import { once } from "node:events";
import { readFileSync, realpathSync } from "node:fs";
import { createServer } from "node:http";
import { extname, resolve, sep } from "node:path";

const directory = import.meta.dirname;
const types = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript",
  ".mjs": "text/javascript", ".svg": "image/svg+xml", ".tgz": "application/gzip" };

function policy(html) {
  // The reference is also a self-contained file. Allow its exact script and stylesheet.
  const hash = tag => {
    const text = html?.split("<" + tag + ">")[1]?.split("</" + tag + ">")[0];
    return text ? " 'sha256-" + createHash("sha256").update(text).digest("base64") + "'" : "";
  };
  return "default-src 'none'; base-uri 'none'; frame-ancestors 'none'; img-src 'self' data:; connect-src 'self'; " +
    "script-src 'self'" + hash("script") + "; style-src 'self'" + hash("style");
}

export async function serveDocs(port = 0) {
  const routes = new Map();
  for (const file of JSON.parse(readFileSync(resolve(directory, "routes.json"), "utf8"))) {
    const path = resolve(directory, file);
    if (!path.startsWith(directory + sep) || realpathSync(path) !== path) throw Error("Invalid docs path " + file);
    const body = readFileSync(path);
    routes.set("/" + file, { body, headers: {
      "Content-Type": (types[extname(file)] || "text/plain") + (file.endsWith(".tgz") ? "" : "; charset=utf-8"),
      "Content-Security-Policy": policy(file === "api.html" || file === "classic-api.html" ? body.toString() : null),
      "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer"
    } });
  }
  const server = createServer((req, res) => {
    if (!["GET", "HEAD"].includes(req.method)) return res.writeHead(405).end();
    const url = req.url.split("?")[0];
    if (url === "/examples") return res.writeHead(302, { Location: "/examples/" }).end();
    if (url === "/favicon.ico") return res.writeHead(204).end();
    const route = routes.get(url.endsWith("/") ? url + "index.html" : url);
    if (!route) return res.writeHead(404).end();
    res.writeHead(200, route.headers).end(req.method === "GET" ? route.body : undefined);
  });
  server.listen(port, "127.0.0.1");
  await once(server, "listening");
  return { server, url: "http://127.0.0.1:" + server.address().port + "/" };
}

if (import.meta.main) {
  try {
    const { url } = await serveDocs(Number(process.env.PORT ?? 8012));
    console.log("BrainBrowser docs at " + url);
  } catch (error) {
    if (error.code !== "EADDRINUSE") throw error;
    console.error("The docs port is busy. Stop the other server or set PORT to a free port.");
    process.exitCode = 1;
  }
}
