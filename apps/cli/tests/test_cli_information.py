"""`lorenzo information` (RFC 0029): the filters it sends and the writes it makes."""

from __future__ import annotations

import io
import json
from pathlib import Path

import httpx
from typer.testing import CliRunner

from lorenzo_cli.auth.store import CredentialsFile
from lorenzo_cli.main import Runtime, app

runner = CliRunner()
T = "11111111-1111-1111-1111-111111111111"
INFO = "22222222-2222-2222-2222-222222222222"
OTHER = "33333333-3333-3333-3333-333333333333"
MIRA = "44444444-4444-4444-4444-444444444444"
VERDICT = "55555555-5555-5555-5555-555555555555"
NOW = "2026-12-08T12:00:00Z"
ROW = {
    "id": INFO,
    "title": "The crown is cursed",
    "type": "note",
    "is_public": False,
    "order": 0,
    "updated_at": NOW,
    "payloads": [],
    "epistemic_kind": "Rumor",
}
TENANT = {
    "id": T,
    "slug": "vale",
    "name": "Vale",
    "description": "",
    "kind": "play",
    "published_at": None,
    "npcs_shared_with_gms": True,
    "weapon_stat_group_id": None,
    "ability_information_type": None,
    "created_by": None,
    "updated_by": None,
}


def api(seen: list[httpx.Request]) -> httpx.MockTransport:
    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        path, method = request.url.path, request.method
        if path == f"/tenants/{T}":
            return httpx.Response(200, json=TENANT)
        if path == f"/tenants/{T}/information":
            return httpx.Response(
                200, json={"items": [ROW], "total": 1, "page": 1, "size": 100, "pages": 1}
            )
        if path == f"/tenants/{T}/information/epistemic-kinds":
            return httpx.Response(200, json=[{"kind": "rumor", "count": 3}])
        if path == f"/tenants/{T}/information/{INFO}":
            return httpx.Response(200, json=ROW, headers={"ETag": 'W/"v1"'})
        if path == f"/tenants/{T}/information/{INFO}/knowers/{MIRA}":
            return httpx.Response(200, json=ROW)
        if path == f"/tenants/{T}/information/{INFO}/verdicts" and method == "POST":
            return httpx.Response(
                201,
                json={
                    "id": VERDICT,
                    "claim_information_id": INFO,
                    "evidence_information_id": OTHER,
                    "verdict": "refutes",
                    "supersedes_verdict_id": None,
                    "created_at": NOW,
                },
            )
        if path == f"/tenants/{T}/information/{INFO}/links":
            return httpx.Response(
                200,
                json={
                    "outcome": "refuted",
                    "verdicts_on_claim": [],
                    "verdicts_as_evidence": [],
                    "derived_from": [],
                    "retold_by": [],
                },
            )
        return httpx.Response(404, json={"title": "Not Found", "detail": path})

    return httpx.MockTransport(handler)


def runtime(tmp_path: Path, seen: list[httpx.Request]) -> Runtime:
    return Runtime(
        env={"LORENZO_API_URL": "https://api.example", "LORENZO_TOKEN": "tok"},
        stdin=io.StringIO(),
        store=CredentialsFile(tmp_path / "credentials.json"),
        transport=api(seen),
    )


def run(tmp_path: Path, *args: str) -> tuple[str, list[httpx.Request]]:
    seen: list[httpx.Request] = []
    result = runner.invoke(app, ["information", *args, "-t", T], obj=runtime(tmp_path, seen))
    assert result.exit_code == 0, result.output
    return result.output, seen


def test_list_sends_every_filter_the_api_takes(tmp_path: Path) -> None:
    output, seen = run(
        tmp_path,
        "list",
        "--kind",
        "rumor",
        "--kind",
        "Tavern Talk",
        "--outcome",
        "unresolved",
        "--known-by",
        MIRA,
        "--confidence-max",
        "30",
        "--mine",
    )
    params = seen[-1].url.params
    assert params.get_list("epistemic_kind") == ["rumor", "Tavern Talk"]
    assert params.get_list("outcome") == ["unresolved"]
    assert params["known_by"] == MIRA
    assert params["confidence_max"] == "30"
    assert "confidence_min" not in params
    assert params["authored_by"] == "me"
    assert "The crown is cursed" in output


def test_a_plain_list_sends_no_filter(tmp_path: Path) -> None:
    _, seen = run(tmp_path, "list")
    assert set(seen[-1].url.params) == {"page", "size"}


def test_a_confidence_without_a_knower_is_refused_before_any_request(tmp_path: Path) -> None:
    seen: list[httpx.Request] = []
    result = runner.invoke(
        app,
        ["information", "list", "-t", T, "--confidence-min", "50"],
        obj=runtime(tmp_path, seen),
    )
    assert result.exit_code != 0
    assert seen == []


def test_kinds_json(tmp_path: Path) -> None:
    output, _ = run(tmp_path, "kinds", "--json")
    assert json.loads(output)["kinds"] == [{"kind": "rumor", "count": 3}]


def test_set_kind_patches_only_the_kind_with_the_rows_version(tmp_path: Path) -> None:
    _, seen = run(tmp_path, "set-kind", INFO, "Prophecy", "--yes")
    patch = seen[-1]
    assert patch.method == "PATCH"
    assert patch.headers["if-match"] == 'W/"v1"'
    assert json.loads(patch.content) == {"epistemic_kind": "Prophecy"}
    _, seen = run(tmp_path, "set-kind", INFO, "--none", "--yes")
    assert json.loads(seen[-1].content) == {"epistemic_kind": None}


def test_knower_sends_a_confidence_clears_it_or_leaves_it(tmp_path: Path) -> None:
    _, seen = run(tmp_path, "knower", INFO, MIRA, "--confidence", "40", "--yes")
    assert json.loads(seen[-1].content) == {"confidence": 40}
    _, seen = run(tmp_path, "knower", INFO, MIRA, "--clear-confidence", "--yes")
    assert json.loads(seen[-1].content) == {"confidence": None}
    _, seen = run(tmp_path, "knower", INFO, MIRA, "--yes")
    assert seen[-1].content == b""


def test_verdict_and_links(tmp_path: Path) -> None:
    output, seen = run(tmp_path, "verdict", INFO, OTHER, "refutes", "--yes")
    assert json.loads(seen[-1].content) == {
        "evidence_information_id": OTHER,
        "verdict": "refutes",
    }
    assert VERDICT in output
    output, _ = run(tmp_path, "links", INFO)
    assert "outcome for you: refuted" in output
