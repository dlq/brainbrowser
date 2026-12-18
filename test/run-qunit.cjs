// SPDX-License-Identifier: AGPL-3.0-or-later
const { launchGraphicsBrowser } = require("./graphics-browser.mjs");
const { readdirSync, readFileSync } = require("node:fs");
const { join } = require("node:path");

// Give each page a local, isolated HTTPS origin without opening a port.
// Only the script and stylesheet paths declared in this fixture are served.
async function loadPage(page, file, viewer) {
  const url = "https://brainbrowser.test/test/" + file;
  let html = readFileSync(join(__dirname, file), "utf8");
  if (viewer) {
    const source = /(?:<script src="brainbrowser\/[^"]+"><\/script>\s*)+/;
    if (!source.test(html)) throw new Error("Missing source scripts for " + file);
    html = html.replace(source,
      '<script src="../build/brainbrowser-2.5.6/brainbrowser.' + viewer + '-viewer.min.js"></script>\n');
  }
  const assets = new Map([[url, { body: html, contentType: "text/html" }]]);
  for (const [, path] of html.matchAll(/(?:<script src|<link rel="stylesheet" href)="([^"]+)"/g)) {
    // Use the actual source directory even on checkouts without symlinks.
    const base = path.startsWith("brainbrowser/") ? join(__dirname, "../src") : __dirname;
    const body = readFileSync(join(base, path));
    const contentType = path.endsWith(".css") ? "text/css" : "text/javascript";
    assets.set(new URL(path, url).href, { body, contentType });
  }
  await page.route("**/*", route => {
    const requestURL = route.request().url();
    // WebKit routes XHR to this page's in-memory blobs through Playwright.
    if (requestURL.startsWith("blob:https://brainbrowser.test/")) return route.continue();
    const asset = assets.get(requestURL);
    return asset ? route.fulfill(asset) : route.abort();
  });
  await page.goto(url);
}

// QUnit replays runEnd for late subscribers, including very short suites.
// Keep the report inside the browser and return only a compact summary.
function results() {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error("QUnit did not finish")), 15000);
    QUnit.on("runEnd", report => {
      clearTimeout(timeout);
      resolve(report);
    });
  }).then(report => {
    const tests = suite => suite.tests.concat(suite.childSuites.flatMap(tests));
    const all = tests(report);
    const assertions = all.reduce((total, test) => total + test.assertions.length, 0);
    const failures = all.flatMap(test => test.errors.map(error =>
      test.fullName.join(" / ") + ": " + error.message + "\n" + (error.stack || "")));
    return { status: report.status, counts: report.testCounts, assertions, failures };
  });
}

async function run(browser, file, viewer) {
  const page = await browser.newPage();
  const label = viewer ? viewer + " bundle " + file : file;
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("requestfailed", request => errors.push(request.url()));
  try {
    await loadPage(page, file, viewer);
    const { status, counts, assertions, failures } = await page.evaluate(results);
    console.log(label, counts.passed + "/" + counts.total + " tests passed,", assertions, "assertions");
    if (status !== "passed" || counts.total !== counts.passed || !assertions) {
      errors.push(failures[0] || "QUnit did not pass");
    } else if (file.startsWith("nifti1-")) {
      const { serveGeometry, verifyNavigation } = await import("./verify-navigation.mjs");
      await serveGeometry(page);
      await verifyNavigation(page);
      const { verifyFormats } = await import("./verify-formats.mjs");
      await verifyFormats(page);
      await require("./dicom/verify.cjs")(page);
    }
  } catch (error) {
    errors.push(error.message);
  } finally {
    await page.close();
  }
  if (errors.length) {
    console.error(label, errors.join("\n"));
    process.exitCode = 1;
  }
}

async function main() {
  const files = readdirSync(__dirname).filter(file => file.endsWith("-test.html"));
  if (!files.length) throw new Error("No QUnit pages found");
  const engine = process.env.BROWSER_ENGINE || "chromium";
  if (!["chromium", "firefox", "webkit"].includes(engine)) {
    throw new Error("Unknown browser engine: " + engine);
  }
  const browser = await launchGraphicsBrowser(engine);
  if (process.env.BB_COVERAGE_DIR) require("./coverage/collect.cjs").capturePages(browser);
  console.log(engine, browser.version());
  try {
    for (const file of files) await run(browser, file);
    for (const viewer of ["volume", "surface"]) {
      await run(browser, viewer + "-lifecycle-test.html", viewer);
    }
    await run(browser, "loader-test.html", "volume");
    const { verifyReview } = await import("./verify-review.mjs");
    await verifyReview(browser);
    const { verifyViewer } = await import("./verify-viewer.mjs");
    await verifyViewer(browser);
    const { verifyEmbedding } = await import("./verify-embedding.mjs");
    await verifyEmbedding(browser);
    const { verifyClassic } = await import("./verify-classic.mjs");
    await verifyClassic(browser);
  } finally {
    await browser.close();
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
