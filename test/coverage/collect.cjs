// SPDX-License-Identifier: AGPL-3.0-or-later
// Preload for Node test processes. VM fixtures share the process counters.
const { writeFileSync } = require("node:fs");
const { join } = require("node:path");

let sequence = 0;
function save(source, hits) {
  if (!hits || !Object.keys(hits).length) return;
  const name = source + "-" + process.pid + "-" + sequence++ + ".json";
  writeFileSync(join(process.env.BB_COVERAGE_DIR, name), JSON.stringify(hits));
}
globalThis.__coverage__ = {};
process.on("exit", () => save("node", globalThis.__coverage__));

// The test runner owns every page. Collect the old document before each
// navigation, including reloads inside a test, and before its final close.
exports.capturePages = browser => {
  writeFileSync(join(process.env.BB_COVERAGE_DIR, "..", "chromium-version"), browser.version());
  const open = browser.newPage.bind(browser);
  browser.newPage = async options => {
    const page = await open(options);
    await page.addInitScript(() => {
      const hits = globalThis.workerHits = [];
      // Keep one cumulative snapshot per worker. Messages on this port
      // arrive in order, even when the host terminates on the first reply.
      globalThis.Worker = class extends Worker {
        constructor(...args) {
          super(...args);
          let index;
          this.addEventListener("message", event => {
            if (!event.data?.__bbWorkerCoverage) return;
            event.stopImmediatePropagation();
            index ??= hits.length;
            hits[index] = event.data.__bbWorkerCoverage;
          });
        }
      };
    });
    for (const method of ["goto", "reload", "close"]) {
      const action = page[method].bind(page);
      page[method] = async (...args) => {
        if (!page.isClosed() && page.url() !== "about:blank") {
          const [main, ...workers] = await page.evaluate(() => [globalThis.__coverage__, ...globalThis.workerHits]);
          save("page", main);
          for (const hits of workers) save("worker", hits);
        }
        return action(...args);
      };
    }
    return page;
  };
};
