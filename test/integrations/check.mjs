// SPDX-License-Identifier: AGPL-3.0-or-later
// Bundle the cookbook verbatim against the installed archive in an empty host.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { build } from "esbuild";
import { chromium } from "playwright";
import { compileScript, parse } from "vue/compiler-sfc";
import { installArchive } from "../embedding/install.mjs";
import { checkStarters } from "../consumer-starters.mjs";

const { version } = JSON.parse(readFileSync(new URL("../../src/viewer/package.json", import.meta.url), "utf8"));
const archive = process.argv[2] || resolve("build/viewer/brainbrowser-viewer-" + version + ".tgz");
const guide = readFileSync(new URL("../../docs/guides/integrations.md", import.meta.url), "utf8");
function snippet(language) {
  const parts = guide.split("```" + language + "\n");
  assert.equal(parts.length, 2, "Expected one " + language + " example");
  return parts[1].split("\n```")[0];
}

const hosts = {
  React: `
    import { StrictMode } from "react";
    import { createRoot } from "react-dom/client";
    import { Scan } from "./Scan.tsx";
    const root = createRoot(document.querySelector("main"));
    window.openScan = file => root.render(<StrictMode><Scan file={file} /></StrictMode>);
    window.closeScan = () => root.unmount();
  `,
  Vue: `
    import { createApp, h, shallowRef } from "vue";
    import Scan from "./Scan.ts";
    const file = shallowRef();
    const app = createApp(() => file.value ? h(Scan, { file: file.value }) : null);
    app.mount("main");
    window.openScan = next => { file.value = next; };
    window.closeScan = () => app.unmount();
  `
};

async function verify(browser, directory, name) {
  const { outputFiles } = await build({
    stdin: {
      contents: 'import { sample } from "./sample.mjs"; window.sample = sample;\n' + hosts[name],
      resolveDir: directory,
      loader: "tsx"
    },
    bundle: true, write: false, jsx: "automatic",
    define: { __VUE_OPTIONS_API__: "true", __VUE_PROD_DEVTOOLS__: "false", __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: "false" }
  });
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.route("**/*", route => route.abort());
  page.setDefaultTimeout(8000);
  await page.setContent("<main></main>");
  await page.addScriptTag({ content: outputFiles[0].text });
  const panel = page.getByRole("region", { name: "Brain scan" });
  const status = panel.locator("p[role=status]");
  const open = () => page.evaluate(() => window.openScan(new File([window.sample()], "sample.nii")));

  await open();
  await panel.locator("canvas").first().press("ArrowRight");
  assert.match(await panel.locator(".brainbrowser-slices [role=status]").textContent(), /Frame 0\. Value 144\./);
  await page.evaluate(() => window.openScan(new File(["invalid"], "broken.nii")));
  await status.getByText("Could not open this scan.").waitFor();
  assert.equal(await panel.locator("canvas").count(), 0);

  // Force a file replacement while gzip detection is waiting on a Blob.
  // A late read should leave the new mount and its status alone.
  await page.evaluate(() => {
    const pending = new File(["invalid"], "slow.nii");
    pending.slice = () => ({
      arrayBuffer: () => new Promise(resolve => { window.finishRead = () => resolve(new ArrayBuffer(2)); })
    });
    window.openScan(pending);
  });
  await page.waitForFunction(() => !!window.finishRead);
  await status.getByText("Loading…").waitFor();
  await open();
  await panel.locator("canvas").nth(2).waitFor();
  await page.evaluate(() => window.finishRead());
  await panel.locator("canvas").first().press("ArrowRight");
  await page.waitForFunction(() => document.querySelector("p[role=status]").textContent === "");
  assert.equal(await panel.locator("canvas").count(), 3);
  assert.equal(await panel.locator(".brainbrowser-viewer").count(), 1);

  // Keep a reference to the actual host. Removing a framework subtree can
  // hide an undisposed viewer from a document-wide query.
  const host = await panel.locator(".brainbrowser-viewer").evaluateHandle(node => node.parentElement);
  await page.evaluate(() => window.closeScan());
  await panel.waitFor({ state: "detached" });
  assert.equal(await host.evaluate(node => node.childElementCount), 0);
  assert.deepEqual(errors, []);
  await page.close();
  console.log(name + " cookbook passed a keyboard pick, failed load, replacement during a read and disposal");
}

const temp = mkdtempSync(join(tmpdir(), "brainbrowser components "));
const dir = join(temp, "host");
let browser;
try {
  mkdirSync(dir);
  installArchive(dir, archive);
  // Both compilers resolve the host's installed archive first. The parent
  // supplies only the framework test tools. Junctions work on Windows.
  symlinkSync(join(import.meta.dirname, "node_modules"), join(temp, "node_modules"), "junction");
  copyFileSync(new URL("../../examples/consumer/sample.mjs", import.meta.url), join(dir, "sample.mjs"));
  writeFileSync(join(dir, "Scan.tsx"), snippet("tsx"));
  const { descriptor, errors } = parse(snippet("vue"), { filename: "Scan.vue" });
  assert.deepEqual(errors, []);
  // Check the original Vue setup script and its typed props. The SFC
  // compiler and browser exercise the template against the same source.
  writeFileSync(join(dir, "Setup.ts"), descriptor.scriptSetup.content);
  execFileSync(process.execPath, [join(import.meta.dirname, "../node_modules/typescript/bin/tsc"),
    "--strict", "--noEmit", "--target", "es2022", "--module", "esnext", "--moduleResolution", "bundler",
    "--jsx", "react-jsx", "Scan.tsx", "Setup.ts"], { cwd: dir, stdio: "inherit" });
  console.log("Strict TypeScript passed React TSX and the Vue setup script");
  writeFileSync(join(dir, "Scan.ts"), compileScript(descriptor, { id: "scan", inlineTemplate: true }).content);
  browser = await chromium.launch();
  await checkStarters(browser, dir, ["typescript", "react", "vue"]);
  for (const name of Object.keys(hosts)) await verify(browser, dir, name);
} finally {
  await browser?.close();
  rmSync(temp, { recursive: true, force: true });
}
