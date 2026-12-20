# SPDX-License-Identifier: AGPL-3.0-or-later
"""Extract a registered anatomical reference for the public BOLD demo."""
import sys
from pathlib import Path

import nibabel as nib
import numpy as np

from prepare import load, save

# Both fMRIPrep outputs use the participant's MNI152NLin2009cAsym space.
root = Path(sys.argv[1])
t1 = load(root / "mni-preproc_T1w.nii.gz", "eae8f2d7e028edf2039635236211d92514996e3d826a76bb5da38a55bcca3b9e")
mask = load(root / "mni-brain_mask.nii.gz", "ad4af2cb24b197a6b6021391a2f1e76b8c336aa75214ac905c36d56964690272")
bold = nib.load(Path(__file__).with_name("bold.nii.gz"))
np.testing.assert_array_equal(t1.affine, mask.affine)
np.testing.assert_array_equal(t1.affine[:3, :3], np.eye(3))
np.testing.assert_array_equal(bold.affine[:3, :3], 3 * np.eye(3))

# Three T1 samples per axis cover each BOLD voxel. Match both outer faces
# exactly, zero padding the missing inferior millimetre. No interpolation.
start = bold.affine[:3, 3] - t1.affine[:3, 3] - 1
np.testing.assert_array_equal(start, [17, 17, -1])
values = np.where(np.asarray(mask.dataobj) > 0, np.asarray(t1.dataobj), 0)
data = np.zeros(tuple(3 * n for n in bold.shape[:3]), dtype="u1")
data[:, :, 1:] = np.rint(np.clip(values[17:176, 17:212, :167] / 2, 0, 255))
affine = t1.affine.copy()
affine[:3, 3] += start
save(Path(sys.argv[2]), data, affine, int(bold.header["sform_code"]))
