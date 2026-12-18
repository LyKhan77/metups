import importlib.util
import json
from pathlib import Path

import pytest

SCRIPT = Path(__file__).resolve().parents[2] / "scripts" / "check_version.py"


@pytest.fixture(scope="module")
def cv():
    spec = importlib.util.spec_from_file_location("check_version", SCRIPT)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def make_repo(tmp_path: Path, backend="0.1.0", frontend="0.1.0", changelog_top="0.1.0") -> Path:
    (tmp_path / "backend").mkdir()
    (tmp_path / "frontend").mkdir()
    (tmp_path / "backend/pyproject.toml").write_text(f'[project]\nname = "metups"\nversion = "{backend}"\n')
    (tmp_path / "frontend/package.json").write_text(json.dumps({"name": "metups-web", "version": frontend}))
    (tmp_path / "CHANGELOG.md").write_text(
        f"# Changelog\n\n## [Unreleased]\n\n## [{changelog_top}] - 2026-12-15\n\n### Added\n- x\n\n## [0.0.1] - 2026-12-01\n"
    )
    return tmp_path


def test_matching_versions_pass(cv, tmp_path):
    assert cv.check(make_repo(tmp_path)) == []


def test_frontend_mismatch_is_reported(cv, tmp_path):
    errors = cv.check(make_repo(tmp_path, frontend="0.0.9"))
    assert len(errors) == 1 and "frontend" in errors[0] and "0.0.9" in errors[0] and "0.1.0" in errors[0]


def test_changelog_mismatch_is_reported(cv, tmp_path):
    errors = cv.check(make_repo(tmp_path, changelog_top="0.0.9"))
    assert len(errors) == 1 and "CHANGELOG" in errors[0]


def test_unreleased_heading_is_not_taken_as_the_top_version(cv, tmp_path):
    repo = make_repo(tmp_path)
    assert cv.changelog_version(repo / "CHANGELOG.md") == "0.1.0"


def test_missing_file_is_an_error_not_a_crash(cv, tmp_path):
    repo = make_repo(tmp_path)
    (repo / "frontend/package.json").unlink()
    errors = cv.check(repo)
    assert errors and "package.json" in errors[0]


def test_changelog_without_a_release_section_is_an_error(cv, tmp_path):
    repo = make_repo(tmp_path)
    (repo / "CHANGELOG.md").write_text("# Changelog\n\n## [Unreleased]\n")
    assert any("CHANGELOG" in e for e in cv.check(repo))


def test_real_repository_is_consistent(cv):
    assert cv.check(SCRIPT.parents[1]) == []


def test_main_exit_codes(cv, tmp_path, capsys):
    assert cv.main([str(make_repo(tmp_path))]) == 0
    bad = tmp_path / "bad"
    bad.mkdir()
    assert cv.main([str(make_repo(bad, frontend="9.9.9"))]) == 1
    assert "frontend" in capsys.readouterr().err
