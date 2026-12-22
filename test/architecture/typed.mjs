// SPDX-License-Identifier: AGPL-3.0-or-later
import { posix } from "node:path";
import { parse } from "@babel/parser";
import babel from "@babel/traverse";
import policy from "../../module-boundaries.json" with { type: "json" };
import geometry from "../../src/geometry/package.json" with { type: "json" };

const publicGeometry = new Set(Object.values(geometry.exports).map(path => path.slice("./dist/".length)));
const { packages, privateGeometry, lazyVolume, hostGlobals } = policy;

// Source uses the emitted .mjs names. Require a direct, relative path, including
// for re-exports and type queries, so a host alias cannot hide behind a barrel.
function allowed(file, target, kind) {
  const [from, source] = file.split("/");
  const [to, name] = target.split("/");
  // The isolated validator is a leaf used only by the surface adapter.
  // No dependency on the slice viewer, geometry, rendering or host code.
  if (file === "viewer/surface-input.mjs") return false;
  if (target === "viewer/surface-input.mjs") return file === "viewer/surface.mjs" && kind !== "dynamic";
  if (from !== to) {
    if (!packages[from].includes(to)) return false;
    if (publicGeometry.has(name)) return name !== "index.mjs" || kind === "type";
    const callers = privateGeometry[name] ?? [];
    return callers.includes("*") || callers.includes(source);
  }
  if (name === "index.mjs") return false;
  if (from === "geometry") return name !== "viewer.mjs";
  if (source === "surface.mjs") return false;
  if (kind === "type" || !lazyVolume.modules.includes(name) || lazyVolume.modules.includes(source)) return true;
  return kind === "dynamic" && source === lazyVolume.from && name === lazyVolume.entry;
}

function imports(file, code, files) {
  const ast = parse(code, {
    sourceType: "module", sourceFilename: file, plugins: ["typescript"], createImportExpressions: true
  });
  const targets = new Set();
  function reject(node, reason) {
    throw Error(file + ":" + node.loc.start.line + " cannot depend on " + reason);
  }
  function edge(node, specifier, kind) {
    if (specifier.type !== "StringLiteral") reject(node, "a computed import");
    const path = specifier.value;
    const dir = posix.dirname(file);
    const target = posix.join(dir, path);
    if (!/^\.\.?\//.test(path) || !files.has(target) || !allowed(file, target, kind)) reject(node, path);
    targets.add(target);
  }
  babel.default(ast, {
    "ImportDeclaration|ExportNamedDeclaration|ExportAllDeclaration"({ node }) {
      if (node.source) edge(node, node.source, node.importKind ?? node.exportKind);
    },
    TSImportType({ node }) { edge(node, node.argument, "type"); },
    ImportExpression({ node }) { edge(node, node.source, "dynamic"); },
    TSImportEqualsDeclaration({ node }) { reject(node, "import ="); },
    ReferencedIdentifier({ node, parent, scope }) {
      if (scope.hasBinding(node.name, { noGlobals: true })) return;
      if (node.name === "require" || hostGlobals.includes(node.name)) reject(node, node.name);
      if (["window", "globalThis", "self"].includes(node.name) && parent.object === node) {
        const key = parent.computed ? parent.property.value : parent.property.name;
        if (hostGlobals.includes(key)) reject(node, node.name + "." + key);
      }
    }
  });
  return targets;
}

// Include type-only edges. A cycle through a declaration can still pull
// browser types into a headless consumer even when the JS has no cycle.
export function checkModules(files) {
  const graph = new Map();
  for (const [file, code] of files) graph.set(file, imports(file, code, files));
  const done = new Set();
  const stack = [];
  function visit(file) {
    if (done.has(file)) return;
    const start = stack.indexOf(file);
    if (start >= 0) throw Error("Circular import: " + [...stack.slice(start), file].join(" -> "));
    stack.push(file);
    for (const target of graph.get(file)) visit(target);
    stack.pop();
    done.add(file);
  }
  for (const file of graph.keys()) visit(file);
  return graph;
}
