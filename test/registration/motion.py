# SPDX-License-Identifier: AGPL-3.0-or-later
"""Generate a small independent diffusion reference with the pinned SciPy stack."""
import json

import numpy as np
from scipy.spatial.transform import Rotation

# Active XYZ rotations (extrinsic degrees) from individual frames to a reference.
angles = [[0, 0, 0], [3.4, -4.1, .3], [-1.2, 5, 1.8], [1, 2, -3], [.5, -.75, .6]]
directions = np.array([[0, 0, 0], [1, 2, 3], [-4, 3, 1], [0, 0, 0], [5, -2, -3]], dtype=float)
lengths = np.linalg.norm(directions, axis=1)
gradients = directions / np.where(lengths == 0, 1, lengths)[:, None]
rotations = Rotation.from_euler("xyz", angles, degrees=True)
forwards = rotations.apply(gradients)
rows = [
    dict(gradient=g.tolist(), rotation=r.tolist(), expected=y.tolist())
    for g, r, y in zip(gradients, rotations.as_matrix(), forwards, strict=True)
]
print("[\n" + ",\n".join("  " + json.dumps(row) for row in rows) + "\n]")
