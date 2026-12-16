// Run the same self-contained QUnit pages as Grunt without building the library.
const playwright = require("playwright");
const { readdirSync } = require("node:fs");
const { join } = require("node:path");
const { pathToFileURL } = require("node:url");

async function run(browser, file) {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("requestfailed", request => errors.push(request.url()));
  try {
    const url = pathToFileURL(join(__dirname, file));
    await page.goto(url.href);
    const result = page.locator("#qunit-testresult");
    await result.locator(".total").waitFor({ timeout: 15000 });
    console.log(file, (await result.innerText()).trim());
    const failures = await page.locator("#qunit-tests > li.fail").allTextContents();
    if (failures.length || Number(await result.locator(".failed").innerText()) !== 0 ||
        !(Number(await result.locator(".total").innerText()) > 0)) {
      errors.push(failures[0]?.split("Source:")[0] || "QUnit did not pass");
    } else if (file.startsWith("nifti1-")) {
      const { serveGeometry, verifyNavigation } = await import("./verify-navigation.mjs");
      await serveGeometry(page);
      await verifyNavigation(page);
      await require("./dicom/verify.cjs")(page);
    }
  } catch (error) {
    errors.push(error.message);
  } finally {
    await page.close();
  }
  if (errors.length) {
    console.error(file, errors.join("\n"));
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
  const browser = await playwright[engine].launch();
  console.log(engine, browser.version());
  try {
    for (const file of files) await run(browser, file);
    const { verifyReview } = await import("./verify-review.mjs");
    await verifyReview(browser);
  } finally {
    await browser.close();
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
