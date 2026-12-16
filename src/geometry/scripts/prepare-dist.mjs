// SPDX-License-Identifier: AGPL-3.0-or-later
import { copyFileSync, mkdirSync, rmSync } from "node:fs";

// Keep stale modules out of the tarball. Resolve paths relative to this script.
rmSync(new URL("../dist/", import.meta.url), { recursive: true, force: true });
copyFileSync(new URL("../../../LICENSE", import.meta.url), new URL("../LICENSE", import.meta.url));
mkdirSync(new URL("../../../build/geometry/", import.meta.url), { recursive: true });
