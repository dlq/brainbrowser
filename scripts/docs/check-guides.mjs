// SPDX-License-Identifier: AGPL-3.0-or-later
import { readdirSync } from "node:fs";
import { checkFacts } from "./facts.mjs";
import { checkFreshness } from "./freshness.mjs";
import { readGuides } from "./guides.mjs";
import { frenchGuide } from "./locales.mjs";

// Keep the reviewed text separate from injected code. Technical checks use
// the complete instructions, including the commands readers will copy.
export function checkGuides({ accept } = {}) {
  const guides = readGuides();
  const issues = [];
  const names = new Set(guides.map(guide => guide.key + ".md.in"));
  for (const path of readdirSync(new URL("../../docs/fr-CA/", import.meta.url))) {
    if (path.endsWith(".md.in") && !names.has(path)) issues.push("Unpaired guide docs/fr-CA/" + path);
  }
  const complete = [];
  for (const guide of guides) {
    if (!guide.english || !guide.french) continue; // Reported by checkFreshness.
    try {
      const french = frenchGuide(guide.key, guide.english, guide.french);
      complete.push({ ...guide, french });
    } catch (error) {
      issues.push(error.message);
    }
  }
  issues.push(...checkFacts(complete));
  if (accept && issues.length) throw Error(issues.join("\n"));
  const result = checkFreshness(guides, { accept });
  return { ...result, issues: [...issues, ...result.issues] };
}
