"""Tests for affected.py (ADR 0148). Run: python3 -m unittest discover -s .github/scripts"""

import json
import tempfile
import unittest
from pathlib import Path

import affected

REPO = Path(__file__).resolve().parents[2]

GRAPH = """
[global]
run_everything = ["mise.toml", ".github/ci-graph.toml", ".github/scripts/*"]
pnpm_lockfile = "pnpm-lock.yaml"
openapi_source = "apps/api"

[nodes."apps/api"]
postgres = true
shards = 2

[nodes."apps/kt-app"]
depends_on = ["packages/kt-client"]

[nodes."packages/kt-client"]
generated_from = ["apps/api"]

[nodes."packages/ts-client"]
generated_from = ["apps/api"]

[suites.web-e2e]
node = "apps/web"
depends_on = ["apps/api"]
"""


def write(root: Path, rel: str, text: str = "") -> None:
    path = root / rel
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")


def js(root: Path, node: str, name: str, deps: dict[str, str] | None = None, check_schema: bool = False) -> None:
    write(root, f"{node}/package.json", json.dumps({"name": name, "dependencies": deps or {}}))
    write(root, f"{node}/mise.toml", "[tasks.check-schema]\nrun = 'true'\n" if check_schema else "")


def make_repo(graph: str = GRAPH) -> Path:
    root = Path(tempfile.mkdtemp())
    write(root, ".github/ci-graph.toml", graph)
    write(root, "apps/api/pyproject.toml", "[project]\nname='api'\n")
    write(root, "apps/api/mise.toml")
    js(root, "packages/ts-client", "@x/ts-client", check_schema=True)
    js(root, "packages/ui", "@x/ui")
    js(root, "apps/web", "@x/web", {"@x/ts-client": "workspace:*", "@x/ui": "workspace:*"})
    js(root, "apps/bot", "@x/bot", {"@x/ts-client": "workspace:*"})
    write(root, "apps/kt-app/mise.toml")
    write(root, "packages/kt-client/mise.toml", "[tasks.check-schema]\nrun = 'true'\n")
    # a python node with a uv path source onto another python node
    write(root, "packages/py-lib/pyproject.toml", "[project]\nname='py-lib'\n")
    write(root, "packages/py-lib/mise.toml")
    write(root, "apps/tool/pyproject.toml", "[project]\nname='tool'\n[tool.uv.sources]\npy-lib = { path = '../../packages/py-lib' }\n")
    write(root, "apps/tool/mise.toml")
    return root


def run(root: Path, *changed: str, everything: bool = False) -> affected.Result:
    return affected.affected(affected.load_graph(root), list(changed), everything=everything)


class Propagation(unittest.TestCase):
    def setUp(self) -> None:
        self.root = make_repo()

    def test_an_app_only_reaches_itself(self) -> None:
        self.assertEqual(run(self.root, "apps/bot/src/a.ts").tests, {"apps/bot"})

    def test_a_change_never_reaches_what_it_depends_on(self) -> None:
        result = run(self.root, "apps/web/src/a.ts")
        self.assertEqual(result.tests, {"apps/web"})
        self.assertNotIn("apps/api", result.tests)
        self.assertNotIn("packages/ts-client", result.tests)

    def test_a_package_reaches_every_dependent_app(self) -> None:
        self.assertEqual(
            run(self.root, "packages/ts-client/src/a.ts").tests,
            {"packages/ts-client", "apps/web", "apps/bot"},
        )

    def test_reaches_transitive_dependents(self) -> None:
        write(self.root, "apps/web2/mise.toml")
        js(self.root, "apps/web2", "@x/web2", {"@x/web": "workspace:*"})
        self.assertIn("apps/web2", run(self.root, "packages/ui/a.ts").tests)

    def test_uv_path_source_is_an_edge(self) -> None:
        self.assertEqual(run(self.root, "packages/py-lib/a.py").tests, {"packages/py-lib", "apps/tool"})
        self.assertEqual(run(self.root, "apps/tool/a.py").tests, {"apps/tool"})

    def test_docs_and_other_files_run_nothing(self) -> None:
        result = run(self.root, "docs/adr/0001.md", "README.md", ".github/workflows/docs.yml")
        self.assertEqual((result.tests, result.drift, result.suites, result.openapi_diff), (set(), set(), set(), False))


class ApiChanges(unittest.TestCase):
    def setUp(self) -> None:
        self.root = make_repo()
        self.result = run(self.root, "apps/api/src/a.py")

    def test_api_tests_and_openapi_diff_run(self) -> None:
        self.assertIn("apps/api", self.result.tests)
        self.assertTrue(self.result.openapi_diff)

    def test_generated_clients_are_drift_checked_but_not_tested(self) -> None:
        self.assertEqual(self.result.drift, {"packages/ts-client", "packages/kt-client"})
        self.assertNotIn("packages/ts-client", self.result.tests)
        self.assertNotIn("apps/web", self.result.tests)
        self.assertNotIn("apps/kt-app", self.result.tests)

    def test_a_suite_runs_against_the_api(self) -> None:
        self.assertEqual(self.result.suites, {"web-e2e"})

    def test_a_regenerated_client_reaches_its_consumers(self) -> None:
        result = run(self.root, "apps/api/src/a.py", "packages/ts-client/src/schema.d.ts")
        self.assertTrue({"apps/web", "apps/bot"} <= result.tests)

    def test_the_suite_also_runs_for_its_own_node(self) -> None:
        self.assertEqual(run(self.root, "apps/web/src/a.ts").suites, {"web-e2e"})
        self.assertEqual(run(self.root, "apps/bot/src/a.ts").suites, set())


class Everything(unittest.TestCase):
    def setUp(self) -> None:
        self.root = make_repo()

    def test_shared_files_run_every_node(self) -> None:
        graph = affected.load_graph(self.root)
        for path in ("mise.toml", ".github/ci-graph.toml", ".github/scripts/affected.py"):
            result = run(self.root, path)
            self.assertEqual(result.tests, set(graph.nodes), path)
            self.assertTrue(result.everything)

    def test_a_nodes_own_mise_toml_is_not_shared(self) -> None:
        self.assertEqual(run(self.root, "apps/bot/mise.toml").tests, {"apps/bot"})

    def test_push_marks_everything(self) -> None:
        result = run(self.root, everything=True)
        self.assertEqual(result.tests, set(affected.load_graph(self.root).nodes))

    def test_the_lockfile_runs_every_pnpm_node_only(self) -> None:
        result = run(self.root, "pnpm-lock.yaml")
        self.assertEqual(result.tests, {"packages/ts-client", "packages/ui", "apps/web", "apps/bot"})


class Registration(unittest.TestCase):
    def test_an_unreadable_node_must_be_declared(self) -> None:
        root = make_repo()
        write(root, "apps/mobile/mise.toml")
        with self.assertRaises(affected.GraphError) as caught:
            affected.load_graph(root)
        self.assertIn("apps/mobile", str(caught.exception))
        self.assertIn("ci-graph.toml", str(caught.exception))

    def test_declaring_it_fixes_that(self) -> None:
        root = make_repo(GRAPH + '\n[nodes."apps/mobile"]\ndepends_on = ["packages/kt-client"]\n')
        write(root, "apps/mobile/mise.toml")
        self.assertIn("apps/mobile", run(root, "packages/kt-client/a.kt").tests)

    def test_a_declared_node_that_does_not_exist_fails(self) -> None:
        with self.assertRaises(affected.GraphError):
            affected.load_graph(make_repo(GRAPH + '\n[nodes."apps/ghost"]\n'))

    def test_an_edge_to_an_unknown_node_fails(self) -> None:
        with self.assertRaises(affected.GraphError):
            affected.load_graph(make_repo(GRAPH.replace('["packages/kt-client"]', '["packages/nope"]')))

    def test_a_node_needs_a_mise_toml_to_exist(self) -> None:
        root = make_repo()
        write(root, "apps/not-an-app/README.md")
        self.assertNotIn("apps/not-an-app", affected.load_graph(root).nodes)


class Matrices(unittest.TestCase):
    def test_outputs_are_json_with_the_postgres_flag(self) -> None:
        root = make_repo()
        graph = affected.load_graph(root)
        out = affected.matrices(graph, affected.affected(graph, ["apps/api/a.py"]))
        self.assertIn(
            {"app": "apps/api", "apps": "apps/api", "label": "apps/api 1/2", "shard": "1/2", "postgres": True, "lint_only": False}, json.loads(out["test_matrix"])
        )
        self.assertIn({"app": "apps/bot", "apps": "apps/bot", "label": "apps/bot", "shard": "", "postgres": False, "lint_only": False}, json.loads(affected.matrices(graph, affected.affected(graph, ["apps/bot/a.ts"]))["test_matrix"]))
        self.assertEqual(out["openapi_diff"], "true")
        self.assertEqual(json.loads(out["suites"]), ["web-e2e"])

    def test_nothing_affected_gives_empty_matrices(self) -> None:
        graph = affected.load_graph(make_repo())
        out = affected.matrices(graph, affected.affected(graph, ["docs/a.md"]))
        self.assertEqual((out["test_matrix"], out["drift_matrix"], out["suites"]), ("[]", "[]", "[]"))


class Batches(unittest.TestCase):
    """Nodes with the same `batch` share one runner; only the affected ones are in it."""

    def setUp(self) -> None:
        self.graph = affected.load_graph(
            make_repo(GRAPH + '\n[nodes."apps/bot"]\nbatch = "web"\n\n[nodes."apps/web"]\nbatch = "web"\n')
        )

    def legs(self, *changed: str) -> list[dict]:
        return json.loads(affected.matrices(self.graph, affected.affected(self.graph, list(changed)))["test_matrix"])

    def test_the_affected_nodes_of_a_batch_are_one_leg(self) -> None:
        self.assertEqual(
            self.legs("packages/ts-client/a.ts"),
            [
                {"app": "packages/ts-client", "apps": "packages/ts-client", "label": "packages/ts-client", "shard": "", "postgres": False, "lint_only": False},
                {"app": "", "apps": "apps/bot apps/web", "label": "batch web", "shard": "", "postgres": False, "lint_only": False},
            ],
        )

    def test_a_batch_holds_only_what_is_affected(self) -> None:
        self.assertEqual([leg["apps"] for leg in self.legs("apps/bot/a.ts")], ["apps/bot"])

    def test_a_batch_nothing_in_is_affected_is_no_leg(self) -> None:
        self.assertEqual([leg["label"] for leg in self.legs("packages/py-lib/a.py")], ["apps/tool", "packages/py-lib"])

    def test_a_node_that_needs_postgres_or_is_sharded_cannot_be_batched(self) -> None:
        for setting in ("postgres = true", "shards = 2"):
            with self.assertRaises(affected.GraphError):
                affected.load_graph(make_repo(GRAPH + f'\n[nodes."apps/tool"]\nbatch = "x"\n{setting}\n'))


class Reads(unittest.TestCase):
    """A node whose tests read other nodes' files runs when they change, and nothing follows from it."""

    def setUp(self) -> None:
        self.graph = affected.load_graph(
            make_repo(GRAPH + '\n[nodes."apps/tool"]\nreads = ["apps/*.css", "packages/ui/*"]\n')
        )

    def run_for(self, *changed: str) -> affected.Result:
        return affected.affected(self.graph, list(changed))

    def test_a_change_to_what_it_reads_runs_its_tests(self) -> None:
        result = self.run_for("apps/web/src/styles/a.css")
        self.assertIn("apps/tool", result.tests)
        self.assertIn("apps/web", result.tests)
        self.assertIn("is read by its tests", result.reasons["apps/tool"])

    def test_it_is_not_a_dependency(self) -> None:
        graph = affected.load_graph(
            make_repo(GRAPH + '\n[nodes."apps/tool"]\nreads = ["apps/*.css"]\n[suites.tool-e2e]\nnode = "apps/tool"\n')
        )
        result = affected.affected(graph, ["apps/web/src/a.css"])
        self.assertIn("apps/tool", result.tests)
        self.assertNotIn("tool-e2e", result.suites)

    def test_something_else_does_not_run_it(self) -> None:
        self.assertNotIn("apps/tool", self.run_for("apps/web/src/a.ts").tests)
        self.assertNotIn("apps/tool", self.run_for("docs/a.md").tests)


class Release(unittest.TestCase):
    """The pull request release-please keeps open: a lint of the nodes, no tests, suites or database."""

    def test_it_lints_every_node_once_and_runs_nothing_else(self) -> None:
        graph = affected.load_graph(
            make_repo(GRAPH + '\n[nodes."apps/bot"]\nbatch = "web"\n[nodes."apps/web"]\nbatch = "web"\n')
        )
        out =affected.matrices(graph, affected.release_result(graph), lint_only=True)
        legs = json.loads(out["test_matrix"])
        self.assertTrue(all(leg["lint_only"] for leg in legs))
        self.assertEqual([(leg["label"], leg["shard"], leg["postgres"]) for leg in legs if leg["label"].startswith("apps/api")],
                         [("apps/api", "", False)])  # not twice, and without a database
        self.assertIn("apps/bot apps/web", [leg["apps"] for leg in legs])
        self.assertEqual((out["drift_matrix"], out["suites"], out["openapi_diff"]), ("[]", "[]", "false"))

    def test_a_node_can_leave_it_out(self) -> None:
        graph = affected.load_graph(make_repo(GRAPH + '\n[nodes."apps/tool"]\nrelease_lint = false\n'))
        self.assertNotIn("apps/tool", affected.release_result(graph).tests)
        self.assertIn("apps/bot", affected.release_result(graph).tests)


class ThisRepository(unittest.TestCase):
    """The real graph loads, and the behavior ADR 0148 promises holds on it."""

    def setUp(self) -> None:
        self.graph = affected.load_graph(REPO)

    def test_every_node_is_placed(self) -> None:
        self.assertEqual(set(self.graph.nodes), set(affected.discover_nodes(REPO)))

    def test_a_loot_bot_change_runs_loot_bot_and_the_legal_scans(self) -> None:
        self.assertEqual(
            affected.affected(self.graph, ["apps/loot-bot/src/x.ts"]).tests, {"apps/loot-bot", "apps/legal"}
        )

    def test_api_client_reaches_the_apps(self) -> None:
        tests = affected.affected(self.graph, ["packages/api-client/src/index.ts"]).tests
        self.assertEqual(
            tests,
            {"packages/api-client", "apps/loot-bot", "apps/inventory-web", "apps/account-hub", "apps/bench", "apps/beings", "apps/calendars", "apps/sessions", "apps/maps", "apps/social", "apps/writing", "packages/stat-values", "packages/information-editor", "packages/period-picker", "packages/entity-parts", "packages/web-auth", "apps/legal"},
        )

    def test_an_api_change_does_not_retest_the_typescript_apps(self) -> None:
        result = affected.affected(self.graph, ["apps/api/src/lorenzo_api/main.py"])
        self.assertEqual(result.tests, {"apps/api"})
        self.assertEqual(result.drift, {"apps/cli", "packages/api-client", "apps/inventory-mobile", "apps/inventory-ios"})
        self.assertEqual(result.suites, {"inventory-web-e2e", "cli-e2e", "account-hub-real-api", "beings-e2e", "bench-e2e", "calendars-e2e", "sessions-e2e", "maps-e2e", "social-e2e", "writing-e2e"})
        self.assertTrue(result.openapi_diff)

    def test_a_css_change_in_any_app_runs_the_brands_class_test_and_nothing_downstream(self) -> None:
        for path in ("apps/inventory-web/src/styles/components.css", "apps/beings/src/styles/layout.css"):
            result = affected.affected(self.graph, [path])
            self.assertIn("apps/brand", result.tests, path)
            self.assertNotIn("packages/brand", result.tests, path)
            self.assertNotIn("brand-e2e", result.suites, path)

    def test_a_source_change_in_any_app_runs_the_legal_apps_scans(self) -> None:
        for path in ("apps/maps/src/lib/height.ts", "packages/app-shell/src/x.ts"):
            self.assertIn("apps/legal", affected.affected(self.graph, [path]).tests, path)
        # what no browser loads is not scanned
        for path in ("apps/api/src/lorenzo_api/main.py", "apps/inventory-mobile/app/src/Main.kt"):
            self.assertNotIn("apps/legal", affected.affected(self.graph, [path]).tests, path)

    def test_a_hub_change_runs_the_hubs_real_api_suite(self) -> None:
        result = affected.affected(self.graph, ["apps/account-hub/src/lib/shelf.ts"])
        self.assertEqual(result.tests, {"apps/account-hub", "apps/legal"})
        self.assertEqual(result.suites, {"account-hub-real-api"})

    def test_documentation_runs_nothing(self) -> None:
        self.assertEqual(affected.affected(self.graph, ["docs/adr/0148-dependency-aware-pr-ci.md"]).tests, set())

    def test_the_postgres_legs(self) -> None:
        self.assertEqual({n for n, v in self.graph.nodes.items() if v.postgres}, {"apps/api", "apps/loot-bot"})

    def test_the_api_suite_is_four_legs_that_each_run_on_parallel_workers(self) -> None:
        self.assertEqual(self.graph.nodes["apps/api"].shards, 4)
        matrix = json.loads(affected.matrices(self.graph, affected.affected(self.graph, ["apps/api/a.py"]))["test_matrix"])
        self.assertEqual([(leg["app"], leg["shard"]) for leg in matrix], [("apps/api", f"{n}/4") for n in range(1, 5)])

    def test_a_push_to_main_runs_the_small_nodes_in_a_few_legs(self) -> None:
        everything = affected.affected(self.graph, [], everything=True)
        legs = json.loads(affected.matrices(self.graph, everything)["test_matrix"])
        batched = [leg for leg in legs if leg["label"].startswith("batch ")]
        alone = sorted(leg["label"] for leg in legs if not leg["label"].startswith("batch "))
        self.assertEqual(
            alone,
            ["apps/api 1/4", "apps/api 2/4", "apps/api 3/4", "apps/api 4/4", "apps/inventory-ios", "apps/inventory-mobile", "apps/loot-bot"],
        )
        self.assertEqual(len(batched), 4)
        # every other node is in exactly one batch
        in_batches = " ".join(leg["apps"] for leg in batched).split()
        self.assertEqual(sorted(in_batches), sorted(set(in_batches)))
        self.assertEqual(set(in_batches) | {"apps/api", "apps/inventory-mobile", "apps/inventory-ios", "apps/loot-bot"}, set(self.graph.nodes))
        for leg in batched:
            self.assertEqual((leg["shard"], leg["postgres"]), ("", False))

    def test_a_release_pull_request_lints_the_web_and_python_nodes_not_the_native_apps(self) -> None:
        result = affected.release_result(self.graph)
        self.assertNotIn("apps/inventory-mobile", result.tests)
        self.assertNotIn("apps/inventory-ios", result.tests)
        self.assertEqual(result.tests, {n for n in self.graph.nodes if n not in ("apps/inventory-mobile", "apps/inventory-ios")})

    def test_cli_unit_tests_do_not_run_for_an_api_change_but_its_e2e_does(self) -> None:
        result = affected.affected(self.graph, ["apps/api/a.py"])
        self.assertNotIn("apps/cli", result.tests)
        self.assertIn("cli-e2e", result.suites)
        self.assertEqual(affected.affected(self.graph, ["apps/cli/src/x.py"]).suites, {"cli-e2e"})

    def test_the_mobile_build_is_a_job_beside_the_mobile_tests(self) -> None:
        """Lint and tests (`test`) and the APK and bundle (`mobile-build`) are about 150 s each."""
        for change in ("apps/inventory-mobile/app/src/Main.kt", "apps/brand/fonts/x.woff2"):
            result = affected.affected(self.graph, [change])
            self.assertIn("apps/inventory-mobile", result.tests, change)
            self.assertIn("mobile-build", result.suites, change)
        api = affected.affected(self.graph, ["apps/api/a.py"])
        self.assertNotIn("apps/inventory-mobile", api.tests)
        self.assertNotIn("mobile-build", api.suites)
        self.assertIn("apps/inventory-mobile", api.drift)


if __name__ == "__main__":
    unittest.main()
