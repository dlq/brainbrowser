// SPDX-License-Identifier: AGPL-3.0-or-later
const menu = document.querySelector("#menu");
const navigation = document.querySelector("#navigation");
const query = document.querySelector("#query");
const results = document.querySelector("#matches");
const currentPage = navigation.querySelector('[aria-current="page"]');
if (currentPage) navigation.scrollTop = currentPage.offsetTop - navigation.clientHeight / 2;

function toggle(open) {
  menu.setAttribute("aria-expanded", String(open));
  navigation.classList.toggle("open", open);
}
menu.onclick = () => {
  toggle(!navigation.classList.contains("open"));
  if (navigation.classList.contains("open")) currentPage?.focus();
};

function search() {
  const input = query.value.trim().toLowerCase();
  results.hidden = !input;
  results.replaceChildren();
  if (!input) return;
  const terms = input.split(/\s+/);
  const keywords = terms.filter(word => !/^(a|an|can|do|how|i|my|the|to|your)$/.test(word));
  const words = keywords.length ? keywords : terms;
  const matches = [];
  for (const [url, guide, heading, text] of guideIndex) {
    const title = heading.toLowerCase(), section = guide.toLowerCase();
    if (!words.every(word => text.includes(word) || section.includes(word))) continue;
    // Prefer a matching task heading to a passing mention in another guide.
    let score = title === input ? 100 : 0;
    for (const word of words) {
      if (title.includes(word)) score += 4;
      if (section.includes(word)) score += 2;
    }
    matches.push({ url, guide, heading, score });
  }
  matches.sort((a, b) => b.score - a.score);
  for (const { url, guide, heading } of matches.slice(0, 9)) {
    const link = document.createElement("a");
    const label = document.createElement("small");
    link.href = url;
    label.textContent = guide;
    link.append(label, heading);
    results.append(link);
  }
  if (!matches.length) {
    results.append("No guide matches. ");
    const api = document.createElement("a");
    api.href = "api.html";
    api.textContent = "Search the API reference";
    results.append(api);
  }
}
query.oninput = query.onfocus = search;
document.addEventListener("keydown", event => {
  if (event.altKey || event.ctrlKey || event.metaKey) return;
  if (event.key === "/" && event.target !== query) {
    event.preventDefault();
    query.focus();
    query.select();
  } else if (event.key === "Escape") {
    if (!results.hidden) {
      query.focus();
      results.hidden = true;
    } else if (navigation.classList.contains("open")) {
      toggle(false);
      menu.focus();
    }
  } else if (!results.hidden && (event.target === query || results.contains(event.target))) {
    if (event.key === "Enter" && event.target === query) results.querySelector("a")?.click();
    if (["ArrowDown", "ArrowUp"].includes(event.key)) {
      event.preventDefault();
      const links = [query, ...results.querySelectorAll("a")];
      const index = links.indexOf(event.target) + (event.key === "ArrowDown" ? 1 : -1);
      links[(index + links.length) % links.length].focus();
    }
  }
});
for (const event of ["click", "focusin"]) {
  document.addEventListener(event, ({ target }) => {
    if (!target.closest(".search") || event === "click" && target.closest("#matches a")) results.hidden = true;
    if (!target.closest("#menu, nav")) toggle(false);
  });
}
const headings = [...document.querySelectorAll("article h2")];
const contents = [...document.querySelectorAll("aside a")];
function highlight() {
  const threshold = document.querySelector("header").offsetHeight + 48;
  const current = Math.max(0, headings.findLastIndex(h => h.getBoundingClientRect().top < threshold));
  contents.forEach((link, i) => {
    if (i === current) link.setAttribute("aria-current", "location");
    else link.removeAttribute("aria-current");
  });
}
document.addEventListener("scroll", highlight, { passive: true });
highlight();

for (const button of document.querySelectorAll(".snippet button")) {
  button.onclick = async () => {
    const code = button.previousElementSibling.querySelector("code");
    try {
      await navigator.clipboard.writeText(code.textContent);
      button.dataset.message = "Copied";
    } catch {
      const range = document.createRange();
      range.selectNodeContents(code);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      button.dataset.message = "Selected";
    }
    button.setAttribute("aria-label", button.dataset.message);
    setTimeout(() => {
      delete button.dataset.message;
      button.setAttribute("aria-label", "Copy code");
    }, 1800);
  };
}
