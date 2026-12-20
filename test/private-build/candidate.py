# SPDX-License-Identifier: AGPL-3.0-or-later
"""Create or verify a private dev.53 reviewer ZIP after npm run test:release."""
import argparse
import hashlib
import io
import json
import os
import shutil
import subprocess
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DOCS = ROOT / "build/docs"
VERSIONS = {"@brainbrowser/viewer": "0.0.0-dev.53", "@brainbrowser/geometry": "0.0.0-dev.37"}


def digest(data):
    return hashlib.sha256(data).hexdigest()


def kit():
    if subprocess.check_output(["git", "status", "--porcelain"], cwd=ROOT):
        raise SystemExit("Build from a clean checkout and keep the ZIP outside it")
    # Capture the tested bytes before docs:build packs a second time.
    inventory = ["node", "scripts/candidate-inventory.mjs"]
    subprocess.run([*inventory, "--check"], cwd=ROOT, check=True)
    raw = subprocess.check_output(inventory, cwd=ROOT)
    report = json.loads(raw)
    revision = report["source"]["commit"]
    packages = report["packages"]
    if {p["name"]: p["version"] for p in packages if p["private"]} != VERSIONS:
        raise SystemExit("Expected private viewer dev.53 and geometry dev.37")
    # Changes to the guides or test tools can produce a new working ZIP.
    # Never accept new archive bytes under an existing frozen package version.
    frozen = json.loads(Path(__file__).with_name("references.json").read_bytes())["frozen"]
    for package in packages:
        name = package["name"]
        if package["version"] == frozen[name.split("/")[1]] and package["sha256"] != frozen["packages"][name]:
            raise SystemExit(f"Different bytes for frozen {name} {package['version']}")

    npm = shutil.which("npm.cmd" if os.name == "nt" else "npm")
    if not npm:
        raise SystemExit("npm is required to build the offline examples")
    env = dict(os.environ, GITHUB_SHA=revision, GITHUB_REPOSITORY="dlq/brainbrowser")
    subprocess.run([npm, "run", "docs:build", "--offline"], cwd=ROOT, env=env, check=True)

    # The local server's route list excludes older downloads, maps and other
    # build output. Require every vendored module to come from this viewer.
    expected = {Path(p["path"]).name: p["sha256"] for p in packages}
    viewer = next(p for p in packages if p["name"] == "@brainbrowser/viewer")
    expected.update({
        member["path"].replace("package/dist/", "examples/vendor/"): member["sha256"]
        for member in viewer["members"] if member["path"].endswith(".mjs")
    })
    routes = (DOCS / "routes.json").read_bytes()
    files = {
        "README.md": Path(__file__).with_name("candidate.md").read_bytes().replace(b"@REVISION@", revision.encode()),
        "LICENSE": (ROOT / "LICENSE").read_bytes(),
        "CITATION.cff": (ROOT / "CITATION.cff").read_bytes(),
        "SECURITY.md": (ROOT / "SECURITY.md").read_bytes(),
        "notices/viewer.txt": (ROOT / "src/viewer/NOTICE.txt").read_bytes(),
        "notices/geometry.txt": (ROOT / "src/geometry/NOTICE.txt").read_bytes(),
        "inventory.json": raw,
        "docs/routes.json": routes,
        "docs/serve.mjs": (ROOT / "scripts/docs/serve.mjs").read_bytes(),
    }
    for name in json.loads(routes):
        path = DOCS / name
        if Path(name).is_absolute() or not path.is_relative_to(DOCS) or path.resolve() != path or "\\" in name:
            raise SystemExit(f"Invalid offline route: {name}")
        data = path.read_bytes()
        if name.endswith(".tgz") or name.startswith("examples/vendor/"):
            if digest(data) != expected.pop(name, None):
                raise SystemExit(f"Unexpected or changed offline asset: {name}")
        files["docs/" + name] = data
    if expected:
        raise SystemExit(f"Missing offline assets: {sorted(expected)}")
    if f"/archive/{revision}.zip".encode() not in files["docs/support.html"]:
        raise SystemExit("The source link must point to the candidate commit")
    files["SHA256SUMS"] = "".join(
        f"{digest(data)}  {name}\n" for name, data in sorted(files.items())
    ).encode()

    # Match the stable recipe's fixed timestamp, permissions and uncompressed bytes.
    output = io.BytesIO()
    with zipfile.ZipFile(output, "w") as archive:
        for name, data in sorted(files.items()):
            info = zipfile.ZipInfo(f"brainbrowser-private-{revision[:7]}/{name}")
            info.create_system = 3
            info.external_attr = 0o100644 << 16
            archive.writestr(info, data)
    return output.getvalue()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path, help="ZIP file outside the checkout")
    parser.add_argument("--verify", action="store_true", help="compare an existing ZIP with a fresh build")
    args = parser.parse_args()
    if not args.verify and args.archive.exists():
        parser.error("Use a new path or --verify to compare an existing ZIP")
    data = kit()
    if args.verify:
        if args.archive.read_bytes() != data:
            raise SystemExit(f"ZIP differs from the rebuilt candidate SHA-256 {digest(data)}")
    else:
        with args.archive.open("xb") as handle:
            handle.write(data)
    print(f"{digest(data)}  {args.archive}")
