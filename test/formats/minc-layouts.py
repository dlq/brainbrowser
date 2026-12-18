# SPDX-License-Identifier: AGPL-3.0-or-later
"""Generate small MINC 2 indexes with a history of edits and read them back."""
from itertools import product
from pathlib import Path
import sys

import h5py
import numpy as np


def write(path, version, width, compression, depth, rng):
    shape = (depth, 2, 3)
    with h5py.File(path, "w", libver=version) as file:
        root = file.create_group("minc-2.0")
        dimensions = root.create_group("dimensions")
        for name, length in zip(("zspace", "yspace", "xspace"), shape):
            axis = dimensions.create_dataset(name, data=np.int32(0))
            axis.attrs.update(length=np.uint32(length), start=6.0, step=4.0)
        group = root.create_group("image/0")
        image = group.create_dataset(
            "image", shape=shape, maxshape=(None, 2, 3), dtype=f">f{width}",
            chunks=(1, 2, 3), compression=compression, fillvalue=-8.0,
        )
        image.attrs["dimorder"] = np.bytes_("zspace,yspace,xspace")
        if version == "earliest":
            # Force splits, then remove names across several symbol tables.
            for n in rng.permutation(136):
                group[f"note{n}"] = np.int32(23)
            for n in rng.permutation(136)[:84]:
                del group[f"note{n}"]

        # Change compressed sizes after splitting the chunk index. Removed
        # slices must become fill values when the dataset grows back.
        ramp = np.arange(6).reshape(2, 3)
        for z in rng.permutation(depth):
            image[z] = ramp + 6 * z
        file.flush()
        image[::2] = 0
        file.flush()
        image.resize(depth // 2, axis=0)
        file.flush()
        image.resize(depth, axis=0)
    with h5py.File(path, "r") as file:
        values = file["minc-2.0/image/0/image"][:]
        assert values[1, 1, 2] == 11 and values[2, 0, 0] == 0
        assert np.all(values[depth // 2:] == -8)
        values.astype(f"<f{width}").tofile(path.with_suffix(".raw"))


if __name__ == "__main__":
    rng = np.random.default_rng(7)
    for version, width, compression, depth in product(
        ("earliest", "v108"), (4, 8), ("gzip", None), (200, 800)
    ):
        path = Path(sys.argv[1]) / f"{version}-{8 * width}-{compression}-{depth}.mnc"
        write(path, version, width, compression, depth, rng)
