# SPDX-License-Identifier: AGPL-3.0-or-later
"""Verify the GitHub source download against a trusted local candidate, then rebuild offline."""
import argparse
import hashlib
import json
import os
import shutil
import subprocess
import tempfile
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


def rebuild(archive, report, folder):
    source = report["source"]
    if not source["commit"] or source["differingPaths"] != []:
        raise SystemExit("Build the reference packages from a clean, committed checkout")
    prefix = "brainbrowser-" + source["commit"] + "/"
    with zipfile.ZipFile(archive) as bundle:
        if len(set(bundle.namelist())) != len(bundle.namelist()):
            raise SystemExit("Duplicate source archive entry")
        # Use only paths and hashes from the trusted inventory. Never extract
        # arbitrary ZIP contents, symlinks, dependencies or prebuilt modules.
        for entry in source["files"]:
            path = entry["path"]
            try:
                info = bundle.getinfo(prefix + path)
            except KeyError:
                raise SystemExit(f"Missing {path} at the expected source revision") from None
            if info.file_size != entry["bytes"]:
                raise SystemExit(f"Source size differs for {path}")
            data = bundle.read(info)
            if hashlib.sha256(data).hexdigest() != entry["sha256"]:
                raise SystemExit(f"Source hash differs for {path}")
            target = folder / path
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(data)
    print(f"Verified {len(source['files'])} build inputs at {source['commit']}", flush=True)
    npm = shutil.which("npm.cmd" if os.name == "nt" else "npm")
    if not npm:
        raise SystemExit("npm required")
    # The first setup in the trusted checkout warms npm's dependency cache.
    env = dict(os.environ, npm_config_offline="true", npm_config_audit="false")
    for script in ("setup", "pack:local"):
        subprocess.run([npm, "run", script], cwd=folder, env=env, check=True)
    for package in report["packages"]:
        archive = folder / package["path"]
        actual = hashlib.sha256(archive.read_bytes()).hexdigest()
        if actual != package["sha256"]:
            raise SystemExit(f"Different package bytes for {archive.name}")
        print(f"Source ZIP reproduced {archive.name} {actual}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("zip", type=Path)
    args = parser.parse_args()
    inventory = subprocess.check_output(["node", "scripts/candidate-inventory.mjs"], cwd=ROOT)
    with tempfile.TemporaryDirectory(prefix="brainbrowser-source-") as folder:
        rebuild(args.zip, json.loads(inventory), Path(folder))
