// SPDX-License-Identifier: AGPL-3.0-or-later
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { once } from "node:events";
import { extname } from "node:path";

// Expose only the synthetic example and the code it needs, even in a checkout
// with local scans, credentials or other files next to the example.
const assets = new Map([
  ["/", "../examples/review/index.html"],
  ["/review.css", "../examples/review/review.css"],
  ["/review.mjs", "../examples/review/review.mjs"],
  ["/phantom.mjs", "../examples/review/phantom.mjs"],
  ["/nifti1-fixture.js", "./nifti1-fixture.js"],
  ["/viewer.js", "../build/brainbrowser-2.5.6/brainbrowser.volume-viewer.min.js"]
]);
const types = { ".css": "text/css", ".js": "text/javascript", ".mjs": "text/javascript", ".html": "text/html" };

export async function serveReview(port = 0) {
  const server = createServer(async (request, response) => {
    const path = request.url.split("?")[0];
    const file = /^\/geometry\/[a-z-]+\.mjs$/.test(path) ? "../build" + path : assets.get(path);
    if (!file || request.method !== "GET") return response.writeHead(404).end();
    try {
      const data = await readFile(new URL(file, import.meta.url));
      response.writeHead(200, {
        "Content-Type": types[extname(file)] + "; charset=utf-8",
        "Cache-Control": "no-store",
        "Content-Security-Policy": "default-src 'self'; connect-src 'none'; frame-ancestors 'none'"
      }).end(data);
    } catch {
      response.writeHead(404).end();
    }
  });
  server.listen(port, "127.0.0.1");
  await once(server, "listening");
  return { server, url: "http://127.0.0.1:" + server.address().port + "/" };
}

if (import.meta.main) {
  const { url } = await serveReview(8011);
  console.log("BrainBrowser review at " + url);
}
