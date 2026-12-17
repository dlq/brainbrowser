// SPDX-License-Identifier: AGPL-3.0-or-later
// Run a temporary test extension, without opening a project or the user's profile.
import { downloadAndUnzipVSCode } from "@vscode/test-electron";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { installViewer } from "../embedding/install.mjs";
import niftiFixture from "../nifti1-fixture.js";
import { installExplorer } from "../explorer/editor.mjs";
import { runRemote } from "./remote.mjs";

const explorer = process.env.BB_EXPLORER_SOURCE;
const output = process.env.BB_FINDING_DIR;
if (output && !explorer) throw Error("The finding trial requires BB_EXPLORER_SOURCE");
const version = process.env.BB_VSCODE_VERSION;
const installed = process.env.BB_VSCODE_EXECUTABLE;
const remoteServer = process.env.BB_CODE_OSS_SERVER;
const https = process.env.BB_VSCODE_HTTPS === "1";
if (remoteServer && !installed) throw new Error("Supply the matching VSCodium desktop executable");
if (version && !/^(stable|\d+\.\d+\.\d+)$/.test(version)) throw new Error("Expected stable or a VS Code version");
if (version && installed) throw new Error("Specify one of BB_VSCODE_VERSION and BB_VSCODE_EXECUTABLE");
if (!version && !installed) throw new Error("Specify a VS Code executable or set BB_VSCODE_VERSION=stable to download");
// macOS limits Unix socket paths to 103 bytes including the VS Code suffix.
const temp = realpathSync(mkdtempSync(join(tmpdir(), "bb-")));
try {
  const dist = installViewer(temp);
  const extension = join(temp, "extension");
  mkdirSync(extension);
  writeFileSync(join(extension, "package.json"), JSON.stringify({
    name: "brainbrowser-smoke", publisher: "local", version: "0.0.0", private: true,
    contributes: explorer ? installExplorer(explorer, temp, extension, dist) : undefined,
    engines: { vscode: "^1.96.0" }, main: "./extension.cjs", activationEvents: [], extensionKind: ["workspace"]
  }));
  writeFileSync(join(extension, "extension.cjs"), "exports.activate = () => {};\n");
  mkdirSync(join(extension, "assets"));
  copyFileSync(join(import.meta.dirname, "tests.cjs"), join(extension, "tests.cjs"));
  copyFileSync(join(import.meta.dirname, "web.js"), join(extension, "assets/web.js"));
  if (https) {
    copyFileSync(join(import.meta.dirname, "stream.mjs"), join(extension, "assets/stream.mjs"));
    copyFileSync(join(import.meta.dirname, "transfer.cjs"), join(extension, "transfer.cjs"));
  }
  const data = niftiFixture([5, 7, 4], [2, 3, 4], 4, [[0,-3,0,10], [2,0,0,20], [0,0,4,30]],
    (i,j,k,t) => 1000 * t + 100 * k + 10 * j + i);
  writeFileSync(join(extension, "fixture.nii"), new Uint8Array(data));
  const profile = join(temp, "profile");
  mkdirSync(join(profile, "User"), { recursive: true });
  writeFileSync(join(profile, "User/settings.json"), JSON.stringify({
    "telemetry.telemetryLevel": "off", "update.mode": "none", "extensions.autoCheckUpdates": false,
    "extensions.autoUpdate": false, "workbench.startupEditor": "none", "chat.disableAIFeatures": true
  }));
  const executable = installed ?? await downloadAndUnzipVSCode({ version, cachePath: join(temp, "bin") });
  // Keep Electron's default sandboxing in effect. Require the test result
  // file as well as exit code zero to catch silent launcher failures.
  const args = [
    "--user-data-dir=" + profile, "--extensions-dir=" + join(temp, "extensions"),
    "--skip-welcome", "--skip-release-notes", "--disable-updates"
  ];
  if (remoteServer) await runRemote({ executable, remoteServer, temp, args, extension });
  else execFileSync(executable, [
    ...args, "--disable-extensions",
    "--extensionDevelopmentPath=" + extension, "--extensionTestsPath=" + join(extension, "tests.cjs")
  ], { cwd: temp, stdio: "inherit", timeout: 120_000 });
  const report = JSON.parse(readFileSync(join(extension, "verified.json"), "utf8"));
  if (report.remote !== Boolean(remoteServer)) throw new Error("Unexpected extension host");
  if (!!explorer !== !!report.explorer) throw new Error("Unexpected Explorer trial mode");
  if (https !== !!report.transfer) throw new Error("Unexpected acquisition mode");
  if (version && version !== "stable" && report.version !== version) throw new Error("Unexpected VS Code version");
  if (explorer) {
    // Check the webview JSON with a separate, headless installation entry.
    const { decodeNifti, verifyFinding } = await import(pathToFileURL(join(dist, "geometry/index.mjs")));
    const bytes = readFileSync(join(extension, "scan.nii"));
    const json = readFileSync(join(extension, "finding.json"), "utf8");
    const finding = verifyFinding(decodeNifti(bytes), { id: "phantom-reflected", revision: "v1" }, JSON.parse(json));
    assert.equal(finding.value, 128);
    assert.equal(finding.state.frame, 7);
    assert.deepEqual(finding.state.storedVoxel, [22,17,8]);
    assert.deepEqual(finding.state.worldMM, [-76,-7.5,-12]);
    assert.ok(finding.note === "Synthetic <QC> & follow-up");
    if (output) {
      mkdirSync(output, { mode: 0o700 });
      writeFileSync(join(output, "scan.nii"), bytes, { flag: "wx", mode: 0o600 });
      writeFileSync(join(output, "finding.json"), json, { flag: "wx", mode: 0o600 });
    }
    report.explorer.findingVerified = true;
  }
  console.log("Verified packaged viewer in VS Code webview", JSON.stringify(report));
} finally {
  rmSync(temp, { recursive: true, force: true });
}
