// SPDX-License-Identifier: AGPL-3.0-or-later
import { parse } from "@babel/parser";
import babel from "@babel/traverse";

// The shared scripts run before either viewer. A worker gets its own global
// scope, and the optional DICOM plugin is loaded separately by its host.
const core = ["version", "CANVAS_ENABLED", "WEB_WORKERS_ENABLED", "WEBGL_ENABLED",
  "WEBGL_UINT_INDEX_ENABLED", "events", "utils", "config", "loader", "createColorMap", "createTreeStore"];
const web = ["atob", "Blob", "clearTimeout", "console", "DecompressionStream", "ReadableStream",
  "setTimeout", "TextDecoder", "URL"];
const browser = ["AbortController", "AbortSignal", "cancelAnimationFrame", "CustomEvent", "document",
  "FileList", "FileReader", "HTMLCanvasElement", "HTMLImageElement", "Image", "ImageData", "pageXOffset",
  "pageYOffset", "performance", "requestAnimationFrame", "WebGLRenderingContext", "Worker", "XMLHttpRequest",
  ...["moz", "ms", "o", "webkit"].map(prefix => prefix + "RequestAnimationFrame")];

// A GIFTI worker can be launched from a blob. Only its private XML parser
// needs a script URL relative to the worker directory supplied by the host.
function importsReader(node, parent) {
  if (parent.type !== "CallExpression" || parent.callee !== node || parent.arguments.length !== 1) return false;
  const [url] = parent.arguments;
  return url.operator === "+" && url.left.object?.name === "input" && url.left.property?.name === "url" &&
    !url.left.computed && url.right.value === "gifti-reader.js";
}

export function checkClassic(file, code, policy) {
  const folder = file.replace(/^src\/brainbrowser\//, "").split("/")[0].replace(/\.js$/, "");
  const group = file.startsWith("src/plugins/") ? file.slice(4) :
    ["brainbrowser", "core", "lib"].includes(folder) ? "core" : folder;
  const allowed = policy[group];
  if (!Array.isArray(allowed)) throw Error(file + " has no classic dependency policy");
  const bootstrap = file === "src/brainbrowser/brainbrowser.js";
  const gifti = file === "src/brainbrowser/workers/gifti.worker.js";
  const environment = group === "workers" ? ["self"] : [...browser, "window", "BrainBrowser", "pako"];
  const globals = new Set([...web, ...environment]);
  if (gifti) globals.add("importScripts");
  const members = new Map([
    ["BrainBrowser", [...core, ...allowed]],
    ["window", [...web, ...browser, "WeakSet", ...allowed]],
    ["self", ["addEventListener", "postMessage"]]
  ]);
  if (bootstrap) members.get("window").push("BrainBrowser");
  if (gifti) members.get("self").push("sax");

  function reject(node, name) {
    throw Error(`${file}:${node.loc.start.line} cannot depend on ${name} in ${group}`);
  }
  const ast = parse(code, { sourceType: "script", sourceFilename: file, createImportExpressions: true });
  babel.default(ast, {
    Program({ scope }) {
      // Babel distinguishes free names from local declarations and ECMAScript builtins.
      for (const [name, node] of Object.entries(scope.globals)) {
        if (name === "globalThis" || (!scope.hasBinding(name) && !globals.has(name))) reject(node, name);
      }
    },
    ImportExpression({ node }) { reject(node, "import()"); },
    ReferencedIdentifier({ node, parent, scope }) {
      const name = node.name;
      if (name !== "importScripts" && !members.has(name)) return;
      if (!bootstrap && scope.hasBinding(name, { noGlobals: true })) return;
      if (name === "importScripts") {
        if (!importsReader(node, parent)) reject(node, name);
        return;
      }
      // Event helpers take window as a target. The bootstrap passes the new namespace to checkBrowser.
      if (parent.type === "CallExpression" && (name === "window" || bootstrap)) return;
      const key = parent.computed ? parent.property?.value : parent.property?.name;
      if (parent.object !== node || !members.get(name).includes(key)) reject(node, name + "." + (key ?? "?"));
    }
  });
}
