# SPDX-License-Identifier: AGPL-3.0-or-later
"""Build independent MNI references in a scratch directory. No data in the checkout."""

import argparse
import csv
import hashlib
import json
from pathlib import Path
from urllib.request import urlopen

import nibabel as nib
import numpy as np
from nibabel.affines import apply_affine
from scipy.ndimage import map_coordinates
from scipy.spatial import cKDTree
from skimage.measure import marching_cubes
from skimage.registration import optical_flow_tvl1

# TemplateFlow archive versions and compressed SHA-256. The abbreviation "sym"
# is local to this experiment. Never infer a shared space from the grid shape.
SOURCES = {
    "res-01_T1w": ("Asym", "res-01_T1w", "Csr.Ci7oOv8ssLFSbnguy8YO6v9xS.DN",
                   "0eccb9ade99842f6ccb88dfa7a6c9f5df7cb78637757084ec6372c85146e9b84"),
    "res-02_T2w": ("Asym", "res-02_T2w", "wqAlrbQHx3Ex5DPpPq4xR5YAz7cy28zQ",
                   "fa2c4a3a62384cd20a9cfc280dacaf8d7feec6eeaf87295cda25e9521f232a37"),
    "res-01_label-WM_probseg": ("Asym", "res-01_label-WM_probseg", "IRdJ0Ms2nuwEah3cRuDnRmd_T5Z1.2ky",
                               "b2f80e29f5a1ef55325215d1716ef611f5b1a3cd97b4a49ef4e9564e9564e945"),
    "sym": ("Sym", "res-1_T1w", "kn7T2nlPPlZovYvcFHvP68SSt7b4A8an",
            "03caee44e8007fc4d2a1c9056f111cfc2b123619e3940b259724774b7671f87f"),
}
NOTICE = """MNI ICBM 152 nonlinear templates (2009c), distributed by TemplateFlow
Copyright (C) 1993-2004 Louis Collins, McConnell Brain
Imaging Centre, Montreal Neurological Institute, McGill University.
https://github.com/templateflow/tpl-MNI152NLin2009cAsym/blob/master/LICENSE
https://github.com/templateflow/tpl-MNI152NLin2009cSym/blob/master/LICENSE

Original template landmark annotations by Taha et al. (2023), CC BY 4.0
https://doi.org/10.1038/s41597-023-02330-9
https://creativecommons.org/licenses/by/4.0/
https://github.com/afids/afids-data
Coordinates are extracted, mapped and compared by this test.
"""
FIDUCIALS = {
    "Asym": ("01", "a44e5a7f5227a6219416ef842f149c05961133ab",
             "8290b044e4198acf732700473db113985784cc6f0205534d88a38422fb94d4c0"),
    "Sym": ("1", "388592a148c981935e50c6ef69fe47466ae119c1",
            "690790f66caff77b9923d0cbf7319d234e238f186c5a208751bc53d03963848a"),
}


def digest(data):
    return hashlib.sha256(data).hexdigest()


def verified(name, url, expected):
    path = folder / name
    if not path.exists() and args.download:
        with urlopen(url, timeout=90) as response:
            data = response.read(32 * 1024**2)
        if digest(data) != expected:
            raise ValueError(f"Unexpected template download for {name}")
        path.write_bytes(data)
    if digest(path.read_bytes()) != expected:
        raise ValueError(f"Changed template {name}")
    return path


def load(name):
    suffix, key, version, expected = SOURCES[name]
    template = "tpl-MNI152NLin2009c" + suffix
    url = f"https://templateflow.s3.amazonaws.com/{template}/{template}_{key}.nii.gz"
    image = nib.load(verified(name + ".nii.gz", f"{url}?versionId={version}", expected))
    if image.header.get_xyzt_units()[0] != "mm" or image.ndim != 3:
        raise ValueError("Expected a scalar 3D image in mm")
    return image


def nearest(image, xyz):
    ijk = apply_affine(np.linalg.inv(image.affine), xyz)
    return np.floor(ijk + 0.5).astype(int)


def values(image, ijk):
    return image.get_fdata()[tuple(ijk.T)]


def sample(image, xyz):
    ijk = apply_affine(np.linalg.inv(image.affine), xyz)
    return map_coordinates(image.get_fdata(), ijk.T, order=1, cval=np.nan)


def landmarks(suffix, image):
    resolution, revision, expected = FIDUCIALS[suffix]
    tpl = "tpl-MNI152NLin2009c" + suffix
    url = (f"https://raw.githubusercontent.com/afids/{tpl}/{revision}/"
           f"{tpl}_res-{resolution}_desc-groundtruth_afids.fcsv")
    lines = verified(suffix + ".fcsv", url, expected).read_text().splitlines()
    # Only these two pinned Slicer 4.6 files. Coordinate system 0 is RAS.
    if lines[1] != "# CoordinateSystem = 0":
        raise ValueError("Expected RAS fiducials")
    rows = list(csv.DictReader(lines[3:], fieldnames=lines[2].removeprefix("# columns = ").split(",")))
    ids = [row["label"] for row in rows]
    if ids != list(map(str, range(1, 33))):
        raise ValueError("Expected the 32 AFIDs in protocol order")
    xyz = np.array([[float(row[key]) for key in "xyz"] for row in rows])
    for row, x in zip(rows, xyz[:, 0], strict=True):
        if (row["desc"].startswith("R ") and x <= 0) or (row["desc"].startswith("L ") and x >= 0):
            raise ValueError("Unexpected fiducial laterality")
    ijk = nearest(image, xyz)
    # The browser check projects these two specific 1 mm grids by hand.
    if image.shape != (193, 229, 193) or not np.array_equal(
            image.affine[:3], np.c_[np.eye(3), [-96, -132, -78]]):
        raise ValueError("Unexpected T1 template grid")
    if np.any(ijk < 0) or np.any(ijk >= image.shape):
        raise ValueError("Fiducial outside T1 template")
    return dict(ids=ids, xyz=xyz, centres=ijk, world=apply_affine(image.affine, ijk),
                values=values(image, ijk))


def surface(wm, t1):
    # Keep GIFTI in original voxel coordinates. The host supplies the affine.
    np.testing.assert_array_equal(wm.affine, t1.affine)
    points, faces, _, _ = marching_cubes(wm.get_fdata(dtype=np.float32), level=0.5)
    arrays = [nib.gifti.GiftiDataArray(points, intent="NIFTI_INTENT_POINTSET"),
              nib.gifti.GiftiDataArray(faces, intent="NIFTI_INTENT_TRIANGLE")]
    nib.save(nib.gifti.GiftiImage(darrays=arrays), folder / "interface.surf.gii")
    world = apply_affine(wm.affine, points)
    indices = np.linspace(0, len(points) - 1, 256, dtype=int)
    centres = nearest(t1, world[indices])
    cursor = apply_affine(t1.affine, centres) + [0.09, -0.16, 0.27]
    distance, reverse = cKDTree(world).query(cursor)
    return dict(vertices=len(points), faces=len(faces), affine=wm.affine[:3], indices=indices,
                pointsHash=digest(points.astype("<f4").tobytes()),
                facesHash=digest(faces.astype("<i4").tobytes()),
                xyz=world[indices], centres=centres, values=values(t1, centres),
                cursor=cursor, distance=distance, reverse=reverse)


def plane():
    spec = dict(origin=[-71.2, -96.8, -15.3], column=[1, .03, .21],
                row=[-.02, 1, .13], width=141, height=161)
    v, u = np.indices((spec["height"], spec["width"])).reshape(2, -1, 1)
    return spec, spec["origin"] + u * spec["column"] + v * spec["row"]


def warp(a, b, xyz, fiducials):
    # Create a nontrivial host mapping on a 2 mm lattice. TV-L1 returns
    # displacements along the NumPy array axes, in grid units. This is a
    # numerical test of the pullback, not a validated anatomical transform.
    np.testing.assert_array_equal(a.affine, b.affine)
    grid = a.affine @ np.diag([2, 2, 2, 1])

    def normalised(image):
        view = image.get_fdata()[::2, ::2, ::2]
        return (view / view.max()).astype(np.float32)

    flow = optical_flow_tvl1(normalised(a), normalised(b), num_warp=4, num_iter=6)
    vectors = np.einsum("ij,jxyz->xyzi", grid[:3, :3], flow).astype("<f4")
    raw = vectors.transpose(2, 1, 0, 3).tobytes()
    (folder / "field.f32").write_bytes(raw)

    def project(points):
        ijk = apply_affine(np.linalg.inv(grid), points)
        delta = np.column_stack([map_coordinates(axis, ijk.T, order=1, output=np.float64)
                                 for axis in np.moveaxis(vectors, -1, 0)])
        return points + delta

    mapped = project(xyz)
    warped = sample(b, mapped)
    if np.max(np.abs(warped - sample(b, xyz))) < 1:
        raise ValueError("Expected the deformation to change the resliced image")
    warped.astype("<f8").tofile(folder / "warped.f64")
    return dict(dimensions=vectors.shape[:3], affineMM=grid[:3], sha256=digest(raw),
                projected=project(fiducials),
                points=xyz[::101], mapped=mapped[::101])


def generate():
    t1, t2, wm, sym = map(load, SOURCES)
    first, second = landmarks("Asym", t1), landmarks("Sym", sym)
    spec, xyz = plane()
    sample(t2, xyz).astype("<f8").tofile(folder / "contrast.f64")
    # Snap the T1 selection before looking up its T2 partner on the coarser grid.
    left = nearest(t1, xyz[::89])
    world = apply_affine(t1.affine, left)
    right = nearest(t2, world)
    field = warp(t1, sym, xyz, first["xyz"])
    residuals = field["projected"] - second["xyz"]
    return dict(sources={k: v[-1] for k, v in SOURCES.items()},
                fiducials=dict(first=first, second=second, residuals=residuals,
                               baseline=np.linalg.norm(first["xyz"] - second["xyz"], axis=1),
                               distances=np.linalg.norm(residuals, axis=1)),
                pairs=dict(left=left, right=right, world=world,
                           t1=values(t1, left), t2=values(t2, right)),
                surface=surface(wm, t1), plane=spec, field=field)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    parser.add_argument("--download", action="store_true", help="Fetch missing public templates and annotations")
    args = parser.parse_args()
    folder = args.directory
    folder.mkdir(parents=True, exist_ok=True)
    (folder / "NOTICE.txt").write_text(NOTICE)
    result = generate()
    (folder / "reference.json").write_text(json.dumps(result, default=lambda a: a.tolist(), allow_nan=False))
