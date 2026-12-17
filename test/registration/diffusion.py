# SPDX-License-Identifier: AGPL-3.0-or-later
"""Extract a CC0 diffusion reference from tables and bounded header ranges."""

import argparse
import csv
from hashlib import sha256
from itertools import combinations
import json
from pathlib import Path
from urllib.request import Request, urlopen
import zlib

from nibabel import Nifti1Header
from nibabel.nicom import csareader
import numpy as np
from scipy.spatial.transform import Rotation

RAW = ("https://raw.githubusercontent.com/dfsp-spirit/sub-01/"
       "165428dea0eae88536063894af68686bea686c1c/")
BIDS = RAW + "bids/sub-01/dwi/sub-01_dwi."
SCANNER = {
    1: "89baf0be1ef1bf90c443278785f33e485f3b8b1d12430fea1710c2f0cff37a8a",
    2: "60e8abfdad32f5431430e1782ba5ea78e5a729ec756aed7b0b10fde88415f4f0",
    3: "fdb8116b8d37a075059f064edb421763767dada90116e509d933acc6291e6e2b",
}
ROOT = ("https://raw.githubusercontent.com/dfsp-spirit/sub-01-derived/"
        "2c40f9587990324ca13cc750854df89b275d0768/"
        "bids/derivatives/qsiprep/sub-01/dwi/sub-01_")
FILES = {
    "desc-confounds_timeseries.tsv": "818a6ccb4791c1d5702c03d52a06b9125a83deedbbf647f2fe9fbe0f733a2c2f",
    "space-ACPC_desc-preproc_dwi.bvec": "feaee2679cfcc5da6a12d9ddf45a1bd8c0af917a24b4dc37874f5a7996d9750a",
    "space-ACPC_desc-preproc_dwi.bval": "0bb69f91f5c7bc20d01431d744793f25d7be398e91494ca838e39723fb5749bd",
}


def verified(path, url, digest, download, span=None):
    if download and not path.exists():
        request = Request(url)
        if span:
            request.add_header("Range", f"bytes={span}")
        with urlopen(request, timeout=60) as response:
            if span and response.status != 206:
                raise ValueError(f"Expected a header range for {path.name}")
            data = response.read(32768)
        if sha256(data).hexdigest() != digest:
            raise ValueError(f"Unexpected download for {path.name}")
        with path.open("xb") as out:
            out.write(data)
    if sha256(path.read_bytes()).hexdigest() != digest:
        raise ValueError(f"Changed input for {path.name}")
    return path


def scanner_directions(folder, download, source, weights):
    original = verified(folder / "original.bvec", BIDS + "bvec",
                        "74ae3a7b119332104f460cae1b962a343b7083aa6854f16504857bb8320f1504",
                        download)
    np.testing.assert_array_equal(source, np.loadtxt(original).T)
    prefix = verified(folder / "nifti.prefix", BIDS + "nii.gz",
                      "783cf81ba426a2c43fee16e017d4145b32c7cf5990d4c6a3652a1d12dce614bb",
                      download, "0-511")
    header = Nifti1Header(zlib.decompressobj(wbits=31).decompress(prefix.read_bytes(), 348))
    np.testing.assert_array_equal(header.get_best_affine()[:3, :3], np.diag([-2, 2, 2]))
    np.testing.assert_equal(header.get_data_shape()[3], len(weights))

    directions = []
    for frame, digest in SCANNER.items():
        url = RAW + f"raw/sub-01/0006_MR{820 + frame:06d}.dcm"
        data = verified(folder / f"frame-{frame}.header", url, digest, download,
                        "3104-18533").read_bytes()
        # Fixed offsets in just these three digest-pinned header ranges.
        # Patient position, one-based instance number and image orientation.
        if (data[8:12] != b"HFS " or int(data[152:154]) != frame + 1 or
                data[220:232] != b"1\\0\\0\\0\\1\\0 "):
            raise ValueError("Expected the head-first supine axial acquisition")
        csa = csareader.read(data[data.index(b"SV10"):])
        np.testing.assert_array_equal(csareader.get_slice_normal(csa), [0, 0, 1])
        np.testing.assert_equal(csareader.get_b_value(csa), weights[frame])
        directions.append({"frame": frame, "gradient": csareader.get_g_vector(csa)})
    if abs(np.linalg.det([d["gradient"] for d in directions])) < 0.5:
        raise ValueError("Scanner controls must span all three axes")
    return directions


def reference(folder, download):
    confounds, bvec, bval = (verified(folder / name, ROOT + name, digest, download)
                             for name, digest in FILES.items())
    with confounds.open() as stream:
        rows = list(csv.DictReader(stream, delimiter="\t"))

    def vectors(prefix):
        return np.array([[float(row[prefix + axis]) for axis in "xyz"] for row in rows])

    weights = np.loadtxt(bval)
    np.testing.assert_array_equal(weights, [float(row["bval"]) for row in rows])
    source = vectors("grad_")
    scanner = scanner_directions(folder, download, source, weights)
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
    triples = np.array(list(combinations(np.flatnonzero(active), 3)))
    return {"weights": weights, "source": source, "rotations": motion.as_matrix(),
            "expected": motion.apply(source), "products": target @ target.T,
            "scanner": scanner, "volumes": np.linalg.det(target[triples])}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    parser.add_argument("--download", action="store_true")
    args = parser.parse_args()
    if args.directory.resolve().is_relative_to(Path(__file__).resolve().parents[2]):
        parser.error("Keep the controls outside the repository")
    args.directory.mkdir(parents=True, exist_ok=True)
    result = reference(args.directory, args.download)
    (args.directory / "diffusion.json").write_text(
        json.dumps(result, default=lambda x: x.tolist(), allow_nan=False))
