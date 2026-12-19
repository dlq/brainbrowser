// SPDX-License-Identifier: AGPL-3.0-or-later
// Shared reporting for the loopback viewer, volume and remote benchmarks.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { cpus, release } from "node:os";

export function environment() {
  return { node: process.version, playwright: createRequire(import.meta.url)("playwright/package.json").version,
    os: process.platform, release: release(), arch: process.arch, cpu: cpus()[0]?.model };
}

export function distribution(times) {
  assert.ok(times.every(Number.isFinite));
  const sorted = times.toSorted((a, b) => a - b), n = sorted.length;
  return { n, median: (sorted[Math.floor(n / 2)] + sorted[Math.floor((n - 1) / 2)]) / 2,
    p95: n >= 20 ? sorted[Math.ceil(n * 0.95) - 1] : null };
}

// Record the scripts the browser actually loaded, including dynamic imports.
export function trackScripts(page) {
  const hash = data => createHash("sha256").update(data).digest("hex");
  const scripts = [];
  page.on("response", response => {
    if (response.request().resourceType() !== "script") return;
    const path = new URL(response.url()).pathname;
    scripts.push(response.body().then(bytes => [path, hash(bytes)]));
  });
  return async () => hash(JSON.stringify((await Promise.all(scripts)).sort()));
}

export async function runBenchmark({ server, url }, launch, report, run) {
  let browser;
  try {
    browser = await launch();
    report.environment.browser = browser.version();
    await run(browser, url);
  } catch (error) {
    report.failures.push(error.message);
    process.exitCode = 1;
  } finally {
    try {
      await browser?.close();
    } finally {
      server.closeAllConnections();
      server.close();
      console.log(JSON.stringify(report, null, 2));
    }
  }
}
