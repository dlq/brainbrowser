// SPDX-License-Identifier: AGPL-3.0-or-later
import { execFileSync } from "node:child_process";

// Read only the new side of zero-context hunks. A line of source can itself
// look like a +++ header. Only the unprefixed diff header starts a file.
export function changes(root, base) {
  const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 32 * 1024 * 1024 });
  const revision = git("rev-parse", "--verify", "--end-of-options", base + "^{commit}").trim();
  const diff = git("diff", "--no-ext-diff", "--no-textconv", "--no-color", "--no-renames",
    "--src-prefix=a/", "--dst-prefix=b/", "--inter-hunk-context=0", "-U0", revision, "--", "src");
  const lines = new Map();
  for (const block of diff.split(/^diff --git /m)) {
    const file = block.match(/^a\/.+ b\/(src\/.+)\n/)?.[1];
    if (!file) continue;
    const spans = [];
    for (const [, start, count = "1"] of block.matchAll(/^@@ -[\d,]+ \+(\d+)(?:,(\d+))? @@/gm)) {
      spans.push([Number(start), Number(start) + Number(count)]);
    }
    lines.set(file, n => spans.some(([start, end]) => n >= start && n < end));
  }
  for (const file of git("ls-files", "--others", "--exclude-standard", "-z", "--", "src").split("\0")) {
    if (file) lines.set(file, () => true);
  }
  return { revision, lines };
}
