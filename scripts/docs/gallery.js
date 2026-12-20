// SPDX-License-Identifier: AGPL-3.0-or-later
{
  const gallery = document.querySelector(".gallery");
  if (gallery) {
    const filters = gallery.querySelector(".filters");
    const input = filters.querySelector("input");
    const category = filters.querySelector("select");
    const status = gallery.querySelector('[role="status"]');
    const items = gallery.querySelectorAll("li");
    function filter() {
      const words = input.value.trim().toLowerCase().split(/\s+/);
      let count = 0;
      for (const item of items) {
        const text = (item.dataset.category + " " + item.textContent).toLowerCase();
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
