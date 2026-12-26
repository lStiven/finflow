"""Decide what a change has to prove: the one source for `check-changed` and CI.

    python3 scripts/select_tests.py plan <base-commit> [--full]
    python3 scripts/select_tests.py files <path>...

`plan` compares the working tree (untracked files included) against a commit and
prints shell assignments for `eval`. An empty base means nothing to compare
against, so everything runs. `--full` runs both halves whole as soon as either
one changed: a push deploys them together. `files` prints the tests the given
paths reach, one per line.

Tests are chosen through a graph of files, not of bounded contexts: every
router imports `identity`, so by context almost any change reaches almost every
test. The graph is read from the code on each run and never written down.

Every doubt resolves towards running more. Standard library only: CI calls this
before installing anything.
"""

from __future__ import annotations

import argparse
import ast
from collections import defaultdict
from collections.abc import Iterable
import dataclasses
from enum import Enum, auto
import pathlib
import re
import shlex
import subprocess
import sys


ROOT = pathlib.Path(__file__).resolve().parent.parent


class Rule(Enum):
    NOTHING = auto()  # no check reads it
    CONTRACT = auto()  # the seam: the web compiles against it
    INFRA = auto()  # the template check, plus the guardians
    WEB = auto()
    TOOLING = auto()  # how checks are run, not what the application does
    ALL_BACKEND = auto()
    INTEGRATION = auto()
    GRAPH = auto()  # whatever tests reach it
    STATIC = auto()  # scripts no test imports


# First match wins. A file no rule names runs everything, and
# `test_every_tracked_file_has_a_rule` asks for the rule.
RULES: tuple[tuple[str, Rule], ...] = (
    (r"docs/openapi\.json", Rule.CONTRACT),
    (r".*\.md|docs/.*|\.claude/.*|\.impeccable/.*", Rule.NOTHING),
    (r"\.gitignore|\.devcontainer/.*", Rule.NOTHING),
    (r"infra/.*", Rule.INFRA),
    (r"frontend/.*", Rule.WEB),
    (r"justfile|\.github/.*|\.githooks/.*", Rule.TOOLING),
    (r"scripts/(select_tests\.py|check-changed\.sh)", Rule.TOOLING),
    (r"pyproject\.toml|uv\.lock|\.python-version", Rule.ALL_BACKEND),
    (r"Dockerfile|\.dockerignore|\.env(\..+)?\.example", Rule.ALL_BACKEND),
    (r"tests/conftest\.py", Rule.ALL_BACKEND),
    (r"tests/integration/conftest\.py", Rule.INTEGRATION),
    (r"(src|tests)/.*\.py", Rule.GRAPH),
    (r"scripts/.*", Rule.STATIC),
)

# Run with any change to the application, whatever the graph says: they prove
# the wiring between modules rather than one module.
OWN_TEST = "tests/unit/scripts/test_select_tests.py"
GUARDIANS = (
    "tests/unit/api/test_app_wiring.py",
    OWN_TEST,
    "tests/unit/shared/infrastructure/"
    "test_deployed_entrypoints_need_no_dev_dependencies.py",
    "tests/integration/shared/test_integration_events_flow.py",
    "tests/integration/shared/test_lambda_handlers_flow.py",
    "tests/integration/shared/test_table_provisioning.py",
)

# The lockfiles alone: they are what the audits read, and a dependency cannot
# change without them. The manifests also hold unrelated configuration.
PYTHON_LOCK = "uv.lock"
WEB_LOCK = "frontend/package-lock.json"


def rule_for(path: str) -> Rule | None:
    for pattern, rule in RULES:
        if re.fullmatch(pattern, path):
            return rule
    return None


def is_test(path: str) -> bool:
    name = path.rsplit("/", 1)[-1]
    return path.startswith("tests/") and name.startswith("test_")


@dataclasses.dataclass(frozen=True)
class Change:
    path: str
    deleted: bool = False


@dataclasses.dataclass
class Plan:
    backend: str = "none"  # none | static | some | all
    backend_tests: list[str] = dataclasses.field(default_factory=list[str])
    web: str = "none"  # none | all
    infra: bool = False
    python_deps: bool = False
    web_deps: bool = False
    reason: str = ""

    @property
    def code(self) -> bool:
        return self.backend != "none" or self.web != "none"

    def run_everything(self, reason: str) -> None:
        self.run_whole_backend()
        self.web = "all"
        self.reason = reason

    def run_whole_backend(self) -> None:
        self.backend, self.backend_tests, self.infra = "all", ["tests"], True

    def shell(self) -> str:
        def flag(value: bool) -> str:
            return "true" if value else "false"

        if not self.code:
            summary = "sin código afectado"
        else:
            counted = f" ({len(self.backend_tests)} archivos de pruebas)"
            summary = (
                f"backend={self.backend}{counted if self.backend == 'some' else ''}"
                f" web={self.web}"
            )
        if self.reason:
            summary += f" — {self.reason}"

        return "\n".join(
            (
                f"backend={self.backend}",
                f"backend_tests=({shlex.join(self.backend_tests)})",
                f"web={self.web}",
                f"infra={flag(self.infra)}",
                f"python_deps={flag(self.python_deps)}",
                f"web_deps={flag(self.web_deps)}",
                f"code={flag(self.code)}",
                f"summary={shlex.quote(summary)}",
            )
        )


class Graph:
    """Which Python files each Python file depends on, read from the source."""

    def __init__(self, root: pathlib.Path) -> None:
        self.modules: dict[str, str] = {}
        self.files: list[str] = []
        self._used_by: dict[str, set[str]] = defaultdict(set)
        self._literals: dict[str, set[str]] = {}

        for top in ("src", "tests"):
            for file in sorted((root / top).rglob("*.py")):
                path = file.relative_to(root).as_posix()
                self.files.append(path)
                self.modules[self._module_name(path)] = path

        for path in self.files:
            tree = ast.parse((root / path).read_text(encoding="utf-8"), path)
            self._read(path, tree)
        self._link_conftests()

    @staticmethod
    def _module_name(path: str) -> str:
        parts = path.removesuffix(".py").split("/")
        if parts[0] == "src":
            parts = parts[1:]
        if parts[-1] == "__init__":
            parts = parts[:-1]
        return ".".join(parts)

    def _read(self, path: str, tree: ast.Module) -> None:
        literals: set[str] = set()
        package = self._module_name(path).split(".")
        if not path.endswith("/__init__.py"):
            package = package[:-1]

        # The whole tree, so an import inside a function or under
        # `TYPE_CHECKING` counts like any other.
        for node in ast.walk(tree):
            if isinstance(node, ast.Import):
                for alias in node.names:
                    self._depend(path, alias.name)
            elif isinstance(node, ast.ImportFrom):
                base = node.module or ""
                if node.level:
                    above = package[: len(package) - node.level + 1]
                    base = ".".join([*above, *([base] if base else [])])
                for alias in node.names:
                    self._depend(path, f"{base}.{alias.name}")
            elif isinstance(node, ast.Constant) and isinstance(node.value, str):
                literals.add(node.value)
                # `importlib.import_module("...")` and `monkeypatch.setattr("...")`
                # name a module without importing it.
                if node.value.startswith("personal_finance."):
                    self._depend(path, node.value)
        self._literals[path] = literals

    def _depend(self, path: str, dotted: str) -> None:
        # The longest prefix that is a module, and every package above it:
        # importing `a.b.c` runs `a/__init__.py` and `a/b/__init__.py` too.
        parts = dotted.split(".")
        for length in range(len(parts), 0, -1):
            target = self.modules.get(".".join(parts[:length]))
            if target is not None and target != path:
                self._used_by[target].add(path)

    def _link_conftests(self) -> None:
        for conftest in self.files:
            if conftest.endswith("/conftest.py"):
                folder = conftest.removesuffix("conftest.py")
                for path in self.files:
                    if path.startswith(folder) and path != conftest:
                        self._used_by[conftest].add(path)

    def subscribers_of(self, path: str) -> set[str]:
        """Files that name the event source `path` publishes under.

        Contexts meet over EventBridge without importing each other; the
        `finflow.<context>` source is the only trace of it in the code.
        """
        if not path.endswith("/application/integration_events.py"):
            return set()
        sources = {
            text
            for text in self._literals.get(path, set())
            if re.fullmatch(r"finflow\.\w+", text)
        }
        return {
            other
            for other, literals in self._literals.items()
            if other != path and literals & sources
        }

    def readers_of(self, path: str) -> set[str]:
        """Tests that name a file which is not Python, by path or by name.

        The selector's own test names paths as examples, not to read them.
        """
        names = {path, path.rsplit("/", 1)[-1]}
        return {
            test
            for test, literals in self._literals.items()
            if is_test(test) and test != OWN_TEST and literals & names
        }

    def tests_reaching(self, changed: Iterable[str]) -> set[str]:
        pending = list(changed)
        for path in list(pending):
            pending.extend(self.subscribers_of(path))
        seen: set[str] = set()
        while pending:
            path = pending.pop()
            if path not in seen:
                seen.add(path)
                pending.extend(self._used_by.get(path, ()))
        return {path for path in seen if is_test(path)}


def make_plan(
    changes: list[Change],
    root: pathlib.Path = ROOT,
    *,
    full: bool = False,
    graph: Graph | None = None,
) -> Plan:
    plan = Plan()
    paths = {change.path for change in changes}
    plan.python_deps = PYTHON_LOCK in paths
    plan.web_deps = WEB_LOCK in paths
    if not changes:
        return plan

    try:
        graph = graph or Graph(root)
    except (SyntaxError, UnicodeDecodeError) as error:
        plan.run_everything(f"no se pudo leer el código: {error}")
        return plan

    tests: set[str] = set()
    reached: set[str] = set()
    whole_backend = ""

    for change in changes:
        path = change.path
        rule = rule_for(path)
        if rule is None:
            plan.run_everything(f"archivo sin regla: {path}")
            return plan

        if not path.endswith(".py"):
            tests |= graph.readers_of(path)
        if rule is Rule.NOTHING:
            continue
        if rule in (Rule.WEB, Rule.CONTRACT, Rule.TOOLING):
            plan.web = "all"
        if rule is Rule.WEB:
            continue

        if plan.backend == "none":
            plan.backend = "static"
        if rule is Rule.ALL_BACKEND:
            whole_backend = f"cambió {path}"
        elif rule is Rule.INFRA:
            plan.infra = True
            tests |= set(GUARDIANS)
        elif rule is Rule.TOOLING:
            # The cheap checks of both halves exercise the recipes; no test of
            # the application can tell. A push proves everything in CI anyway.
            tests.add(OWN_TEST)
        elif rule is Rule.STATIC:
            plan.infra = plan.infra or path == "scripts/check_template.py"
        elif rule is Rule.INTEGRATION:
            tests |= {
                test
                for test in graph.files
                if is_test(test) and test.startswith("tests/integration/")
            }
        elif rule is Rule.GRAPH:
            if change.deleted:
                # What used to import it is no longer readable from this tree.
                if not is_test(path):
                    whole_backend = f"se borró {path}"
                continue
            reached.add(path)
            if path.startswith("src/"):
                tests |= set(GUARDIANS)

    tests |= graph.tests_reaching(reached)
    if whole_backend:
        plan.run_whole_backend()
        plan.reason = whole_backend
    elif tests:
        plan.backend, plan.backend_tests = "some", sorted(tests)
        plan.infra = True

    if full and plan.code:
        plan.run_everything("push: las dos mitades se despliegan juntas")
    return plan


def _git(*args: str) -> str:
    return subprocess.run(
        ("git", *args), cwd=ROOT, check=True, capture_output=True, text=True
    ).stdout


def changes_since(base: str) -> list[Change]:
    # Without rename detection a move is a deletion plus an addition, which is
    # what it is to whoever imported the old name.
    fields = _git("diff", "--name-status", "--no-renames", "-z", base).split("\0")
    changes = [
        Change(path, deleted=status == "D")
        for status, path in zip(fields[::2], fields[1::2], strict=False)
    ]
    untracked = _git("ls-files", "--others", "--exclude-standard", "-z")
    changes.extend(Change(path) for path in untracked.split("\0") if path)
    return changes


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Select what a change must prove.")
    commands = parser.add_subparsers(dest="command", required=True)
    plan_args = commands.add_parser("plan")
    plan_args.add_argument("base")
    plan_args.add_argument("--full", action="store_true")
    files_args = commands.add_parser("files")
    files_args.add_argument("paths", nargs="+")
    args = parser.parse_args(argv)

    if args.command == "files":
        changes = [Change(p, deleted=not (ROOT / p).exists()) for p in args.paths]
        for test in make_plan(changes).backend_tests:
            print(test)
        return 0

    if not args.base:
        plan = Plan()
        plan.run_everything("sin base con la que comparar")
    else:
        plan = make_plan(changes_since(args.base), full=args.full)
    print(plan.shell())
    return 0


if __name__ == "__main__":
    sys.exit(main())
