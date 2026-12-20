# SPDX-License-Identifier: AGPL-3.0-or-later
"""Extract the two CC0 MRI examples from verified local inputs."""

import argparse
import gzip
import hashlib
from pathlib import Path

import nibabel as nib
import numpy as np


def load(path, expected):
    with path.open("rb") as source:
        if hashlib.file_digest(source, "sha256").hexdigest() != expected:
            raise ValueError(f"Unexpected input for {path.name}")
    return nib.load(path)


def save(path, data, affine, space):
    # Build a fresh header without copying extensions, free text or acquisition records.
    image = nib.Nifti1Image(data, affine)
    image.set_qform(affine, code=space)
    image.set_sform(affine, code=space)
    image.header.set_xyzt_units("mm", "sec")
    if data.ndim == 4:
        image.header.set_zooms((*image.header.get_zooms()[:3], 2))
    payload = gzip.compress(image.to_bytes(), compresslevel=9, mtime=0)
    path.write_bytes(payload)
    print(hashlib.sha256(payload).hexdigest(), path.name)


def prepare(args):
    brain = load(args.brain, "f5bbb31c2665103f0c1d5b3d5d263a16c05d824409fd11105d94765329c18ca9")
    bold = load(args.bold, "0e7bb156dffb4b4849095cab7f2b615111c957e1607f53651bfd1698f899f95f")
    mask = load(args.mask, "e7c81c4037f927d68b596118e8ef7fb7b4a61f4a555067bacd5fe515247569a0")

    # Axis permutations and flips retain samples. NiBabel shifts the origin with the crop.
    ras = nib.as_closest_canonical(brain)
    crop = ras.slicer[40:216, 8:200, 79:255]
    anatomy = np.asarray(crop.dataobj)
    if np.count_nonzero(anatomy) != np.count_nonzero(ras.dataobj):
        raise ValueError("The T1 crop would discard nonzero voxels")

    if mask.shape != bold.shape[:3] or not np.array_equal(mask.affine, bold.affine):
        raise ValueError("The BOLD mask does not match the image grid")
    if bold.header.get_xyzt_units() != ("mm", "sec") or bold.header.get_zooms()[3] != 2:
        raise ValueError("Unexpected BOLD units or repetition time")
    frames = np.where(np.asarray(mask.dataobj)[..., None], bold.dataobj[..., :8], 0)

    args.output.mkdir(parents=True, exist_ok=True)
    save(args.output / "t1.nii.gz", anatomy, crop.affine, "scanner")
    save(args.output / "bold.nii.gz", frames, bold.affine, "mni")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("brain", type=Path)
    parser.add_argument("bold", type=Path)
    parser.add_argument("mask", type=Path)
    parser.add_argument("output", type=Path)
    prepare(parser.parse_args())
