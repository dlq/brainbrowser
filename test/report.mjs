// SPDX-License-Identifier: AGPL-3.0-or-later
import niftiFixture from "./nifti1-fixture.js";
import { loadProgressiveNifti, measureVoxel } from "../build/geometry/index.mjs";

export function reportFixture() {
  return new Uint8Array(niftiFixture([5, 7, 4], [2, 3, 4], 4,
    [[2, 0, 0, 10], [0, 3, 0, 20], [0, 0, 4, 30]],
    (i, j, k, t) => 1000 * t + 100 * k + 10 * j + i));
}

export async function headlessReport() {
  const bytes = reportFixture();
  const image = await loadProgressiveNifti({
    size: bytes.length,
    async read(offset, length) { return bytes.slice(offset, offset + length); }
  }, {
    signal: new AbortController().signal, maxBytes: 4096, maxPreviewBytes: 0, chunkBytes: 352
  });
  return measureVoxel(image, { space: "storedVoxel", xyz: [1, 2, 3] }, [0, 3]);
}

if (import.meta.main) console.log(JSON.stringify(await headlessReport(), null, 2));
