# SPDX-License-Identifier: AGPL-3.0-or-later
"""Generate the synthetic registration reference with NumPy 2.5.5 and SciPy 1.18.1."""

import json
import re
from pathlib import Path

import numpy as np
from scipy.interpolate import RegularGridInterpolator
from scipy.optimize import root


def interpolator(values):
    return RegularGridInterpolator([np.arange(n) for n in values.shape[:3]], values)


def field(dimensions, basis, origin, vectors):
    return {
        "dimensions": dimensions,
        "affineMM": np.column_stack((basis, origin)),
        # NumPy indexes the array by (i, j, k), the library stores i fastest.
        "vectorsMM": vectors.transpose(2, 1, 0, 3).reshape(-1, 3),
    }


# Columns are orthogonal directions in RAS. Displacements are in world mm.
direction = np.array([[.8, -.48, .36], [.6, .64, -.48], [0, .6, .8]])
a_shape = (4, 3, 3)
a_basis = direction * [1.25, 2.5, 4]
a_origin = np.array([-12., 22., 5.])
i, j, k = np.indices(a_shape)
a_vectors = np.stack([
    .08*i*j + .03*k*k + .09,
    -.06*j*k + .04*i*i - .01,
    .035*i*j*k - .065*i*k + .14,
], axis=-1)
displacement = interpolator(a_vectors)


def forward(p):
    return p + displacement(np.linalg.solve(a_basis, p - a_origin))[0]


# Solve F(p) = q at the nodes of a separate reflected, permuted grid.
b_shape = (3, 2, 2)
b_basis = direction[:, [1, 2, 0]] * [-1.4, 3.6, 1.5]
b_origin = a_origin + a_basis @ [.9, 1.65, .45]
b_vectors = np.empty((*b_shape, 3))
for index in np.ndindex(b_shape):
    q = b_origin + b_basis @ index
    solution = root(lambda p: forward(p) - q, q, tol=1e-12)
    assert solution.success and np.linalg.norm(solution.fun) < 1e-11
    b_vectors[index] = solution.x - q
inverse_displacement = interpolator(b_vectors)


def reverse(q):
    return q + inverse_displacement(np.linalg.solve(b_basis, q - b_origin))[0]


landmarks = []
for index in [[.25, .5, .75], [1.6, .3, 1.45], [2.65, 1.2, .15], [1.25, 1.6, 1.85]]:
    p = a_origin + a_basis @ index
    landmarks.append([p, forward(p)])

# Pull an oblique plane in B back through the interpolated inverse into A.
intensity = interpolator(i*i + 10*j + 100*k + i*j*k)
origin = b_origin + b_basis @ [.2, .15, .2]
column = b_basis @ [.7, .1, .02]
row = b_basis @ [.14, .49, .10]
plane = dict(origin=origin, column=column, row=row, width=3, height=2)
samples = []
for v, u in np.ndindex(plane["height"], plane["width"]):
    q = origin + u * column + v * row
    p = reverse(q)
    sample = intensity(np.linalg.solve(a_basis, p - a_origin))[0]
    residual = np.linalg.norm(forward(p) - q)
    samples.append(dict(point=q, mapped=p, residualMM=round(float(residual), 12),
                        sample=round(float(sample), 12)))

reference = {
    "aToB": field(a_shape, a_basis, a_origin, a_vectors),
    "bToA": field(b_shape, b_basis, b_origin, b_vectors),
    "landmarks": landmarks,
    "plane": plane,
    "samples": samples,
}


def encode(value):
    return np.round(value, 12).tolist()


# One line per numeric array keeps the vectors compact and the landmarks readable.
text = json.dumps(reference, default=encode, indent=2, allow_nan=False)
text = re.sub(r"\[[-.0-9,e\s]+\]", lambda m: json.dumps(json.loads(m[0])), text)
Path(__file__).with_name("scipy.json").write_text(text + "\n")
