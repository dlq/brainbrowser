# SPDX-License-Identifier: AGPL-3.0-or-later
"""Print numerical references for exactly the two pinned demo files."""

import hashlib
import json
import re
from pathlib import Path

import nibabel as nib
import numpy as np

MODELS = Path(__file__).resolve().parents[2] / "examples" / "models"
PINS = {
    "structural": "0a097ff4f803d39084cdc657d6334be9956213c872a483022e6d14fa549e6c92",
    "functional": "e7a59c11d412818e41d380e474060064363c50714ba688627044bce35b46dd1c",
}


def reference(name, digest):
    path = MODELS / (name + ".nii")
    with path.open("rb") as stream:
        if hashlib.file_digest(stream, "sha256").hexdigest() != digest:
            raise ValueError(f"Unexpected {name} image. Check the original file.")

    image = nib.load(path, mmap="r")
    spatial, temporal = image.header.get_xyzt_units()
    if spatial != "mm" or temporal != "sec":
        raise ValueError("Expected millimetres and seconds")
    sform, scode = image.get_sform(coded=True)
    qform, qcode = image.get_qform(coded=True)
    if not scode or not qcode or not np.array_equal(image.affine, sform):
        raise ValueError("Expected two coded forms and NiBabel sform selection")

    shape = image.shape[:3]
    # NiBabel's inverse orientation affine maps canonical indices to native.
    orientation = nib.orientations.io_orientation(image.affine)
    ras = np.linalg.inv(nib.orientations.inv_ornt_aff(orientation, shape))
    count = image.shape[3] if image.ndim == 4 else 1
    timing = None
    if image.ndim == 4:
        timing = {
            "stepSeconds": float(image.header.get_zooms()[3]),
            "offsetSeconds": float(image.header["toffset"]),
        }
    frames = [0, 1, count // 2, count - 2, count - 1] if count > 1 else [0]
    corners = [(0, 0, 0), tuple(n - 1 for n in shape), (shape[0] - 1, 0, shape[2] - 1)]
    interior = [(50, 50, 50), (32, 45, 62), (62, 33, 48), (57, 52, 51), (40, 63, 38)]
    points = corners + [tuple(n * p // 100 for n, p in zip(shape, percent)) for percent in interior]
    landmarks = []
    for ijk in points:
        samples = [float(image.dataobj[ijk + (t,)]) for t in frames] if count > 1 else [float(image.dataobj[ijk])]
        landmarks.append({
            "stored": ijk,
            "ras": nib.affines.apply_affine(ras, ijk).astype(int).tolist(),
            "sformMM": nib.affines.apply_affine(sform, ijk).round(10).tolist(),
            "qformMM": nib.affines.apply_affine(qform, ijk).round(10).tolist(),
            "values": samples,
        })

    # Deliberately exclude free text, path, timestamps, extensions and image data.
    return {
        "sha256": digest, "dimensions": shape, "frames": count,
        "datatype": int(image.header["datatype"]), "units": [spatial, temporal],
        "timing": timing,
        "sform": {"code": int(scode), "matrix": sform.round(10).tolist()},
        "qform": {"code": int(qcode), "matrix": qform.round(10).tolist()},
        "sampleFrames": frames, "landmarks": landmarks,
    }


references = {name: reference(name, digest) for name, digest in PINS.items()}
text = json.dumps(references, indent=2, allow_nan=False)
print(re.sub(r"\[[-.0-9,e\s]+\]", lambda match: json.dumps(json.loads(match[0])), text))
