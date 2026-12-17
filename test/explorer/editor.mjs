// SPDX-License-Identifier: AGPL-3.0-or-later
// Build a disposable extension. Only read the pinned blobs, without running
// the host build, installing its dependencies or opening it as a workspace.
import { execFileSync } from "node:child_process";
import { copyFileSync, cpSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { compile, pinnedSource } from "./compile.mjs";
import { installMetadata, metadataModules } from "./metadata-build.mjs";
import { viewerCSS } from "./sidebar.mjs";

export function installExplorer(checkout, temp, extension, dist) {
  const { read } = pinnedSource(checkout);
  const put = (file, content) => {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, content);
  };
  const browser = join(extension, "out/browser");
  const add = (path, content) => put(join(browser, path), content);
  compile(temp, dist, read, (path, content) => {
    if ((path.startsWith("src/webview/") && !path.includes("/nifti")) ||
        ["prototype/web/adapter.mjs", "prototype/web/native.mjs"].includes(path)) add(path, content);
  });
  cpSync(dist, join(browser, "vendor"), { recursive: true });
  add("webview/niftiClient.js", 'import "../prototype/web/native.mjs";');
  add("webview/imageViewClient.js", 'import "../src/webview/imageViewClient.js";');
  for (const path of ["media/imageView.css", "media/icons/imaging-light.svg", "media/icons/imaging-dark.svg"]) {
    put(join(extension, path), read(path));
  }
  put(join(extension, "media/nifti.css"), read("media/nifti.css") + "\n" + viewerCSS);

  const root = join(temp, "host-source");
  const files = [
    ...metadataModules,
    "ui/imageView", "ui/niftiPreview", "ui/previewPanelManager", "test/viewerFixture",
    "core/directory", "core/entities", "core/archive", "core/archiveUri", "core/treeDescriptions", "core/yieldTask"
  ].map(path => path + ".ts");
  for (const path of files) put(join(root, path), read("src/" + path));
  execFileSync(process.execPath, [join(import.meta.dirname, "../node_modules/typescript/bin/tsc"),
    "--module", "commonjs", "--target", "ES2022", "--noCheck", "--noResolve",
    "--outDir", join(extension, "host"), ...files], { cwd: root, stdio: "inherit" });
  installMetadata(extension);
  copyFileSync(join(import.meta.dirname, "editor.cjs"), join(extension, "explorer.cjs"));
  return { views: { explorer: [{ type: "webview", id: "bidsExplorer.imageControls", name: "Imaging" }] } };
}
