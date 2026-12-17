// SPDX-License-Identifier: AGPL-3.0-or-later
import { copyFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// Compile the pinned local directory and inheritance path with the UI.
export const metadataModules = [
  "core/inheritance", "core/logicalLayout", "core/metadata", "core/metadataInventory",
  "sources/localDirectory", "sources/logicalInheritance", "sources/sourceRevisions",
  "sources/textSnapshotReader", "sources/fileRevision"
];

export function installMetadata(extension) {
  copyFileSync(new URL("metadata.cjs", import.meta.url), join(extension, "metadata.cjs"));
  // The original text reader eagerly imports the archive router. Only
  // ordinary files participate in this trial. Never open an archive.
  writeFileSync(join(extension, "host/sources/archiveMember.js"),
    'exports.streamArchiveMember = () => { throw Error("Archive outside local metadata trial"); };\n');
}
