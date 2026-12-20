// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import test from "node:test";
import { translateScript } from "../scripts/docs/script-messages.mjs";

function inspect(source, html = markup => markup) {
  const found = [];
  const translated = translateScript(source, {
    file: "demo.mjs", html,
    message(text, line) {
      found.push([text, line]);
      return text.toUpperCase();
    }
  });
  return { found, translated };
}

test("UI messages carry source lines without changing identical selectors or state", () => {
  const script = `// status.textContent = "Hidden";
const button = document.querySelector('open');
button.dataset.state = "open";
button.classList.add("open");
button.textContent = active === 'open' ? "close" : 'open';
button.setAttribute("aria-label", "open");
button.setAttribute("aria-pressed", "true");
button.title = "help";
input.placeholder = 'choose';
if (!ready) throw new Error("failed");`;
  const { found, translated } = inspect(script);
  assert.deepEqual(found, [
    ["close", 5], ["open", 5], ["open", 6], ["help", 8], ["choose", 9], ["failed", 10]
  ]);
  assert.equal(translated.split("\n").slice(0, 4).join("\n"), script.split("\n").slice(0, 4).join("\n"));
  assert.match(translated, /active === 'open' \? "CLOSE" : 'OPEN'/);
});

test("local helpers, legend maps and template expressions translate only displayed text", () => {
  const script = [
    'const words = { "running": "playing", end: "finished" };',
    'const display = text => status.textContent = text;',
    'const label = words[mode];',
    'display(`frame ${number} of ${total}`);',
    'display(label);',
    'display(done ? "done" : "waiting");',
    'select.value = "running";',
    'new Option("show", "show");'
  ].join("\n");
  const { translated, found } = inspect(script);
  assert.equal(found.length, 7);
  assert.match(translated, /"running": "PLAYING", end: "FINISHED"/);
  assert.ok(translated.includes('display(`FRAME ${number} OF ${total}`)'));
  assert.ok(translated.includes('display(done ? "DONE" : "WAITING")'));
  assert.ok(translated.includes('select.value = "running";'));
  assert.ok(translated.includes('new Option("SHOW", "show")'));
});

test("inline HTML keeps tag attributes and interpolation code intact", () => {
  const template = '<button class="${busy ? "busy" : "idle"}">play ${index}</button>';
  const source = "node.innerHTML = `" + template + "`;\nnode.innerHTML = '<label title=\"frame\">play</label>';";
  const seen = [];
  const { translated, found } = inspect(source, markup => {
    seen.push(markup);
    return markup.replace("play", "lecture");
  });
  assert.deepEqual(found, []);
  assert.deepEqual(seen, [template, '<label title="frame">play</label>']);
  assert.equal(translated, source.replaceAll("play", "lecture"));
  assert.throws(() => inspect(source, markup => markup.replace("${index}", "")), /demo\.mjs:1.*interpolation/);
});

test("translations escape quotes, backticks and interpolation markers", () => {
  const source = "a.innerText = 'open'; b.title = `start ${n}`;";
  const translated = translateScript(source, {
    file: "demo.mjs",
    message: text => text === "open" ? "l'image" : "` ${literal} "
  });
  assert.equal(translated, "a.innerText = 'l\\'image'; b.title = `\\` \\${literal} ${n}`;");
});
