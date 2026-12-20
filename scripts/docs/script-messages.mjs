// SPDX-License-Identifier: AGPL-3.0-or-later
import { createRequire } from "node:module";

const require = createRequire(new URL("../../test/package.json", import.meta.url));
const { parse } = require("@babel/parser");
const { default: traverse } = require("@babel/traverse");

const fields = new Set(["textContent", "innerText", "title", "alt", "placeholder", "ariaLabel",
  "ariaDescription", "ariaValueText", "description", "hint", "label", "message"]);
const attributes = new Set(["aria-label", "aria-description", "aria-valuetext", "title", "placeholder", "alt"]);
const outputs = new Set(["output", "readout", "counter", "comparison", "probe", "delta", "coords", "time", "status"]);
const property = node => node?.computed ? node.property.value : node?.property?.name;

// Change only literal spans. Do not reprint scripts, alter identifiers or
// translate a selector just because it also happens to be a button label.
export function translateScript(source, { file, html, message }) {
  const ast = parse(source, { sourceType: "module", sourceFilename: file });
  const edits = new Map();
  const visited = new Set();

  function replace(node, text) {
    const template = node.type === "TemplateElement";
    if (text === undefined || text === (template ? node.value.cooked : node.value)) return;
    let value;
    if (template) {
      value = text.replace(/\\|`|\${/g, "\\$&");
    } else {
      value = JSON.stringify(text);
      if (source[node.start] === "'") value = "'" + value.slice(1, -1).replace(/\\"/g, '"').replace(/'/g, "\\'") + "'";
    }
    edits.set(node.start, { end: node.end, value });
  }

  function literal(node, text) {
    if (/\p{L}/u.test(text)) replace(node, message(text, node.loc.start.line));
  }

  // Keep expressions in the original scope. The HTML translator sees the
  // complete template, but may only change the text between expressions.
  function markup(node) {
    const parts = node.quasis;
    const tokens = parts.slice(1).map((part, i) => source.slice(parts[i].end, part.start));
    const original = parts.map((part, i) => part.value.cooked + (tokens[i] ?? "")).join("");
    let translated = html(original, node.loc.start.line);
    if (translated === original || translated === undefined) return;
    for (const [index, part] of parts.entries()) {
      const token = tokens[index] ?? "";
      const end = token ? translated.indexOf(token) : translated.length;
      if (end < 0) throw Error(`${file}:${part.loc.start.line} missing HTML interpolation ${token}`);
      replace(part, translated.slice(0, end));
      translated = translated.slice(end + token.length);
    }
  }

  // Follow values flowing into UI text, including local aliases, conditionals
  // and a list of labels joined for a menu. Conditions and lookup keys are data.
  function collect(path, asHTML = false) {
    if (!path?.node || visited.has(path.node)) return;
    const { node } = path;
    visited.add(node);
    if (path.isStringLiteral()) {
      if (asHTML) replace(node, html(node.value, node.loc.start.line));
      else literal(node, node.value);
    } else if (path.isTemplateLiteral()) {
      if (asHTML) markup(node);
      else for (const part of node.quasis) literal(part, part.value.cooked);
      let context = "";
      for (const [i, expression] of path.get("expressions").entries()) {
        context += node.quasis[i].value.cooked;
        // In a tag, expressions often choose a class, an ID or a URL.
        if (asHTML && context.lastIndexOf("<") > context.lastIndexOf(">")) {
          const attr = context.match(/([\w-]+)\s*=\s*(?:"[^"]*|'[^']*|[^\s"']*)$/)?.[1];
          if (!attributes.has(attr)) continue;
        }
        collect(expression);
      }
    } else if (path.isBinaryExpression({ operator: "+" }) || path.isLogicalExpression()) {
      if (node.operator !== "&&") collect(path.get("left"), asHTML);
      collect(path.get("right"), asHTML);
    } else if (path.isConditionalExpression()) {
      collect(path.get("consequent"), asHTML);
      collect(path.get("alternate"), asHTML);
    } else if (path.isIdentifier()) {
      const binding = path.scope.getBinding(node.name);
      if (binding?.kind === "param") {
        const fn = binding.path.getFunctionParent();
        const index = fn.node.params.indexOf(binding.identifier);
        const name = fn.node.id?.name ?? fn.parentPath.node.id?.name;
        if (index < 0 || !name) return;
        for (const usage of fn.scope.parent.getBinding(name)?.referencePaths ?? []) {
          if (usage.key === "callee") collect(usage.parentPath.get("arguments")[index], asHTML);
        }
        return;
      }
      if (!binding?.path.isVariableDeclarator()) return;
      collect(binding.path.get("init"), asHTML);
      for (const change of binding.constantViolations) {
        if (change.isAssignmentExpression()) collect(change.get("right"), asHTML);
      }
    } else if (path.isCallExpression() && property(node.callee) === "join") {
      collect(path.get("callee.object"));
    } else if (path.isArrayExpression()) {
      for (const item of path.get("elements")) collect(item);
    } else if (path.isMemberExpression() && node.computed && node.object.type === "Identifier") {
      const map = path.scope.getBinding(node.object.name)?.path;
      if (!map?.isVariableDeclarator() || !map.get("init").isObjectExpression()) return;
      for (const entry of map.get("init.properties")) if (entry.isObjectProperty()) collect(entry.get("value"));
    }
  }

  function call(path) {
    const { callee } = path.node;
    const name = callee.name ?? property(callee);
    const args = path.get("arguments");
    if (name === "setAttribute" && attributes.has(args[0]?.node.value)) collect(args[1]);
    if (name === "insertAdjacentHTML") collect(args[1], true);
    if (name === "insertAdjacentText") collect(args[1]);
    if (["append", "prepend", "replaceChildren"].includes(name)) {
      for (const arg of args) collect(arg);
    }
    if (["Option", "createTextNode", "alert", "confirm", "prompt"].includes(name)
      || ["button", "report", "clear"].includes(callee.name) || /Error$/.test(name)) collect(args[0]);
  }

  traverse(ast, {
    AssignmentExpression(path) {
      const { left } = path.node;
      const key = property(left);
      if (key === "innerHTML" || key === "outerHTML") collect(path.get("right"), true);
      else if (fields.has(key)) collect(path.get("right"));
      else if (key === "value") {
        // Input values are often state tokens such as "three" or "viridis".
        const target = left.object;
        if (outputs.has(target.name ?? target.arguments?.[0]?.value)) collect(path.get("right"));
      }
    },
    ObjectProperty(path) {
      const { key } = path.node;
      if (fields.has(key.name ?? key.value) || attributes.has(key.value)) collect(path.get("value"));
    },
    ReturnStatement(path) {
      if (path.getFunctionParent()?.node.id?.name === "measurement") collect(path.get("argument"));
    },
    ThrowStatement(path) { collect(path.get("argument")); },
    CallExpression: call,
    OptionalCallExpression: call,
    NewExpression: call
  });

  for (const [start, { end, value }] of [...edits].sort(([a], [b]) => b - a)) {
    source = source.slice(0, start) + value + source.slice(end);
  }
  return source;
}
