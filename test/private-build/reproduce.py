# SPDX-License-Identifier: AGPL-3.0-or-later
"""Verify the dev.40 evaluation ZIP from a clean, built checkout of the pin."""
import argparse
import hashlib
import io
import json
import subprocess
import zipfile
from pathlib import Path

REVISION = "11a70b2c005ebb9e019950cacf81eddea2351b7b"
INVENTORY = "8e29d797f41ab94cf7a60713aaf6b55b94f3e8bb70ecc042aca59c6d97c66b2f"
ARCHIVE = "da1afe6cb713478e381b3c5bc33457da2a9c65a0a02aabf944e6288670532eb4"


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
