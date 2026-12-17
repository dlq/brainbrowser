# SPDX-License-Identifier: AGPL-3.0-or-later
"""Reproduce three synthetic GIFTI files with NiBabel's default XML writer."""
import argparse
from pathlib import Path

import numpy as np
from nibabel.gifti import GiftiDataArray, GiftiImage, GiftiLabel, GiftiLabelTable


def fixtures():
    points = np.array([[-2.5, -1, 0.25], [4, -1, 0.25],
                       [4, 3, 1.25], [-2.5, 3, 1.25]], dtype=np.float32)
    faces = np.array([[2, 0, 1], [2, 3, 0]], dtype=np.int32)
    yield "patch.surf.gii", GiftiImage(darrays=[
        GiftiDataArray(points, intent="pointset"),
        GiftiDataArray(faces, intent="triangle"),
    ])

    values = np.array([-2.5, 0, 0.125, 12.25], dtype=np.float32)
    yield "patch.shape.gii", GiftiImage(darrays=[GiftiDataArray(values, intent="shape")])

    table = GiftiLabelTable()
    for key, name, rgba in [
        (0, "Background", (0, 0, 0, 0)),
        (7, "A & B", (1, 0, 0.5, 1)),
        (42, "C < D", (0.25, 0.75, 1, 0.5)),
    ]:
        label = GiftiLabel(key, *rgba)
        label.label = name
        table.labels.append(label)
    ids = np.array([7, 0, 42, 7], dtype=np.int32)
    yield "patch.label.gii", GiftiImage(labeltable=table, darrays=[GiftiDataArray(ids, intent="label")])


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--write", action="store_true", help="replace the checked-in fixtures")
    args = parser.parse_args()
    for filename, image in fixtures():
        path = Path(__file__).with_name(filename)
        data = image.to_bytes()
        if args.write:
            path.write_bytes(data)
        elif path.read_bytes() != data:
            raise SystemExit(f"{filename} differs from NiBabel output")
        print(f"{filename} ({len(data)} bytes)")
