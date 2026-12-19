# SPDX-License-Identifier: AGPL-3.0-or-later
"""Verify the dev.41 evaluation ZIP from a clean, built checkout of the pin."""
import argparse
import hashlib
import io
import json
import subprocess
import zipfile
from pathlib import Path

REVISION = "8ae0c458b60d817b2bc9666beeeff2d71a8d8a82"
INVENTORY = "cf4b423a4dc695fc2a92c9585f6c56a6c1d3c306436c3c02fe591126cfb5318c"
ARCHIVE = "e3093f71883eff56cf9974d35397e4c93e91465964f74ecf6fbf869f2b2d2c59"


def digest(data):
    return hashlib.sha256(data).hexdigest()


def reproduce(root):
    def run(*command):
        return subprocess.check_output(command, cwd=root)

    if run("git", "rev-parse", "HEAD").decode().strip() != REVISION:
        raise SystemExit(f"Expected a checkout of {REVISION}")
    if run("git", "status", "--porcelain"):
        raise SystemExit("Expected a clean checkout")

    # Check the complete report, including the exact Git revision, before
    # using its paths. Only the classic assets and packages ship in this ZIP.
    raw = run("node", "scripts/candidate-inventory.mjs")
    if digest(raw) != INVENTORY:
        raise SystemExit(f"Unexpected inventory SHA-256 {digest(raw)}")
    inventory = json.loads(raw)
    files = {
        "README.md": Path(__file__).with_name("evaluation.md").read_bytes(),
        "LICENSE": (root / "LICENSE").read_bytes(),
        "inventory.json": raw,
    }
    for entry in inventory["classic"] + inventory["packages"]:
        name = entry["path"]
        data = (root / name).read_bytes()
        if digest(data) != entry["sha256"]:
            raise SystemExit(f"File changed since inventory generation: {name}")
        files[name] = data
    files["SHA256SUMS"] = "".join(
        f"{digest(data)}  {name}\n" for name, data in sorted(files.items())
    ).encode()

    # Avoid host timestamps, platform-specific permissions and zlib versions.
    output = io.BytesIO()
    with zipfile.ZipFile(output, "w") as archive:
        for name, data in sorted(files.items()):
            info = zipfile.ZipInfo(f"brainbrowser-private-{REVISION[:7]}/{name}")
            info.create_system = 3  # Unix
            info.external_attr = 0o100644 << 16
            archive.writestr(info, data)
    result = output.getvalue()
    if digest(result) != ARCHIVE:
        raise SystemExit(f"Unexpected ZIP SHA-256 {digest(result)}")
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("checkout", type=Path, help="pinned checkout after npm run test:candidate")
    parser.add_argument("output", type=Path, nargs="?", help="optional new ZIP file")
    args = parser.parse_args()
    content = reproduce(args.checkout)
    if args.output:
        with args.output.open("xb") as handle:
            handle.write(content)
    print(f"Verified private ZIP {ARCHIVE} at {REVISION}")
