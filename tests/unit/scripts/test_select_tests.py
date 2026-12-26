"""The selector decides what is *not* run, so a mistake here is silent."""

from __future__ import annotations

import functools
import pathlib
import re
import shutil
import subprocess

import pytest
import select_tests
from select_tests import ROOT, Change, Graph, Plan, make_plan, rule_for


SRC = "src/personal_finance"


@functools.cache
def _repository_graph() -> Graph:
    return Graph(ROOT)


@pytest.fixture
def graph() -> Graph:
    return _repository_graph()


def _plan_for(*changes: Change, full: bool = False) -> Plan:
    return make_plan(list(changes), full=full, graph=_repository_graph())


def _tracked() -> list[str]:
    listed = subprocess.run(
        ("git", "ls-files", "-z"), cwd=ROOT, check=True, capture_output=True, text=True
    ).stdout
    return [path for path in listed.split("\0") if path]


def _write(root: pathlib.Path, files: dict[str, str]) -> None:
    for path, text in files.items():
        (root / path).parent.mkdir(parents=True, exist_ok=True)
        (root / path).write_text(text)


# --- the rules cover this repository ---------------------------------------


def test_every_tracked_file_has_a_rule() -> None:
    assert [path for path in _tracked() if rule_for(path) is None] == []


def test_every_guardian_exists() -> None:
    assert [path for path in select_tests.GUARDIANS if not (ROOT / path).is_file()] == (
        []
    )


def test_every_deployed_handler_is_in_the_graph(graph: Graph) -> None:
    template = (ROOT / "infra" / "template.yaml").read_text()
    handlers = re.findall(r"- (personal_finance\.[\w.]+)\.handler\b", template)

    assert handlers
    assert [name for name in handlers if name not in graph.modules] == []


def test_every_file_a_test_names_triggers_that_test(graph: Graph) -> None:
    for path in _tracked():
        if not path.endswith(".py") and (readers := graph.readers_of(path)):
            chosen = _plan_for(Change(path)).backend_tests
            assert chosen == ["tests"] or readers <= set(chosen)


# --- what each kind of change runs -----------------------------------------


def test_only_prose_runs_nothing() -> None:
    plan = _plan_for(Change("docs/ci.md"), Change("PROGRESS.md"))

    assert (plan.backend, plan.web, plan.code) == ("none", "none", False)


@pytest.mark.parametrize("full", [False, True])
def test_no_change_runs_nothing(full: bool) -> None:
    assert not _plan_for(full=full).code


@pytest.mark.parametrize(
    "path", [".github/workflows/pipeline.yml", "justfile", "scripts/select_tests.py"]
)
def test_tooling_runs_the_cheap_checks_and_not_the_application(path: str) -> None:
    plan = _plan_for(Change(path))

    assert plan.backend_tests == [select_tests.OWN_TEST]
    assert plan.web == "all"
    assert _plan_for(Change(path), full=True).backend == "all"


def test_an_unknown_file_runs_everything() -> None:
    plan = _plan_for(Change("docs/ci.md"), Change("brand-new.toml"))

    assert (plan.backend, plan.web, plan.infra) == ("all", "all", True)


def test_the_web_alone_leaves_the_backend_out() -> None:
    plan = _plan_for(Change("frontend/src/main.tsx"))

    assert (plan.backend, plan.web) == ("none", "all")


def test_the_contract_checks_both_halves() -> None:
    plan = _plan_for(Change("docs/openapi.json"))

    assert (plan.backend, plan.web) == ("static", "all")


def test_a_script_no_test_imports_runs_only_the_static_checks() -> None:
    plan = _plan_for(Change("scripts/smoke.py"))

    assert (plan.backend, plan.backend_tests) == ("static", [])


def test_a_module_runs_its_tests_and_the_guardians_but_not_the_rest() -> None:
    handler = f"{SRC}/contexts/alerts/presentation/awslambda/alerts_handler.py"
    plan = _plan_for(Change(handler))

    assert plan.backend == "some"
    assert set(select_tests.GUARDIANS) <= set(plan.backend_tests)
    assert "tests/unit/merchant/domain/test_merchant.py" not in plan.backend_tests


@pytest.mark.parametrize("change", ["module", "helper"])
def test_a_deleted_module_runs_the_whole_backend(change: str) -> None:
    path = f"{SRC}/gone.py" if change == "module" else "tests/unit/helper.py"

    assert _plan_for(Change(path, deleted=True)).backend == "all"


def test_a_deleted_test_is_not_asked_to_run() -> None:
    plan = _plan_for(Change("tests/unit/test_gone.py", deleted=True))

    assert (plan.backend, plan.backend_tests) == ("static", [])


def test_a_push_with_any_code_runs_both_halves_whole() -> None:
    plan = _plan_for(Change("frontend/src/main.tsx"), full=True)

    assert (plan.backend, plan.backend_tests, plan.web) == ("all", ["tests"], "all")


@pytest.mark.parametrize(
    ("path", "expected"),
    [
        ("uv.lock", (True, False)),
        ("frontend/package-lock.json", (False, True)),
        ("pyproject.toml", (False, False)),
    ],
)
def test_only_a_lockfile_asks_for_an_audit(
    path: str, expected: tuple[bool, bool]
) -> None:
    plan = _plan_for(Change(path))

    assert (plan.python_deps, plan.web_deps) == expected


# --- the graph, on a repository small enough to read ------------------------


@pytest.mark.parametrize(
    "source",
    [
        "from personal_finance.a import thing",
        "from personal_finance import a",
        "import personal_finance.a",
        "def later():\n    from personal_finance.a import thing",
        "from typing import TYPE_CHECKING\n"
        "if TYPE_CHECKING:\n    from personal_finance.a import thing",
        "from personal_finance.b import other",
        "name = 'personal_finance.a.thing'",
    ],
)
def test_a_test_is_found_however_it_reaches_the_module(
    tmp_path: pathlib.Path, source: str
) -> None:
    _write(
        tmp_path,
        {
            f"{SRC}/__init__.py": "",
            f"{SRC}/a.py": "thing = 1",
            f"{SRC}/b.py": "from .a import thing\nother = thing",
            "tests/unit/test_one.py": source,
            "tests/unit/test_other.py": "",
        },
    )

    reached = Graph(tmp_path).tests_reaching([f"{SRC}/a.py"])

    assert reached == {"tests/unit/test_one.py"}


def test_a_document_runs_the_test_that_reads_it(tmp_path: pathlib.Path) -> None:
    _write(
        tmp_path,
        {
            "docs/rates.csv": "",
            "tests/unit/test_one.py": "FILE = ROOT / 'docs' / 'rates.csv'",
            "tests/unit/test_other.py": "",
        },
    )

    plan = make_plan([Change("docs/rates.csv")], tmp_path)

    assert plan.backend_tests == ["tests/unit/test_one.py"]


def test_a_package_reaches_whoever_imports_below_it(tmp_path: pathlib.Path) -> None:
    _write(
        tmp_path,
        {
            f"{SRC}/__init__.py": "",
            f"{SRC}/deep/__init__.py": "",
            f"{SRC}/deep/a.py": "",
            "tests/unit/test_one.py": "import personal_finance.deep.a",
        },
    )

    reached = Graph(tmp_path).tests_reaching([f"{SRC}/deep/__init__.py"])

    assert reached == {"tests/unit/test_one.py"}


def test_a_conftest_reaches_only_the_tests_below_it(tmp_path: pathlib.Path) -> None:
    _write(
        tmp_path,
        {
            f"{SRC}/a.py": "",
            "tests/integration/conftest.py": "import personal_finance.a",
            "tests/integration/x/test_in.py": "",
            "tests/unit/test_out.py": "",
        },
    )

    reached = Graph(tmp_path).tests_reaching([f"{SRC}/a.py"])

    assert reached == {"tests/integration/x/test_in.py"}


def test_an_event_reaches_the_context_that_subscribes_to_it(
    tmp_path: pathlib.Path,
) -> None:
    events = f"{SRC}/contexts/ingestion/application/integration_events.py"
    _write(
        tmp_path,
        {
            events: "SOURCE = 'finflow.ingestion'",
            f"{SRC}/contexts/alerts/inbound.py": "FROM = 'finflow.ingestion'",
            f"{SRC}/contexts/merchant/inbound.py": "FROM = 'finflow.financial'",
            "tests/unit/test_alerts.py": (
                "import personal_finance.contexts.alerts.inbound"
            ),
            "tests/unit/test_merchant.py": (
                "import personal_finance.contexts.merchant.inbound"
            ),
        },
    )

    assert Graph(tmp_path).tests_reaching([events]) == {"tests/unit/test_alerts.py"}


def test_code_that_does_not_parse_runs_everything(tmp_path: pathlib.Path) -> None:
    _write(tmp_path, {f"{SRC}/broken.py": "def ("})

    plan = make_plan([Change(f"{SRC}/broken.py")], tmp_path)

    assert (plan.backend, plan.web) == ("all", "all")


# --- the runner, against a real repository ----------------------------------


@pytest.fixture
def repo(tmp_path: pathlib.Path) -> pathlib.Path:
    (tmp_path / "scripts").mkdir()
    for name in ("select_tests.py", "check-changed.sh"):
        shutil.copy(ROOT / "scripts" / name, tmp_path / "scripts" / name)
    _write(
        tmp_path,
        {
            "docs/a.md": "",
            f"{SRC}/a.py": "",
            "tests/unit/test_a.py": "import personal_finance.a",
        },
    )
    _git(tmp_path, "init", "-q", "-b", "master")
    _commit(tmp_path)
    return tmp_path


def _git(repo: pathlib.Path, *args: str) -> None:
    identity = ("-c", "user.name=t", "-c", "user.email=t@example.com")
    subprocess.run(("git", *identity, *args), cwd=repo, check=True)


def _commit(repo: pathlib.Path) -> None:
    _git(repo, "add", "-A")
    _git(repo, "-c", "core.hooksPath=/dev/null", "commit", "-qm", "x")


def _plan(repo: pathlib.Path, base: str) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        ("scripts/check-changed.sh", base, "--plan"),
        cwd=repo,
        capture_output=True,
        text=True,
        check=False,
    )


def test_committed_edited_and_untracked_files_all_count(repo: pathlib.Path) -> None:
    _git(repo, "checkout", "-qb", "work")
    _write(repo, {"docs/a.md": "more"})
    _commit(repo)
    assert "code=false" in _plan(repo, "master").stdout

    _write(repo, {f"{SRC}/a.py": "x = 1"})
    assert "tests/unit/test_a.py" in _plan(repo, "master").stdout

    _write(repo, {"with space.xyz": ""})
    assert "backend=all" in _plan(repo, "master").stdout


def test_a_renamed_module_runs_the_whole_backend(repo: pathlib.Path) -> None:
    _git(repo, "mv", f"{SRC}/a.py", f"{SRC}/b.py")

    assert "backend=all" in _plan(repo, "master").stdout


def test_auto_looks_only_at_what_the_remote_lacks(repo: pathlib.Path) -> None:
    _git(repo, "branch", "remote-dev")
    _git(repo, "checkout", "-qb", "dev")
    _git(repo, "branch", "-q", "--set-upstream-to=remote-dev")
    _write(repo, {f"{SRC}/a.py": "x = 1"})
    _commit(repo)
    assert "backend=some" in _plan(repo, "auto").stdout

    # Pushed: the same code is no longer this push's to prove.
    _git(repo, "branch", "-qf", "remote-dev", "dev")
    _write(repo, {"docs/a.md": "more"})
    _commit(repo)

    assert "code=false" in _plan(repo, "auto").stdout
    assert "backend=some" in _plan(repo, "master").stdout


@pytest.mark.parametrize("base", ["", "no-such-branch", "0" * 40])
def test_without_a_usable_base_everything_runs(repo: pathlib.Path, base: str) -> None:
    result = _plan(repo, base)

    assert result.returncode == 0
    assert "backend=all" in result.stdout
    assert "web=all" in result.stdout


def test_a_selector_that_crashes_fails_the_run(repo: pathlib.Path) -> None:
    (repo / "scripts" / "select_tests.py").write_text("raise SystemExit(3)")

    result = subprocess.run(
        ("scripts/check-changed.sh", "master"), cwd=repo, check=False
    )

    assert result.returncode != 0
