# SPDX-License-Identifier: AGPL-3.0-or-later
"""Generate offline whole-image sample digests for the eight pinned volumes."""

import argparse
import hashlib
import json
import platform
from pathlib import Path
from runpy import run_path

import nibabel as nib
import numpy as np

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]


def inputs(scratch):
    demos = json.loads((HERE.parent / "nifti-reference/nibabel.json").read_text())
    for name in ("structural", "functional"):
        yield ROOT / "examples/models" / (name + ".nii"), demos[name]["sha256"]
    # Reuse source pins without running the generators' command-line entry points.
    atlas = run_path(str(HERE / "atlas.py"))["SOURCES"]
    for name in ("res-01_T1w", "sym", "res-02_T2w", "res-01_label-WM_probseg"):
        yield scratch / "atlas" / (name + ".nii.gz"), atlas[name][-1]
    cortex = run_path(str(HERE / "cortex.py"))["FILES"]
    for name in ("brain.mgz", "ribbon.mgz"):
        yield scratch / "cortex" / name, cortex["mri/" + name]


def samples(image):
    # Fortran order visits x first, then y, z and time. Canonicalize signed zero.
    values = np.asarray(image.dataobj, dtype="<f8", order="F")
    if not np.isfinite(values).all():
        raise ValueError("Nonfinite reference sample")
    values[values == 0] = 0
    shape = values.shape if values.ndim == 4 else (*values.shape, 1)
    return dict(shape=shape, sha256=hashlib.sha256(values.ravel(order="F")).hexdigest())


def generate(scratch):
    result = {}
    for path, expected in inputs(scratch):
        with path.open("rb") as source:
            if hashlib.file_digest(source, "sha256").hexdigest() != expected:
                raise ValueError(f"Unexpected input for {path.name}")
        image = nib.load(path)
        result[path.name] = dict(source=expected, storedVoxel=samples(image),
                                 rasVoxel=samples(nib.as_closest_canonical(image)))
    return dict(tools=dict(python=platform.python_version(), nibabel=nib.__version__, numpy=np.__version__),
                images=result)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path, help="Scratch directory containing atlas/ and cortex/")
    folder = parser.parse_args().directory.resolve()
    if folder.is_relative_to(ROOT):
        parser.error("Use a scratch directory outside the checkout")
    (folder / "samples.json").write_text(json.dumps(generate(folder), indent=2) + "\n")
