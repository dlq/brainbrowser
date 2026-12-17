// SPDX-License-Identifier: AGPL-3.0-or-later
// Temporary UI extension. Only resolves the test server launched by remote.mjs.
const vscode = require("vscode");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");

exports.activate = context => {
  const { port, token } = JSON.parse(readFileSync(join(__dirname, "connection.json"), "utf8"));
  context.subscriptions.push(vscode.workspace.registerRemoteAuthorityResolver("brainbrowser", {
    resolve(authority) {
      if (authority !== "brainbrowser+test") throw new Error("Unexpected authority");
      return new vscode.ResolvedAuthority("127.0.0.1", port, token);
    }
  }));
};
