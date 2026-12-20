// SPDX-License-Identifier: AGPL-3.0-or-later
const panel = document.getElementById("example-code");
const file = panel.querySelector("select");
const raw = panel.querySelector(".raw");
const copy = panel.querySelector("button");
const code = panel.querySelector("code");
const templates = panel.querySelectorAll("template");
const label = copy.textContent;
let timer;
function showFile() {
  clearTimeout(timer);
  copy.textContent = label;
  code.textContent = templates[file.selectedIndex].content.textContent;
  code.parentElement.scrollTo(0, 0);
  raw.hidden = file.value === "HTML";
  if (!raw.hidden) raw.href = new URL(file.value, import.meta.url);
}
function reveal() {
  if (location.hash !== "#example-code") return;
  panel.open = true;
  panel.scrollIntoView({ block: "start" });
}
file.onchange = showFile;
panel.ontoggle = () => { if (panel.open) showFile(); };
copy.onclick = async () => {
  try {
    await navigator.clipboard.writeText(code.textContent);
    copy.textContent = "Copied";
  } catch {
    const range = document.createRange();
    range.selectNodeContents(code);
    getSelection().removeAllRanges();
    getSelection().addRange(range);
    copy.textContent = "Selected";
  }
  clearTimeout(timer);
  timer = setTimeout(() => { copy.textContent = label; }, 1800);
};
window.addEventListener("hashchange", reveal);
reveal();
