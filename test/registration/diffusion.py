# SPDX-License-Identifier: AGPL-3.0-or-later
"""Extract a small CC0 diffusion reference without downloading any scan."""

import argparse
import csv
from hashlib import sha256
import json
from pathlib import Path
from urllib.request import urlopen

import numpy as np
from scipy.spatial.transform import Rotation

ROOT = ("https://raw.githubusercontent.com/dfsp-spirit/sub-01-derived/"
        "2c40f9587990324ca13cc750854df89b275d0768/"
        "bids/derivatives/qsiprep/sub-01/dwi/sub-01_")
FILES = {
    "desc-confounds_timeseries.tsv": "818a6ccb4791c1d5702c03d52a06b9125a83deedbbf647f2fe9fbe0f733a2c2f",
    "space-ACPC_desc-preproc_dwi.bvec": "feaee2679cfcc5da6a12d9ddf45a1bd8c0af917a24b4dc37874f5a7996d9750a",
    "space-ACPC_desc-preproc_dwi.bval": "0bb69f91f5c7bc20d01431d744793f25d7be398e91494ca838e39723fb5749bd",
}


def inputs(folder, download):
    for name, digest in FILES.items():
        path = folder / name
        if download and not path.exists():
            with urlopen(ROOT + name, timeout=60) as response:
                data = response.read(32768)
            if sha256(data).hexdigest() != digest:
                raise ValueError(f"Unexpected download for {name}")
            with path.open("xb") as out:
                out.write(data)
        if sha256(path.read_bytes()).hexdigest() != digest:
            raise ValueError(f"Changed input for {name}")
        yield path


def reference(confounds, bvec, bval):
    with confounds.open() as stream:
        rows = list(csv.DictReader(stream, delimiter="\t"))

    def vectors(prefix):
        return np.array([[float(row[prefix + axis]) for axis in "xyz"] for row in rows])

    weights = np.loadtxt(bval)
    np.testing.assert_array_equal(weights, [float(row["bval"]) for row in rows])
    source = vectors("grad_")
    target = np.loadtxt(bvec).T
    active = weights > 0
    for gradients in (source, target):
        np.testing.assert_array_equal(gradients.shape, [72, 3])
        norms = np.linalg.norm(gradients, axis=1)
        np.testing.assert_allclose(norms, active.astype(float), atol=1e-5)
        gradients[active] /= norms[active, None]

    # This convention was selected for this acquisition. A shared final
    # reorientation into ACPC cancels in the pairwise dot products.
    motion = Rotation.from_euler("xyz", vectors("rot_"))
    return {"weights": weights, "source": source, "rotations": motion.as_matrix(),
            "expected": motion.apply(source), "products": target @ target.T}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    parser.add_argument("--download", action="store_true")
    args = parser.parse_args()
    if args.directory.resolve().is_relative_to(Path(__file__).resolve().parents[2]):
        parser.error("Keep the controls outside the repository")
    args.directory.mkdir(parents=True, exist_ok=True)
    result = reference(*inputs(args.directory, args.download))
    (args.directory / "diffusion.json").write_text(
        json.dumps(result, default=lambda x: x.tolist(), allow_nan=False))
