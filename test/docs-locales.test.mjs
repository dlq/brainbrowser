// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import test from "node:test";
import { createLocalizer } from "../scripts/docs/locales.mjs";

function fixture(tables = {}, report) {
  return createLocalizer({ read: name => tables[name] ?? {}, report });
}

test("a public build refuses missing, blank or copied labels and messages", () => {
  const text = "Compare selected frames";
  for (const value of [undefined, "  ", text]) {
    const site = fixture({ ui: { [text]: value } });
    assert.throws(() => site.localize("<button>" + text + "</button>", true, "preview.html"),
      /preview\.html.*ui\.json.*Compare selected frames/);
  }
  assert.throws(() => fixture().localizeScript('status.textContent = "Select a frame";', true, "playback.mjs"),
    /playback\.mjs:1.*messages\.json.*Select a frame/);
});

test("accessible names and descriptions need translations even without visible text", () => {
  for (const attribute of ["aria-label", "aria-description", "aria-valuetext", "alt", "title", "placeholder"]) {
    const html = `<input\n${attribute} = 'Choose image'>`;
    assert.throws(() => fixture().localize(html, true), /ui\.json.*Choose image/);
    const site = fixture({ ui: { "Choose image": "Choisir l'image" } });
    assert.equal(site.localize(html, true), html.replace("Choose image", "Choisir l&#39;image"));
  }
});

test("the checker reports repeated omissions once and flags unused catalogue entries", () => {
  const issues = [];
  const site = fixture({ ui: { Open: "Ouvrir", Closed: "Fermé" } }, issue => issues.push(issue));
  for (const file of ["one.html", "two.html"]) {
    assert.equal(site.localize("<b>Open</b>", true, file), "<b>Ouvrir</b>");
    site.localize("<p>Close the scan</p>", true, file);
  }
  assert.equal(site.summary().missing, 1);
  assert.equal(issues.length, 2);
  assert.match(issues[0], /one\.html.*Close the scan/);
  assert.match(issues[1], /Unused.*Closed/);
});

test("both references require translated descriptions while preserving symbol names and code", () => {
  for (const name of ["api", "classic-api"]) {
    const html = '<article id="sample" data-name="sample"><h3>sample</h3><code>color</code><p>Returns</p></article>';
    for (const value of [undefined, "Returns"]) {
      const site = fixture({ [name]: { Returns: value } });
      assert.throws(() => site.localizeReference(html, name + ".html", true), /api\.json.*Returns/);
    }
    const site = fixture({ [name]: { Returns: "Résultat" } });
    assert.equal(site.localizeReference(html, name + ".html", true), html.replace("Returns", "Résultat"));
    assert.equal(site.summary().entries, 1);
  }
});

test("Canadian spelling and French text leave paths, examples and source templates intact", () => {
  const code = '<pre><code>color</code></pre><template>center</template><script>color()</script>';
  const html = '<a href="/color">Gray color</a>' + code;
  const site = fixture({ ui: { "Gray color": "Couleur grise" } });
  assert.equal(site.localize(html, false), html.replace("Gray color", "Grey colour"));
  assert.equal(site.localize(html, true), html.replace("Gray color", "Couleur grise"));
});


test("reference script closing tags with HTML whitespace preserve and translate scripts", () => {
  const html = '<article id="sample" data-name="sample"><h3>sample</h3></article>' +
    '<script>status.textContent = "Open";</SCRIPT >';
  const site = fixture({ messages: { Open: "Ouvrir" } });
  assert.equal(site.localizeReference(html, "api.html", true), html.replace('"Open"', '"Ouvrir"'));
});
