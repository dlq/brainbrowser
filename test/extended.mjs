// SPDX-License-Identifier: AGPL-3.0-or-later
// Reuse the default build and run the engine-independent checks only once.
import { execFileSync } from "node:child_process";

function run(engine, ...args) {
  execFileSync(process.execPath, args, {
    stdio: "inherit", env: { ...process.env, BROWSER_ENGINE: engine }
  });
}

run("chromium", process.env.npm_execpath, "test");
run("chromium", "test/dev-check.mjs");
run("chromium", process.env.npm_execpath, "run", "test:consumer");
for (const engine of ["firefox", "webkit"]) {
  run(engine, "test/run-qunit.cjs");
  run(engine, "test/benchmark-remote.mjs", "--verify-only");
}
run("chromium", "test/coverage/run.mjs");
