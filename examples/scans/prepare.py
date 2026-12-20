# SPDX-License-Identifier: AGPL-3.0-or-later
"""Extract the CC0 MRI and cortical surface examples from verified local inputs."""

import argparse
import gzip
import hashlib
from pathlib import Path

import nibabel as nib
import numpy as np


def load(path, expected, reader=nib.load):
    with path.open("rb") as source:
        if hashlib.file_digest(source, "sha256").hexdigest() != expected:
            raise ValueError(f"Unexpected input for {path.name}")
    return reader(path)


def surface(path, brain, white, pial):
    from scipy.sparse import coo_matrix, csgraph
    from scipy.spatial import cKDTree

    read = nib.freesurfer.read_geometry
    inner, faces = load(white, "768b514666a95b1a6afd58b7d022c3418585575513ab5cf4031bd586389ae997", read)
    outer, other = load(pial, "6346b6fd898bc1e1e98b20180e1fd717093e62c44613b6a1219be3b624febcb2", read)
    np.testing.assert_array_equal(faces, other)
    transform = brain.affine @ np.linalg.inv(brain.header.get_vox2ras_tkr())
    points = nib.affines.apply_affine(transform, (inner + outer) / 2)

    # Collapse only connected neighbours within each grid cell. Pick the original
    # midpoint nearest the cluster centroid, retaining its FreeSurfer index.
    grid = np.floor(points / 2.25)
    a, b = faces.ravel(), faces[:, [1, 2, 0]].ravel()
    keep = np.all(grid[a] == grid[b], axis=1)
    graph = coo_matrix((np.ones(keep.sum()), (a[keep], b[keep])), shape=(len(points),) * 2)
    count, group = csgraph.connected_components(graph, directed=False)
    centres = np.zeros((count, 3))
    np.add.at(centres, group, points)
    centres /= np.bincount(group)[:, None]
    distance = np.linalg.norm(points - centres[group], axis=1)
    order = np.lexsort((distance, group))
    ids = order[np.r_[True, np.diff(group[order]) != 0]]
    triangles = group[faces]
    triangles = triangles[(np.diff(np.sort(triangles), axis=1) != 0).all(axis=1)]
    if count > 65536:
        raise ValueError("Mesh exceeds 16-bit index range")

    # Area-weighted normals and a local concavity cue for display only.
    normals = np.zeros_like(centres)
    u, v, w = points[faces].transpose(1, 0, 2)
    np.add.at(normals, group[a], np.repeat(np.cross(v - u, w - u), 3, axis=0))
    normals /= np.linalg.norm(normals, axis=1)[:, None]
    neighbours = cKDTree(points).query(points[ids], k=128)[1]
    offset = points[neighbours].mean(axis=1) - points[ids]
    shade = np.clip(0.75 - (normals * offset).sum(axis=1) / 4, 0.32, 1)
    lighting = np.rint(127 * np.column_stack((normals, shade))).astype("i1")
    payload = b"".join(part.tobytes() for part in (
        np.array([count], dtype="<u4"), points[ids].astype("<f4"),
        ids.astype("<u4"), lighting, triangles.astype("<u2")
    ))
    path.write_bytes(payload)
    print(hashlib.sha256(payload).hexdigest(), path.name, count, "vertices", len(triangles), "faces")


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
    surface(args.output / "cortex.bin", brain, args.white, args.pial)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("brain", type=Path)
    parser.add_argument("bold", type=Path)
    parser.add_argument("mask", type=Path)
    parser.add_argument("white", type=Path)
    parser.add_argument("pial", type=Path)
    parser.add_argument("output", type=Path)
    prepare(parser.parse_args())
