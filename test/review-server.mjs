// SPDX-License-Identifier: AGPL-3.0-or-later
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { once } from "node:events";
import { extname } from "node:path";
import { reportFixture } from "./report.mjs";

// Expose only the synthetic example and the code it needs, even in a checkout
// with local scans, credentials or other files next to the example.
const assets = new Map([
  ["/test-host/", "./host.html"],
  ["/viewer/", "../examples/review/viewer.html"],
  ["/viewer-demo.mjs", "../examples/review/viewer-demo.mjs"],
  ["/", "../examples/review/index.html"],
  ["/review.css", "../examples/review/review.css"],
  ["/review.mjs", "../examples/review/review.mjs"],
  ["/fixture.mjs", "../examples/review/fixture.mjs"],
  ["/phantom.mjs", "../examples/review/phantom.mjs"],
  ["/panels.mjs", "../examples/review/panels.mjs"],
  ["/inspection.mjs", "../examples/review/inspection.mjs"],
  ["/surface.mjs", "../examples/review/surface.mjs"],
  ["/dense-mesh.mjs", "../examples/review/dense-mesh.mjs"],
  ["/remote.mjs", "../examples/review/remote.mjs"],
  ["/nifti1-fixture.js", "./nifti1-fixture.js"],
  ["/viewer.js", "../build/brainbrowser-2.5.6/brainbrowser.volume-viewer.min.js"]
]);
const types = { ".css": "text/css", ".js": "text/javascript", ".mjs": "text/javascript", ".html": "text/html" };

export async function serveReview(port = 0, dev) {
  const bytes = reportFixture();
  const server = createServer(async (request, response) => {
    const path = request.url.split("?")[0];
    if (dev && path === "/dev-events" && request.method === "GET") return dev.subscribe(response);
    if (path === "/sample.nii" && request.method === "GET") {
      const range = /^bytes=(\d+)-(\d+)$/.exec(request.headers.range ?? "");
      const first = Number(range?.[1]), last = Number(range?.[2]);
      if (!range || first > last || last >= bytes.length) {
        return response.writeHead(416, { "Content-Range": "bytes */" + bytes.length }).end();
      }
      response.writeHead(206, {
        "Content-Type": "application/octet-stream", "Cache-Control": "no-store",
        "Content-Range": "bytes " + first + "-" + last + "/" + bytes.length,
        "Content-Length": last - first + 1
      });
      // Withhold the tail long enough to interact with the first frame.
      const send = () => response.end(bytes.subarray(first, last + 1));
      if (first !== 632) return send();
      const timer = setTimeout(send, 1800);
      response.once("close", () => clearTimeout(timer));
      return;
    }
    const module = /^\/(?:test-host\/lib\/)?(geometry|viewer)\/([a-z0-9-]+\.mjs)$/.exec(path);
    let file = module ? "../build/" + module[1] + "/" + module[2] : assets.get(path);
    if (dev && path === "/dev-reload.mjs") file = "./dev-reload.mjs";
    if (!file || request.method !== "GET") return response.writeHead(404).end();
    try {
      let data = await readFile(new URL(file, import.meta.url));
      if (dev && (path === "/" || path === "/viewer/")) {
        const script = '<script type="module" src="/dev-reload.mjs?' + dev.version + '"></script>';
        data = data.toString().replace("</head>", script + "</head>");
      }
      response.writeHead(200, {
        "Content-Type": types[extname(file)] + "; charset=utf-8",
        "Cache-Control": "no-store",
        "Content-Security-Policy": "default-src 'self'; connect-src 'self'; frame-ancestors 'none'"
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
