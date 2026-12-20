// SPDX-License-Identifier: AGPL-3.0-or-later
import { createNiftiGeometry } from "./geometry/index.mjs";
export const niftiFixture = window.niftiFixture;
export async function load(bytes, id) {
  const volume = await new Promise(resolve =>
    BrainBrowser.VolumeViewer.volume_loaders.nifti1({ nii_source: bytes }, resolve));
  return { image: createNiftiGeometry(volume), source: { id, revision: "1" } };
}
