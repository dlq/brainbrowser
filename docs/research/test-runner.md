# P0.2 · Legacy browser suite and PR #374

Both historical test pages passed over loopback HTTP at the
[2.5.6 baseline](https://github.com/aces/brainbrowser/tree/671e08bf3581ed72bcf68114ee867dde4fe713c4/test)
and [PR #374 revision](https://github.com/aces/brainbrowser/tree/85859bb076ae9dc0b4f15f9e5e066ea9d6e17d63/test).
Each row below passed independently in Chromium 160.0.8195.19 and WebKit
27.2 on macOS arm64 with Node 24.24.0 and Playwright 1.66.0.

| Revision | QUnit | Event model | Tree store | Failed assertions |
| --- | --- | --- | --- | --- |
| `671e08b` | 1.14.0 vendored | 62 tests, 83 assertions | 5 tests, 7 assertions | 0 |
| `85859bb` | 2.26.0 cached | 62 tests, 83 assertions | 5 tests, 7 assertions | 0 |

Each revision ran 67 tests and 90 assertions per browser. There were no
page errors, failed requests or unmapped routes. This comparison used
the HTML and browser assets directly. The [previous Grunt experiment](evidence.md#grunt-compatibility)
records the installation, lint and callback failures separately. Its
unresolved 404 came from a larger temporary port and is outside these
two historical suites.

## What the proposal changes

[PR #374](https://github.com/aces/brainbrowser/pull/374/files) changes
the two HTML wrappers to load npm QUnit `^2.21.0`. Its Grunt configuration
starts Connect on port 8000 and passes an HTTP base to the QUnit plugin.
It also updates other Grunt plugins, passes Chrome sandbox-disabling
flags and changes an unrelated demo. See the [version comparison](../design/dependencies.md#1-test-and-build-infrastructure).

The [pinned Git tree](https://api.github.com/repos/aces/brainbrowser/git/trees/85859bb076ae9dc0b4f15f9e5e066ea9d6e17d63?recursive=1)
has the same Git blob IDs as the baseline for both test scripts and
all four BrainBrowser scripts they load. The PR commit was absent from
the local object store. The replay reconstructs its two HTML files from
the local baseline and verifies both Git blob IDs before serving them.
The cached QUnit release satisfies the proposed range. Historical Grunt tasks
and dependency installation were excluded from the replay.

The fork's [current runner](../../test/run-qunit.cjs) uses locked QUnit 3
and Playwright interception. At [the comparison revision](https://github.com/dlq/brainbrowser/tree/c4b14b3ae85e671104ee28f81e056247482eed9f/test)
the tree store script was unchanged and the event script added three
lifecycle tests without deleting any originals. The fork keeps all 67
tests. Upstream coordination remains deferred.

## Reproduce the HTTP comparison

Run from the repository root with the baseline Git object, the fork's
[test dependencies](../../test/README.md), Chromium, WebKit and `tar`
available. The command uses the default npm cache or an explicit
`QUNIT_TGZ` path to an existing `qunit-2.26.0.tgz`. It checks the
archive's SHA-512 against the cached registry integrity value.
Only the two QUnit assets are read from that archive. A fresh temporary
directory holds the allowlisted files, and the server binds to an ephemeral
port on 127.0.0.1. Each page gets a fresh browser context. Nonlocal
requests are blocked, and a browser favicon request receives an empty
204 response. The `?pr=374` query selects the verified wrapper.

<details>
<summary>Offline replay command</summary>

```sh
node --input-type=commonjs <<'JS'
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const { createHash } = require("node:crypto");
const { mkdtempSync, readFileSync, rmSync, writeFileSync } = require("node:fs");
const { createServer } = require("node:http");
const { homedir, tmpdir } = require("node:os");
const { join } = require("node:path");
const { chromium, webkit } = require("./test/node_modules/playwright");
const sha = (algo, data) => createHash(algo).update(data).digest("hex");
const base = "671e08bf3581ed72bcf68114ee867dde4fe713c4";
const blob = path => execFileSync("git", ["show", base + ":" + path]);
const pages = {
  "event-model": ["fd6af30e6814bd3d4b7e48b0f6413dc314b486b6", 62, 83],
  "tree-store": ["cf0003c8e595dc32f5d213808f0191a234c96363", 5, 7]
};

async function replay(dir) {
  const sri = "KSv16YomcYmiK90qTOJl3Bm5IvTf2upqQDdBQWCvSQWe94FWobnUgKOpvpvZdG7VkDt3TJSI8k8g9+GGGEd7Fw==";
  const hash = Buffer.from(sri, "base64").toString("hex");
  const archive = process.env.QUNIT_TGZ || join(homedir(), ".npm/_cacache/content-v2/sha512",
    hash.slice(0, 2), hash.slice(2, 4), hash.slice(4));
  const bytes = readFileSync(archive);
  assert.equal(sha("sha512", bytes), hash);
  const assets = new Map();
  function add(path, body) {
    const file = join(dir, String(assets.size));
    writeFileSync(file, body);
    assets.set(path, file);
  }
  for (const ext of ["css", "js"]) {
    add("/test/lib/qunit-1.14.0." + ext, blob("test/lib/qunit-1.14.0." + ext));
    add("/node_modules/qunit/qunit/qunit." + ext,
      execFileSync("tar", ["-xOz", "-f", "-", "package/qunit/qunit." + ext], { input: bytes }));
  }
  for (const name of ["brainbrowser.js", "core/tree-store.js", "lib/utils.js", "lib/events.js"]) {
    add("/test/brainbrowser/" + name, blob("src/brainbrowser/" + name));
  }
  for (const [name, [id]] of Object.entries(pages)) {
    const file = "test/" + name + "-test";
    const html = blob(file + ".html").toString();
    const pr = html.replaceAll("lib/qunit-1.14.0", "../node_modules/qunit/qunit/qunit")
      .replace(name === "event-model" ? "  <link" : "<link", "<link");
    assert.equal(sha("sha1", "blob " + Buffer.byteLength(pr) + "\0" + pr), id);
    add("/" + file + ".js", blob(file + ".js"));
    add("/" + file + ".html", html);
    add("/" + file + ".html?pr=374", pr);
  }
  const errors = [];
  const server = createServer((req, res) => {
    if (req.url === "/favicon.ico") return res.writeHead(204).end();
    const file = assets.get(req.url);
    if (!file || req.method !== "GET") {
      errors.push(req.url);
      return res.writeHead(404).end();
    }
    const type = req.url.endsWith(".js") ? "text/javascript" : req.url.endsWith(".css") ? "text/css" : "text/html";
    res.writeHead(200, { "Content-Type": type, "Cache-Control": "no-store" }).end(readFileSync(file));
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const origin = "http://127.0.0.1:" + server.address().port;
  try {
    for (const engine of [chromium, webkit]) {
      const browser = await engine.launch();
      try {
        for (const suffix of ["", "?pr=374"]) {
          for (const [name, [, expected, assertions]] of Object.entries(pages)) {
            const page = await browser.newPage({ serviceWorkers: "block" });
            await page.route("**/*", route => new URL(route.request().url()).origin === origin ?
              route.continue() : route.abort());
            page.on("pageerror", error => errors.push(error.message));
            page.on("requestfailed", request => errors.push(request.url()));
            await page.goto(origin + "/test/" + name + "-test.html" + suffix);
            await page.waitForSelector("#qunit-testresult .total", { timeout: 10000 });
            const stats = await page.evaluate(() => ({
              version: QUnit.version, passed: document.querySelectorAll("#qunit-tests > li.pass").length,
              assertions: QUnit.config.stats.all, failed: QUnit.config.stats.bad
            }));
            console.log(engine.name(), browser.version(), suffix || "baseline", name, stats);
            assert.equal(stats.passed, expected);
            assert.equal(stats.assertions, assertions);
            assert.equal(stats.failed, 0);
            assert.deepEqual(errors, []);
            await page.close();
          }
        }
      } finally { await browser.close(); }
    }
  } finally { server.close(); }
}

const dir = mkdtempSync(join(tmpdir(), "bb-qunit-"));
replay(dir).finally(() => rmSync(dir, { recursive: true, force: true }));
JS
```

</details>
