"""Memastikan versi backend/pyproject.toml, frontend/package.json, dan entri teratas CHANGELOG.md sama.

Pakai: py scripts/check_version.py [akar-repo]   (keluar 0 bila sama, 1 bila beda atau berkas hilang)
"""
import json
import re
import sys
import tomllib
from pathlib import Path


def backend_version(path: Path) -> str:
    return tomllib.loads(path.read_text(encoding="utf-8"))["project"]["version"]


def frontend_version(path: Path) -> str:
    return json.loads(path.read_text(encoding="utf-8"))["version"]


def changelog_version(path: Path) -> str:
    """Versi pada judul rilis pertama; `[Unreleased]` bukan angka sehingga dilewati."""
    m = re.search(r"^## \[(\d+\.\d+\.\d+)\]", path.read_text(encoding="utf-8"), re.MULTILINE)
    if not m:
        raise ValueError("tidak ada judul rilis `## [x.y.z]`")
    return m.group(1)


def check(root: Path) -> list[str]:
    sources = {
        "backend/pyproject.toml": (backend_version, root / "backend/pyproject.toml"),
        "frontend/package.json": (frontend_version, root / "frontend/package.json"),
        "CHANGELOG.md (entri teratas)": (changelog_version, root / "CHANGELOG.md"),
    }
    versions: dict[str, str] = {}
    errors: list[str] = []
    for name, (read, path) in sources.items():
        try:
            versions[name] = read(path)
        except (OSError, KeyError, ValueError) as e:
            errors.append(f"{name}: tidak bisa dibaca ({e})")
    if len(set(versions.values())) > 1:
        detail = ", ".join(f"{n} = {v}" for n, v in versions.items())
        errors.append(f"Versi tidak sama: {detail}")
    return errors


def main(argv: list[str] | None = None) -> int:
    args = sys.argv[1:] if argv is None else argv
    root = Path(args[0]) if args else Path(__file__).resolve().parents[1]
    errors = check(root)
    for e in errors:
        print(e, file=sys.stderr)
    if not errors:
        print(f"Versi konsisten: {backend_version(root / 'backend/pyproject.toml')}")
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
