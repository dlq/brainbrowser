// SPDX-License-Identifier: AGPL-3.0-or-later
// The generated file calls this function with the index. No requests or
// imports are needed, including when a guide is opened directly from disk.
function searchDocumentation(index) {
  const fr = document.documentElement.lang === "fr-CA";
  const fold = value => value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()
    .replace(fr ? /\b[ld]['’]/g : /['’]/g, "");
  for (const row of index) {
    row[3] = fold(row[3]);
    if (row[4]) row[4] = row[4].map(fold);
  }
  const input = document.querySelector("#query, #search");
  const results = document.querySelector("#matches, #results");
  const reference = input.id === "search";
  const current = location.pathname.split("/").at(-1);
  const navigation = reference && document.querySelector("nav");
  const status = reference ? document.querySelector("#status") : document.createElement("div");
  if (reference) {
    input.form.hidden = false;
    input.form.onsubmit = event => event.preventDefault();
    input.placeholder = "Search API and guides";
    input.setAttribute("aria-label", input.placeholder);
    input.setAttribute("aria-controls", results.id);
  } else {
    status.className = "search-status";
    status.setAttribute("role", "status");
    input.parentElement.append(status);
  }

  function find(phrase) {
    // Match the first sentence of a pasted error. Keep the periods and
    // slashes in file names, methods and packages. Ignore call arguments.
    const name = phrase.replace(/^(?:uncaught )?(?:range|type)?error:\s*/i, "")
      .split(/\.\s/, 1)[0].replace(/[?!.,;]+$/, "").replace(/\([^()]*\)$/, "")
      .replace(/["`]/g, "").trim();
    const query = fold(name).replace(/\bcan’?t\b/g, "cannot").replace(/\bcouldn’?t\b/g, "could not");
    if (!query) return [];
    const terms = query.split(/\s+/);
    const ignore = fr ? /^(a|au|aux|comment|dans|de|des|du|en|la|le|les|ma|mon|ou|pour|sur|un|une)$/ :
      /^(a|an|are|can|do|does|for|how|i|in|is|my|of|the|to|what|where|which|why|your)$/;
    const keywords = terms.filter(word => !ignore.test(word));
    const words = keywords.length ? keywords : terms;
    const matches = [];
    for (const [url, group, heading, text, hints, context] of index) {
      const title = fold(heading), section = fold(group);
      if (!words.every(word => text.includes(word) || title.includes(word) || section.includes(word) || hints?.includes(word))) continue;
      // A symbol or task heading beats the same word in a description.
      let score = title === query ? 100 : section === query ? 50 : 0;
      // Some functions and types differ only in case (sourceRef and SourceRef).
      if (heading === name && group.includes("API") && group.includes(" · ")) score += 3;
      if (title.endsWith("." + query) && (query.includes(".") || title.indexOf(".") === title.lastIndexOf("."))) score += 20;
      if (section === "troubleshooting" || section === "depannage") score += /erreur|echec|invalide|error|fail|invalid|truncated|wrong|missing/.test(query) ? 2 : -2;
      if (reference && url.startsWith(current + "#")) score++;
      // Whole words outrank substrings such as "ras" inside "contrast".
      const tokens = title.split(/[^\p{L}\p{N}_]+/u);
      for (const word of words) {
        if (tokens.includes(word)) score += 6;
        else if (title.includes(word)) score += 3;
        if (section.includes(word)) score += 2;
        if (hints?.includes(word)) score += 7;
      }
      matches.push({ url, group, heading, score, context });
    }
    return matches.sort((a, b) => b.score - a.score);
  }

  function hide() {
    results.hidden = true;
    if (navigation) navigation.hidden = false;
    status.textContent = "";
  }
  function update() {
    const phrase = input.value.trim();
    results.replaceChildren();
    if (!phrase) return hide();
    const matches = find(phrase);
    const links = document.createDocumentFragment();
    for (const { url, group, heading, context } of matches) {
      const link = document.createElement("a");
      const label = document.createElement("small");
      link.href = reference && url.startsWith(current + "#") ? url.slice(current.length) : url;
      label.textContent = context ? group + " · " + context : group;
      link.append(label, heading);
      links.append(link);
    }
    results.append(links);
    const count = matches.length;
    status.textContent = count ? count + (count === 1 ? " result" : " results") : "No matches. Try a shorter term.";
    if (!count && !reference) results.textContent = status.textContent;
    results.hidden = false;
    results.scrollTop = 0;
    if (navigation) navigation.hidden = true;
  }

  input.oninput = input.onfocus = update;
  document.addEventListener("keydown", event => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.isComposing) return;
    if (event.key === "/" && !event.target.closest("input, textarea, select, [contenteditable]")) {
      event.preventDefault();
      input.focus();
      input.select();
    } else if (!results.hidden && (event.target === input || results.contains(event.target))) {
      if (event.key === "Escape") {
        event.preventDefault();
        input.focus();
        hide();
      } else if (event.key === "Enter" && event.target === input) {
        event.preventDefault();
        results.querySelector("a")?.click();
      } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        const links = [input, ...results.querySelectorAll("a")];
        const next = links.indexOf(event.target) + (event.key === "ArrowDown" ? 1 : -1);
        links[(next + links.length) % links.length].focus();
      }
    }
  });
  for (const event of ["click", "focusin"]) {
    document.addEventListener(event, ({ target }) => {
      if (target !== input && (!results.contains(target) || event === "click" && target.closest("a"))) hide();
    });
  }
}
