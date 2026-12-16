#!/usr/bin/env python3
#
# BrainBrowser: Web-based Neurological Visualization Tools
# (https://brainbrowser.cbrain.mcgill.ca)
#
# Copyright (C) 2011 McGill University
#
# This program is free software: you can redistribute it and/or modify
# it under the terms of the GNU Affero General Public License as
# published by the Free Software Foundation, either version 3 of the
# License, or (at your option) any later version.
#
# This program is distributed in the hope that it will be useful,
# but WITHOUT ANY WARRANTY; without even the implied warranty of
# MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
# GNU Affero General Public License for more details.
#
# You should have received a copy of the GNU Affero General Public License
# along with this program.  If not, see <http://www.gnu.org/licenses/>.

# Author: Jon Pipitone <jon@pipitone.ca>
# Author: Robert D. Vincent <robert.d.vincent@mcgill.ca>
#         (Made it work with Python 2.7, supported multiple voxel types)

import argparse
import json
import math
import os
import subprocess
import tempfile

TYPES = {
    "int8": ["-byte", "-signed"], "uint8": ["-byte", "-unsigned"],
    "int16": ["-short", "-signed"], "uint16": ["-short", "-unsigned"],
    "int32": ["-int", "-signed"], "uint32": ["-int", "-unsigned"],
    "float32": ["-float"], "float64": ["-double"],
}


def read_header(filename, datatype):
    def info(*args):
        return subprocess.check_output(
            ["mincinfo", *args, filename], universal_newlines=True
        ).strip()

    # Some MINC files only expose the dimension names.
    try:
        names = info("-attval", "image:dimorder")
    except subprocess.CalledProcessError as error:
        if error.returncode != 1:
            raise
        names = ""
    if "," not in names:
        names = info("-dimnames")
    order = names.replace(",", " ").split()
    spatial = order[1:] if order[:1] == ["time"] else order
    if sorted(spatial) != ["xspace", "yspace", "zspace"]:
        raise ValueError("Unsupported MINC dimension order: " + names)

    header = {"datatype": datatype, "order": order}
    for axis in order:
        space = {
            "start": float(info("-attval", axis + ":start")),
            "space_length": int(info("-dimlength", axis)),
            "step": float(info("-attval", axis + ":step")),
        }
        if (not math.isfinite(space["start"]) or not math.isfinite(space["step"])
                or space["step"] == 0 or space["space_length"] < 1):
            raise ValueError("Invalid MINC axis: " + axis)
        if axis != "time":
            cosines = info("-attval", axis + ":direction_cosines")
            if cosines:
                values = list(map(float, cosines.split()))
                if len(values) != 3 or not all(map(math.isfinite, values)):
                    raise ValueError("Invalid direction cosines: " + axis)
                space["direction_cosines"] = values
        header[axis] = space
    return header


def main(filename, datatype):
    filename = os.path.abspath(filename)
    if not os.path.isfile(filename):
        raise ValueError("Expected a MINC file: " + filename)
    base = os.path.basename(filename)
    header = read_header(filename, datatype)
    with tempfile.TemporaryDirectory(dir=".") as directory:
        raw = os.path.join(directory, "data")
        meta = os.path.join(directory, "header")
        with open(raw, "wb") as output:
            subprocess.check_call(
                ["minctoraw", *TYPES[datatype], "-normalize", filename], stdout=output
            )
        with open(meta, "w") as output:
            json.dump(header, output)
        os.replace(raw, base + ".raw")
        os.replace(meta, base + ".header")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("filename", help="the minc file to convert")
    parser.add_argument("-T", dest="datatype", choices=TYPES, default="uint8",
                        help="set the voxel data type of the output")
    args = parser.parse_args()
    try:
        main(args.filename, args.datatype)
    except (OSError, ValueError, subprocess.CalledProcessError) as error:
        parser.exit(1, str(error) + "\n")
