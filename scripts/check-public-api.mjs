// SPDX-License-Identifier: AGPL-3.0-or-later
// Inspect the ordinary test compilation. No package build or generated docs needed.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, posix } from "node:path";
import { pathToFileURL } from "node:url";

const root = dirname(import.meta.dirname);
const require = createRequire(join(root, "test/package.json"));
const { parse } = require("@babel/parser");
const { default: traverse } = require("@babel/traverse");
const read = file => readFileSync(file, "utf8").replaceAll("\r\n", "\n");
const digest = text => createHash("sha256").update(text).digest("hex").slice(0, 16);

// Follow named imports and re-exports to the original declaration. Preserve
// overload order, but ignore comments, indentation and unrelated file contents.
function declarations(build) {
  const modules = new Map();
  function load(file) {
    if (modules.has(file)) return modules.get(file);
    const code = read(join(build, file.replace(/\.mjs$/, ".d.mts")));
    const { program, tokens } = parse(code, {
      sourceType: "module", tokens: true, plugins: [["typescript", { dts: true }]]
    });
    const signature = node => tokens.filter(t => t.start >= node.start && t.start < node.end && t.type.label)
      .map(t => code.slice(t.start, t.end)).join(" ");
    const local = new Map();
    const exposed = new Map();
    modules.set(file, exposed);
    const resolve = (source, name) => {
      const table = source ? load(posix.join(posix.dirname(file), source.value)) : local;
      if (!table.has(name)) throw Error(`Unresolved ${name} in ${file}`);
      return table.get(name);
    };
    for (const statement of program.body) {
      if (statement.type === "ImportDeclaration") {
        for (const spec of statement.specifiers) local.set(spec.local.name, resolve(statement.source, spec.imported.name));
        continue;
      }
      if (statement.type === "ExportNamedDeclaration" && !statement.declaration) {
        for (const spec of statement.specifiers) exposed.set(spec.exported.name, resolve(statement.source, spec.local.name));
        continue;
      }
      const node = statement.declaration ?? statement;
      const name = node.id?.name ?? node.declarations?.[0].id.name;
      if (!name || node.declarations?.length > 1) throw Error(`Unsupported declaration in ${file} at line ${node.loc.start.line}`);
      const item = local.get(name) ?? {
        name, file, local, resolve, nodes: [], signatures: [], paths: [],
        type: ["TSTypeAliasDeclaration", "TSInterfaceDeclaration"].includes(node.type)
      };
      item.internal ||= statement.leadingComments?.some(comment => /@internal\b/.test(comment.value));
      item.nodes.push(node);
      item.signatures.push(signature(node));
      // Keep individual diagnostics for the large inferred viewer result.
      if (name === "createViewer") item.members = node.returnType?.typeAnnotation.members?.map(member =>
        `viewer.${member.key.name} ${digest(signature(member))}`);
      local.set(name, item);
      if (statement.declaration) exposed.set(name, item);
    }
    return exposed;
  }
  return load;
}

// A public result can depend on a non-exported type, including import("...").T.
// Visit just those supporting declarations, once even for recursive types.
function collect(item, seen) {
  if (!item || seen.has(item)) return;
  seen.add(item);
  for (const node of item.nodes) traverse.cheap(node, child => {
    if (child.type === "TSImportType") collect(item.resolve(child.argument, child.qualifier.name), seen);
    if (child.type === "TSTypeReference") collect(item.local.get(child.typeName.name), seen);
    if (child.type === "TSExpressionWithTypeArguments") collect(item.local.get(child.expression.name), seen);
    if (child.type === "TSTypeQuery") collect(item.local.get(child.exprName.name), seen);
    if (child.computed) collect(item.local.get(child.key?.name), seen);
  });
}

export async function publicAPI(checkout = root) {
  const build = join(checkout, "build");
  const load = declarations(build);
  const seen = new Set();
  const lines = [];
  for (const id of ["geometry", "viewer"]) {
    const pkg = JSON.parse(read(join(checkout, "src", id, "package.json")));
    if (pkg.type !== "module" || pkg.types !== pkg.exports["."]?.replace(/\.mjs$/, ".d.mts")) {
      throw Error(`Invalid ESM or root types for ${pkg.name}`);
    }
    for (const path of Object.keys(pkg.exports).sort()) {
      const target = pkg.exports[path];
      const specifier = pkg.name + path.slice(1);
      if (!/^\.\/dist\/(?:[\w-]+\/)*[\w-]+\.mjs$/.test(target)) throw Error(`Unsupported target for ${specifier}`);
      const file = (id === "geometry" ? "geometry/" : "") + target.slice("./dist/".length);
      const names = load(file);
      const runtime = await import(pathToFileURL(join(build, file)));
      lines.push(`${specifier} -> ${target}`);
      for (const name of Object.keys(runtime)) {
        if (!names.has(name) || names.get(name).type) throw Error(`Undeclared runtime export ${specifier} ${name}`);
      }
      for (const [name, item] of names) {
        if (!item.type && !Object.hasOwn(runtime, name)) throw Error(`Missing runtime export ${specifier} ${name}`);
        const kind = (item.internal ? "@internal " : "") + (item.type ? "type" : typeof runtime[name]);
        if (item.kind && item.kind !== kind) throw Error(`Inconsistent runtime re-export ${specifier} ${name}`);
        item.kind = kind;
        item.paths.push(id + path.slice(1) + (item.name === name ? "" : ":" + name));
        collect(item, seen);
      }
    }
  }
  const signatures = [];
  for (const item of seen) {
    signatures.push([item.file.slice(0, -4), item.name, digest(item.signatures.join("\n")),
      item.kind ?? "support", ...item.paths].join(" "));
    if (item.members) signatures.push(...item.members);
  }
  return [...lines, "", ...signatures.sort(), ""].join("\n");
}

export function checkAPI(actual, expected = read(join(root, "test/public-api.txt"))) {
  if (actual === expected) return;
  function diff(a, b, prefix) {
    const other = new Set(b.split("\n"));
    return a.split("\n").filter(line => !other.has(line)).map(line => prefix + line);
  }
  throw Error(["Public API changed. Review docs/design/public-api.md before updating the baseline.",
    ...diff(expected, actual, "- "), ...diff(actual, expected, "+ ")].join("\n"));
}

if (import.meta.main) {
  const actual = await publicAPI();
  if (process.argv[2] === "--print") process.stdout.write(actual);
  else {
    checkAPI(actual);
    console.log("Public API matches test/public-api.txt");
  }
}
