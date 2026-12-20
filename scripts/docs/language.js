// SPDX-License-Identifier: AGPL-3.0-or-later
// Each edition has its own URLs. Preserve shared bookmarks and public sample
// positions, without forwarding query parameters or arbitrary fragments.
{
  const link = document.querySelector("a[hreflang]");
  function updateLanguageLink() {
    const hash = location.hash;
    if (link.hasAttribute("data-follow") && link.hash && !document.getElementById(hash.slice(1))) return;
    const sample = /^#(bold|t1|synthetic|cutaway)(?:\/(\d{1,3},){2}\d{1,3}\/\d)?$/.test(hash);
    link.hash = sample || document.getElementById(hash.slice(1)) ? hash : "";
  }
  updateLanguageLink();
  window.addEventListener("hashchange", updateLanguageLink);
}
