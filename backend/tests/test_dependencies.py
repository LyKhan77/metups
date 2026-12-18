"""Paket yang diimpor kode produksi tidak boleh hanya ada di extra `dev`: image Docker tidak memasangnya."""

import ast
import re
import tomllib
from importlib.metadata import packages_distributions
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def _names(specs: list[str]) -> set[str]:
    return {re.split(r"[\[<>=!~; ]", s, maxsplit=1)[0].lower().replace("_", "-") for s in specs}


def test_runtime_imports_are_runtime_dependencies():
    project = tomllib.loads((ROOT / "pyproject.toml").read_text(encoding="utf-8"))["project"]
    runtime = _names(project["dependencies"])
    dev_only = _names(project["optional-dependencies"]["dev"]) - runtime
    dists = packages_distributions()

    offenders: dict[str, set[str]] = {}
    for path in (ROOT / "src" / "metups").rglob("*.py"):
        for node in ast.walk(ast.parse(path.read_text(encoding="utf-8"))):
            mods = [a.name for a in node.names] if isinstance(node, ast.Import) else [node.module or ""] if isinstance(node, ast.ImportFrom) and node.level == 0 else []
            for mod in mods:
                top = mod.split(".")[0]
                for dist in dists.get(top, []):
                    if dist.lower().replace("_", "-") in dev_only:
                        offenders.setdefault(dist, set()).add(path.name)
    assert not offenders, f"diimpor kode produksi tapi hanya ada di extra dev: {offenders}"


def test_the_asr_extra_caps_pyav_because_faster_whisper_breaks_on_newer_releases():
    """faster-whisper 1.2.1 tidak membatasi `av`, tetapi PyAV 19 menolak argumen `metadata_errors` yang dikirimnya (TypeError saat membaca audio)."""
    project = tomllib.loads((ROOT / "pyproject.toml").read_text(encoding="utf-8"))["project"]
    assert any(re.match(r"av\s*<\s*17", spec.replace(" ", "")) or spec.replace(" ", "").startswith("av<17") for spec in project["optional-dependencies"]["asr"])
