// SPDX-License-Identifier: AGPL-3.0-or-later

// This is the restricted guide format, not a general Markdown renderer.
// Keep shared examples atomic so neither headings nor slots inside them
// can alter the bilingual document structure.
export function* guideLines(markdown, path, french = false) {
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  for (let i = 0; i < lines.length; i++) {
    const text = lines[i];
    const location = path + ":" + (i + 1);
    if (/^ *(?:````|~~~)/.test(text)) {
      throw Error(location + " use triple backticks for shared examples");
    }
    if (/^ *```/.test(text)) {
      if (french) throw Error(location + " use <!-- code --> for the shared example");
      const start = i;
      while (++i < lines.length && !/^ *``` *$/.test(lines[i])) {}
      if (i === lines.length) throw Error(location + " unclosed code fence");
      yield { kind: "code", text: lines.slice(start, i + 1).join("\n"), line: start + 1 };
      continue;
    }
    const marker = text.match(/^ *<!-- (code|MRI preview|Example gallery) --> *$/);
    if (!french && text.trim() === "<!-- code -->") {
      throw Error(location + " unexpected French code slot");
    }
    const heading = text.match(/^ {0,3}(#{1,6})[ \t]+(.+?)\s*$/);
    yield {
      kind: marker ? "marker" : heading ? "heading" : "text",
      text,
      line: i + 1,
      ...(marker ? { marker: marker[1] } : {}),
      ...(heading ? { depth: heading[1].length, title: heading[2] } : {})
    };
  }
}

export function plainHeading(text) {
  return text.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").replaceAll("`", "");
}

// Both editions use the English heading IDs, including duplicate suffixes.
export function headingId(text, ids) {
  const base = plainHeading(text).toLowerCase().replace(/[^\p{L}\p{N}_ -]/gu, "").replaceAll(" ", "-");
  let id = base;
  for (let n = 1; ids.has(id); n++) id = base + "-" + n;
  return id;
}
