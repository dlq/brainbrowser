# SPDX-License-Identifier: AGPL-3.0-or-later
"""Independent reference for one CC0 FreeSurfer 7.4.1 reconstruction."""

import argparse
import hashlib
import json
from pathlib import Path
from urllib.request import urlopen

import nibabel as nib
import numpy as np
from nibabel.affines import apply_affine
from scipy.spatial import cKDTree

ROOT = ("https://raw.githubusercontent.com/dfsp-spirit/sub-01-derived/"
        "2c40f9587990324ca13cc750854df89b275d0768/"
        "bids/derivatives/freesurfer-7.4.1/sub-01/")
FILES = {
    "mri/brain.mgz": "f5bbb31c2665103f0c1d5b3d5d263a16c05d824409fd11105d94765329c18ca9",
    "surf/lh.white": "768b514666a95b1a6afd58b7d022c3418585575513ab5cf4031bd586389ae997",
    "surf/rh.white": "8096d2949e2ecd8e25dddd0f8c983c1927531ed7ecbfc09eccdf3d2ba934d860",
    "surf/lh.pial.T2": "6346b6fd898bc1e1e98b20180e1fd717093e62c44613b6a1219be3b624febcb2",
    "surf/rh.pial.T2": "231e059a82f77707c08040cbe46b3da314b52181e432674c5d0b3c3c2ded75a3",
    "surf/lh.thickness": "a5cd0e6228e119e135a2b1e6639089edd2c719f3b5887ff42ee579d3aad8531a",
    "surf/rh.thickness": "3a2f0db5ff7041f654a012b3151dd8af64030f6c71c87e19a844fe384b80ebd1",
    "mri/ribbon.mgz": "320d8403472f20e5b35410bb53084a221b30c7aac8533d2d16d8ece62ccaa13e",
}


def digest(data):
    return hashlib.sha256(data if isinstance(data, bytes) else data.tobytes()).hexdigest()


def inputs(folder, download):
    sources = {}
    for name, expected in FILES.items():
        path = folder / Path(name).name
        if download and not path.exists():
            with urlopen(ROOT + name, timeout=90) as response:
                data = response.read(12 * 1024**2)
            if digest(data) != expected:
                raise ValueError(f"Unexpected FreeSurfer download for {name}")
            with path.open("xb") as target:
                target.write(data)
        if digest(path.read_bytes()) != expected:
            raise ValueError(f"Unexpected local file for {name}")
        sources[path.name] = expected
    return sources


def hemisphere(folder, side, brain, ribbon, label):
    white, faces, meta = nib.freesurfer.read_geometry(folder / (side + ".white"), read_metadata=True)
    pial, outer = nib.freesurfer.read_geometry(folder / (side + ".pial.T2"))
    thickness = nib.freesurfer.read_morph_data(folder / (side + ".thickness"))
    np.testing.assert_array_equal(faces, outer)
    np.testing.assert_array_equal(white.shape, pial.shape)
    np.testing.assert_array_equal(white.shape, [len(thickness), 3])
    np.testing.assert_allclose(meta["cras"], brain.header["Pxyz_c"], atol=1e-5)

    # Independent path from surface RAS to voxel indices, avoiding the JS
    # surface-to-world product. Midpoints need not be in the cortical ribbon.
    mid = (white + pial) / 2
    ijk = apply_affine(np.linalg.inv(brain.header.get_vox2ras_tkr()), mid)
    ras = apply_affine(brain.affine, ijk)
    centres = np.floor(ijk + 0.5).astype(int)
    control = np.floor(apply_affine(np.linalg.inv(brain.affine), mid) + 0.5).astype(int)
    if np.any(centres < 0) or np.any(centres >= brain.shape):
        raise ValueError("Unexpected point outside the reference grid")
    # Some unregistered coordinates lie outside the volume. Exclude these
    # from array indexing to avoid negative indices wrapping around.
    inside = np.all((control >= 0) & (control < brain.shape), axis=1)
    tissue = np.asanyarray(ribbon.dataobj)
    labels = tissue[tuple(centres.T)]
    values = np.asanyarray(brain.dataobj)[tuple(centres.T)]
    cursor = ras[np.linspace(0, len(mid) - 1, 256, dtype=int)] + [0.37, -0.28, 0.41]
    distances, ids = cKDTree(ras).query(cursor, k=2)
    # Resolve exact coincidences by lowest original index as in the public API.
    for i in np.flatnonzero(distances[:, 0] == distances[:, 1]):
        ids[i, 0] = np.argmin(np.sum((ras - cursor[i]) ** 2, axis=1))
    return {
        "vertices": len(white), "faces": len(faces), "label": label,
        "white": digest(white.astype("<f4")), "pial": digest(pial.astype("<f4")),
        "triangles": digest(faces.astype("<u4")), "thickness": digest(thickness.astype("<f4")),
        "centres": digest(centres.astype("u1")), "values": digest(values), "labels": digest(labels),
        "onRibbon": int(np.sum(labels == label)),
        "outsideControl": int(np.sum(~inside)), "withoutRegistration": int(np.sum(tissue[tuple(control[inside].T)] == label)),
        "cursor": cursor, "ids": ids[:, 0], "distance": distances[:, 0]
    }


def landmarks(brain, data, indices):
    ijk = np.column_stack(np.unravel_index(indices, data.shape))
    ras = apply_affine(brain.affine, ijk)
    canonical = nib.as_closest_canonical(brain)
    oriented = apply_affine(np.linalg.inv(canonical.affine), ras)
    np.testing.assert_allclose(oriented, np.rint(oriented), atol=1e-8)
    return [{"ijk": voxel, "value": int(data[tuple(voxel)]), "ras": point, "rasVoxel": grid}
            for voxel, point, grid in zip(ijk, ras, np.rint(oriented).astype(int))]


def viewer_points(brain, ribbon):
    # Spread ten probes through the nonzero tissue in stored index order.
    data = np.asanyarray(brain.dataobj)
    nonzero = np.flatnonzero(data)
    ids = np.linspace(int(len(nonzero) * .05), int(len(nonzero) * .95), 10, dtype=int)
    # Independently choose a nonzero base voxel for transparent background
    # and for white matter and cortical ribbon on each side.
    labels = np.asanyarray(ribbon.dataobj).ravel()[nonzero]
    selected = []
    for label in (0, 2, 3, 41, 42):
        candidates = np.flatnonzero(labels == label)
        if not len(candidates):
            raise ValueError("Missing ribbon control")
        selected.append(candidates[len(candidates) // 2])
    overlay = landmarks(brain, data, nonzero[selected])
    for point, index in zip(overlay, selected):
        point["label"] = int(labels[index])
    return landmarks(brain, data, nonzero[ids]), overlay


def generate(folder, download):
    sources = inputs(folder, download)
    brain, ribbon = (nib.load(folder / (name + ".mgz")) for name in ("brain", "ribbon"))
    np.testing.assert_array_equal(brain.affine, ribbon.affine)
    for image in (brain, ribbon):
        if image.shape != (256, 256, 256) or image.get_data_dtype() != np.uint8:
            raise ValueError("Unexpected reconstruction grid")
    viewer, overlay = viewer_points(brain, ribbon)
    return {
        "sources": sources, "affine": brain.affine, "viewer": viewer, "overlay": overlay,
        "registration": brain.affine @ np.linalg.inv(brain.header.get_vox2ras_tkr()),
        "lh": hemisphere(folder, "lh", brain, ribbon, 3),
        "rh": hemisphere(folder, "rh", brain, ribbon, 42)
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    parser.add_argument("--download", action="store_true", help="Fetch only missing, pinned CC0 files")
    args = parser.parse_args()
    if args.directory.resolve().is_relative_to(Path(__file__).resolve().parents[2]):
        parser.error("Keep the reconstruction outside the repository")
    args.directory.mkdir(parents=True, exist_ok=True)
    reference = generate(args.directory, args.download)
    (args.directory / "cortex.json").write_text(json.dumps(reference, default=lambda a: a.tolist(), allow_nan=False))
