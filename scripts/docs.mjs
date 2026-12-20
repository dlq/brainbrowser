// SPDX-License-Identifier: AGPL-3.0-or-later
import { execFileSync } from "node:child_process";
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { buildDocs } from "./build-docs.mjs";
import { checkGuides } from "./docs/check-guides.mjs";
import { createLocalizer } from "./docs/locales.mjs";

const root = resolve(import.meta.dirname, "..");

// A clean checkout has no archives or dist tree. Generate current declarations
// in isolation, even when a developer has an older private build on disk.
function declarations(dir) {
  const out = join(dir, "src/viewer/dist");
  execFileSync(process.execPath, ["test/node_modules/typescript/bin/tsc", "-p", "src/viewer",
    "--emitDeclarationOnly", "--outDir", out], { cwd: root, stdio: "inherit" });
  for (const id of ["viewer", "geometry"]) {
    const path = "src/" + id;
    mkdirSync(join(dir, path), { recursive: true });
    copyFileSync(join(root, path, "package.json"), join(dir, path, "package.json"));
  }
  cpSync(join(out, "geometry"), join(dir, "src/geometry/dist"), { recursive: true });
}

function inspectTranslations(issues) {
  const dir = mkdtempSync(join(tmpdir(), "brainbrowser-languages-"));
  try {
    declarations(dir);
    const localizer = createLocalizer({ report: issue => issues.add(issue) });
    for (const publishing of [true, false]) {
      buildDocs({ publishing, output: join(dir, publishing ? "pages" : "offline"),
        declarations: dir, audit: true, localizer });
    }
    const { counts, missing, entries } = localizer.summary();
    const total = Object.values(counts).reduce((sum, count) => sum + count, 0);
    console.log("French catalogues   " + (total - missing) + "/" + total + " messages across UI and API");
    console.log("API entries checked  " + entries + " across both references");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function main([command, ...args]) {
  const accept = command === "accept";
  if (!["status", "check", "accept"].includes(command) || (accept ? args.length !== 1 || !/^[-\w]+#[^#]+$/.test(args[0]) : args.length)) {
    throw Error("Usage: node scripts/docs.mjs status | check | accept 'page#section'");
  }
  const review = checkGuides({ accept: args[0] });
  if (accept) {
    console.log("Recorded " + args[0] + ". Check the diff in docs/fr-CA/freshness.json.");
    console.log("Run node scripts/docs.mjs status to see any remaining changes.");
    return;
  }
  console.log("BrainBrowser documentation   en-CA / fr-CA");
  console.log("Current guides       " + review.currentPages + "/" + review.pages);
  console.log("Current sections     " + review.current + "/" + review.total);
  const issues = new Set(review.issues);
  try {
    inspectTranslations(issues);
  } catch (error) {
    issues.add("Could not finish the catalogue checks. " + error.message);
    process.exitCode = 1;
  }
  if (issues.size) {
    console.error("\n" + [...issues].map(issue => "- " + issue).join("\n"));
    console.error("\nSee docs/design/localization.md before accepting changes.");
    if (command === "check") process.exitCode = 1;
  } else console.log("Both editions match the translation baseline.");
}

try {
  main(process.argv.slice(2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
