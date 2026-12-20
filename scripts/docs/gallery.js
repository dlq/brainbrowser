// SPDX-License-Identifier: AGPL-3.0-or-later
{
  const gallery = document.querySelector(".gallery");
  if (gallery) {
    const filters = gallery.querySelector(".filters");
    const input = filters.querySelector("input");
    const category = filters.querySelector("select");
    const status = gallery.querySelector('[role="status"]');
    const items = gallery.querySelectorAll("li");
    const fold = value => value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()
      .replace(/\b[ld]['’]/g, "").replace(/['’]/g, "");
    function filter() {
      const words = fold(input.value.trim()).split(/\s+/);
      let count = 0;
      for (const item of items) {
        const text = fold(item.dataset.category + " " + item.textContent);
        item.hidden = (category.value && category.value !== item.dataset.category) ||
          !words.every(word => text.includes(word));
        if (!item.hidden) count++;
      }
      status.textContent = count ? count + (count === 1 ? " example" : " examples") :
        "No examples match. Try another term or clear the filters.";
    }
    function clear() {
      input.value = category.value = "";
      filter();
    }
    input.oninput = category.onchange = filter;
    filters.querySelector("button").onclick = () => {
      clear();
      input.focus();
    };
    filters.hidden = false;
    window.addEventListener("pageshow", filter);
    // A guide search result may point to an example hidden by an earlier filter.
    window.addEventListener("hashchange", () => {
      const target = document.getElementById(location.hash.slice(1));
      if (target?.closest(".gallery li[hidden]")) {
        clear();
        target.scrollIntoView();
      }
    });
    for (const button of gallery.querySelectorAll("[data-preview]")) {
      const choice = document.querySelector(`[data-scan="${button.dataset.preview}"]`);
      button.onclick = () => {
        choice.focus();
        choice.scrollIntoView({ block: "start" });
        choice.click();
      };
      button.hidden = false;
    }
  }
}

// All recipes stay readable in Markdown and without JavaScript. Keep the
// visible command block intact so its copy button always copies that project.
{
  const projects = new Map();
  const choice = document.createElement("select");
  for (const code of document.querySelectorAll("#start-a-new-project ~ .snippet .shell")) {
    const kind = code.textContent.match(/^node starter\.mjs (\w+)\n/)?.[1];
    const snippet = code.closest(".snippet");
    const label = snippet.previousElementSibling;
    if (!kind || !label.matches("p") || !label.querySelector("strong:only-child")) continue;
    projects.set(kind, snippet);
    choice.add(new Option(label.textContent, kind));
    label.hidden = true;
  }
  if (projects.size) {
    const control = document.createElement("label");
    control.className = "starter-choice";
    control.append("Project", choice);
    projects.values().next().value.before(control);
    function showProject() {
      for (const [kind, snippet] of projects) snippet.hidden = kind !== choice.value;
    }
    choice.addEventListener("change", showProject);
    window.addEventListener("pageshow", showProject);
    showProject();
  }
}
