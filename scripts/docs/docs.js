// SPDX-License-Identifier: AGPL-3.0-or-later
const menu = document.querySelector("#menu");
const navigation = document.querySelector("#navigation");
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

document.addEventListener("keydown", event => {
  if (event.key === "Escape" && navigation.classList.contains("open")) {
    toggle(false);
    menu.focus();
  }
});
for (const event of ["click", "focusin"]) {
  document.addEventListener(event, ({ target }) => {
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
