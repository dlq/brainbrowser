// SPDX-License-Identifier: AGPL-3.0-or-later
// Exercise the real Code OSS remote host and webview bridge over loopback.
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { pathToFileURL } from "node:url";

async function ready(server) {
  const lines = createInterface({ input: server.stdout });
  const timeout = setTimeout(() => lines.close(), 20000);
  try {
    for await (const line of lines) {
      const match = /^Extension host agent listening on (\d+)$/.exec(line);
      if (match) return Number(match[1]);
    }
    throw new Error("Code OSS extension host unavailable");
  } finally {
    clearTimeout(timeout);
    server.stdout.resume();
  }
}

export async function runRemote({ executable, remoteServer, temp, args, extension }) {
  if (process.platform === "win32") throw new Error("The loopback test needs a POSIX desktop and server");
  const desktop = join(dirname(executable), process.platform === "darwin" ? "../Resources/app" : "resources/app");
  const product = root => JSON.parse(readFileSync(join(root, "product.json"), "utf8"));
  const service = product(remoteServer);
  if (service.applicationName !== "codium" || service.serverLicensePrompt || !service.commit ||
      product(desktop).commit !== service.commit) throw new Error("Expected matching VSCodium builds");

  const resolver = join(temp, "extensions/resolver");
  mkdirSync(resolver, { recursive: true });
  writeFileSync(join(resolver, "package.json"), JSON.stringify({
    name: "brainbrowser-resolver", publisher: "local", version: "0.0.0", private: true,
    engines: { vscode: "^1.96.0" }, main: "./resolver.cjs", extensionKind: ["ui"],
    activationEvents: ["onResolveRemoteAuthority:brainbrowser"], enabledApiProposals: ["resolvers"]
  }));
  copyFileSync(join(import.meta.dirname, "resolver.cjs"), join(resolver, "resolver.cjs"));

  const token = randomBytes(32).toString("hex");
  const tokenFile = join(temp, "token");
  writeFileSync(tokenFile, token, { mode: 0o600 });
  const env = { HOME: temp, TMPDIR: temp, PATH: "/usr/bin:/bin", SHELL: "/bin/sh" };
  const client = { ...env, VSCODE_CLI: "1" };
  for (const name of ["LANG", "DISPLAY", "XAUTHORITY", "XDG_RUNTIME_DIR", "WAYLAND_DISPLAY", "DBUS_SESSION_BUS_ADDRESS"]) {
    if (process.env[name]) client[name] = process.env[name];
  }
  const server = spawn(join(remoteServer, "node"), [
    join(remoteServer, "out/server-main.js"), "--host=127.0.0.1", "--port=0",
    "--connection-token-file=" + tokenFile, "--disable-telemetry", "--disable-experiments",
    "--force-disable-user-env", "--server-data-dir=" + join(temp, "server")
  ], { cwd: temp, env: { ...env, BB_SERVER_PROCESS: "loopback" }, stdio: ["ignore", "pipe", "inherit"] });
  try {
    await once(server, "spawn");
    const port = await ready(server);
    writeFileSync(join(resolver, "connection.json"), JSON.stringify({ port, token }), { mode: 0o600 });
    const workspace = join(temp, "workspace");
    mkdirSync(workspace);
    const remote = path => "vscode-remote://brainbrowser+test" + pathToFileURL(path).pathname;
    const editor = spawn(executable, [
      ...args, "--disable-telemetry", "--disable-experiments", "--use-inmemory-secretstorage",
      "--enable-proposed-api=local.brainbrowser-resolver", "--folder-uri=" + remote(workspace),
      "--extensionDevelopmentPath=" + remote(extension),
      "--extensionTestsPath=" + remote(join(extension, "tests.cjs"))
    ], { cwd: temp, env: client, stdio: "inherit", timeout: 90000 });
    const [code] = await once(editor, "exit");
    if (code !== 0) throw new Error("Code OSS remote test failed");
  } finally {
    if (server.kill()) {
      const timer = setTimeout(() => server.kill("SIGKILL"), 5000);
      await once(server, "exit");
      clearTimeout(timer);
    }
  }
}
