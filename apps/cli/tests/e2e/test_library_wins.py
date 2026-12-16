"""The document wins, against the real API (ADR 0573): a world is applied, every field of it is edited
in the file and applied again, an edit made in the library since the plan is not lost, and `--keep`
leaves what the library says."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import httpx
import pytest

from e2e.helpers import make_tenant, run_cli
from e2e.stack import Stack
from lorenzo_cli.commands import library as library_command

WORLD = """
format = 2
name = "coast"

[[group]]
name = "marks"
role = "tags"

[[group]]
name = "traits"

[[stat]]
name = "haunted"
group = "marks"
type = "bool"

[[stat]]
name = "might"
group = "traits"
type = "int"

[[stat]]
name = "mood"
group = "traits"
type = "enum"
values = ["calm", "cross"]

[[entry]]
slug = "folk"
name = "Folk"
kinds = []

[[entry]]
slug = "mira"
name = "Mira"
kinds = ["being"]
parents = ["folk"]
stats = { might = 3, mood = "calm" }
description = '''
The harbour clerk.
Counts everything.
'''

[[entry]]
slug = "seal"
name = "Seal"
public = false

[[entry]]
slug = "sight"
name = "Sight"
kinds = ["feature", "fact"]
repeatable = false

[[entry]]
slug = "coast"
name = "Coast"
kinds = ["location", "map"]
map = { system = { format = "lorenzo.map-system/1", kind = "plane", extent = [0, 0, 1000, 800] } }

[[entry]]
slug = "port"
name = "Port"
kinds = ["location"]

[[entry]]
slug = "road"
name = "Road"
kinds = ["connection"]
connection = { end_a = "coast", end_b = "port" }

[[entry]]
slug = "fears"
name = "Fears"
kinds = ["relationship"]
relationship = { end_a = "mira", end_b = "port" }

[[entry]]
slug = "web"
name = "Folk of the coast"
kinds = ["social_web"]
social_web = { layout = "circle" }

[[entry]]
slug = "tides"
name = "Tides"
kinds = ["calendar"]

[entry.calendar.definition]
segments = [{ key = "thaw", name = "Thaw", days = 40 }]

[[entry]]
slug = "first-tide"
name = "First tide"
kinds = ["observance"]
observance = { calendar = "tides", rule = { segment = "thaw", day = 1 } }
"""

# Every field of it that can be, said otherwise.
EDITS = [
    ('values = ["calm", "cross"]', 'values = ["calm", "cross", "grim"]'),
    ('name = "Mira"', 'name = "Mira Vane"'),
    ('parents = ["folk"]', 'parents = ["folk", "guild"]\ntags = ["haunted"]'),
    ('might = 3, mood = "calm"', 'might = 4, mood = "grim"'),
    ("Counts everything.", "Counts everything twice.\nSleeps little."),
    ('name = "Seal"\npublic = false', 'name = "Old seal"\npublic = true'),
    ("repeatable = false", "repeatable = true"),
    ('name = "Sight"', 'name = "Second sight"'),
    ("extent = [0, 0, 1000, 800]", "extent = [0, 0, 1200, 800]"),
    ('name = "Port"\nkinds = ["location"]', 'name = "Port"\nkinds = ["location", "event"]'),
    ('end_a = "coast", end_b = "port"', 'end_a = "port", end_b = "isle", one_way = true'),
    ('end_a = "mira", end_b = "port"', 'end_a = "mira", end_b = "coast"'),
    ('layout = "circle"', 'layout = "radial"'),
    ("days = 40 }]", 'days = 40 }, { key = "frost", name = "Frost", days = 50 }]'),
    ('segment = "thaw", day = 1', 'segment = "frost", day = 2'),
    # Several writes to one entry, each with the version the one before it gave.
    (
        'name = "Tides"\nkinds = ["calendar"]',
        'name = "Old tides"\nkinds = ["calendar"]\nparents = ["guild"]',
    ),
    (
        'name = "First tide"\nkinds = ["observance"]',
        'name = "Second tide"\nkinds = ["observance"]\nparents = ["guild"]',
    ),
    (
        'name = "Coast"\nkinds = ["location", "map"]',
        'name = "The coast"\nkinds = ["location", "map"]\nparents = ["guild"]',
    ),
    (
        'name = "Road"\nkinds = ["connection"]',
        'name = "High road"\nkinds = ["connection"]\nparents = ["guild"]',
    ),
    (
        'name = "Folk of the coast"\nkinds = ["social_web"]',
        'name = "Folk"\nkinds = ["social_web"]\nparents = ["guild"]',
    ),
]
NEW = """
[[entry]]
slug = "guild"
name = "Guild"

[[entry]]
slug = "isle"
name = "Isle"
kinds = ["location"]
"""


def edited() -> str:
    text = WORLD
    for before, after in EDITS:
        assert text.count(before) == 1, before
        text = text.replace(before, after)
    return text + NEW


class World:
    """One library and one file, and the command line between them."""

    def __init__(self, stack: Stack, tmp_path: Path, subject: str) -> None:
        self.stack, self.home = stack, tmp_path
        self.token = stack.creator_token(subject)
        self.tenant = make_tenant(stack, self.token)
        self.file = tmp_path / "coast.toml"
        self.write(WORLD)

    def write(self, text: str) -> None:
        self.file.write_text(text, encoding="utf-8")

    def cli(self, *args: str) -> Any:
        return run_cli(self.stack, self.token, self.home, *args)

    def plan(self, *args: str, code: int) -> dict[str, Any]:
        planned = self.cli("plan", str(self.file), "-t", self.tenant, "--json", *args)
        assert planned.exit_code == code, planned.output
        return dict(json.loads(planned.stdout))

    def apply(self, *args: str, code: int = 0) -> dict[str, Any]:
        applied = self.cli("apply", str(self.file), "-t", self.tenant, "--yes", "--json", *args)
        assert applied.exit_code == code, applied.output
        return dict(json.loads(applied.stdout))

    def api(self) -> httpx.Client:
        return self.stack.api(self.token)

    def read(self, path: str) -> Any:
        with self.api() as api:
            tenant = api.get("/tenants", params={"slug": self.tenant}).json()["items"][0]["id"]
            response = api.get(f"/tenants/{tenant}{path}")
        assert response.status_code == 200, response.text
        return response.json()

    def entry(self, slug: str) -> Any:
        return self.read(f"/entities/by-slug/{slug}")

    def entries(self) -> dict[str, str]:
        """Every entry of the library, its id by its slug."""
        exported = self.read("/entities/export?limit=100")["items"]
        return {e["slug"]: e["id"] for e in exported}


@pytest.fixture
def world(stack: Stack, tmp_path: Path, request: pytest.FixtureRequest) -> World:
    made = World(stack, tmp_path, f"wins-{abs(hash(request.node.name)) % 10**8}")
    made.apply()
    made.plan(code=0)
    return made


def test_every_field_edited_in_the_file_is_written_and_then_there_is_nothing_to_do(
    world: World,
) -> None:
    before = world.entries()
    world.write(edited())

    planned = world.plan(code=2)
    changed = {(a["kind"], a["key"]) for a in planned["actions"] if a["verb"] == "change"}
    assert {
        ("name", "mira"),
        ("name", "seal"),
        ("public", "seal"),
        ("data", "sight: feature"),
        ("data", "coast: map"),
        ("data", "road: connection"),
        ("data", "fears: relationship"),
        ("data", "web: social_web"),
        ("data", "tides: calendar"),
        ("data", "first-tide: observance"),
        ("parents", "mira"),
        ("value", "mira: might"),
        ("description", "mira"),
    } <= changed
    assert planned["problems"] == []

    assert world.apply()["result"]["failed"] == []
    again = world.plan(code=0)
    assert again["actions"] == [] and again["notes"] == []

    # The entries are the ones that were there, changed, and not new ones beside them.
    after = world.entries()
    assert after.keys() - before.keys() == {"guild", "isle"}
    assert {slug: after[slug] for slug in before} == before
    mira = world.entry("mira")
    assert mira["name"] == "Mira Vane"
    assert [i["payloads"][0]["content"] for i in mira["information"]] == [
        "The harbour clerk.\nCounts everything twice.\nSleeps little.\n"
    ]


def test_an_edit_made_since_the_plan_is_not_lost(
    world: World, monkeypatch: pytest.MonkeyPatch
) -> None:
    world.write(edited())
    write_plan = library_command.write_plan

    def meanwhile(client: Any, plan: Any, state: Any, **more: Any) -> Any:
        """Someone renames Mira and sets her might after the plan was shown."""
        mira = world.entry("mira")
        tenant, might = plan.tenant.id, state.stats["might"].id
        with world.api() as api:
            path = f"/tenants/{tenant}/entities/{mira['id']}"
            assert api.patch(path, json={"name": "Mira of the Gull"}).status_code == 200
            assert api.put(f"{path}/stats/{might}", json={"value": 9}).status_code == 200
        return write_plan(client, plan, state, **more)

    monkeypatch.setattr(library_command, "write_plan", meanwhile)
    result = world.apply(code=1)["result"]
    monkeypatch.undo()

    failed = {(f["kind"], f["key"]): f["reason"] for f in result["failed"]}
    assert "it changed since the plan" in failed[("name", "mira")]
    assert world.entry("mira")["name"] == "Mira of the Gull"
    # Planned again, against what it is now, it goes through.
    assert ("Mira of the Gull", "Mira Vane") in [
        (a.get("from"), a.get("to")) for a in world.plan(code=2)["actions"]
    ]
    world.apply()
    assert world.entry("mira")["name"] == "Mira Vane"


def test_keep_leaves_what_the_library_says_and_makes_the_rest(world: World) -> None:
    world.write(edited())

    applied = world.apply("--keep")

    assert applied["result"]["failed"] == []
    assert {a["kind"] for a in applied["kept"]} >= {"name", "public", "data", "value"}
    mira = world.entry("mira")
    assert mira["name"] == "Mira" and {p["name"] for p in mira["prototypes"]} == {"Folk", "Guild"}
    assert world.entry("isle")["name"] == "Isle"
    rest = world.plan("--keep", code=0)  # only kept rows remain
    assert rest["actions"] == [] and rest["kept"] != []
    shown = world.cli("plan", str(world.file), "-t", world.tenant, "--keep")
    assert "kept as the library has them" in shown.output and "Mira -> Mira Vane" in shown.output


def test_prune_takes_from_a_list_what_the_file_no_longer_names(world: World) -> None:
    world.write(edited())
    world.apply()
    text = edited().replace('parents = ["folk", "guild"]', 'parents = ["guild"]')
    world.write(text.replace('tags = ["haunted"]', "tags = []"))

    noted = world.plan(code=0)
    assert [n for n in noted["notes"] if "mira" in n] == [
        "entry mira: 1 more parent in the library: folk.",
        "entry mira: 1 more tag in the library: haunted.",
    ]
    pruned = world.apply("--prune")
    assert {(a["verb"], a["kind"]) for a in pruned["actions"]} == {
        ("remove", "parents"),
        ("remove", "tag"),
    }
    assert [p["name"] for p in world.entry("mira")["prototypes"]] == ["Guild"]
    assert world.entry("folk")["name"] == "Folk"  # the entry itself stays
    assert world.plan("--prune", code=0)["notes"] == []


def test_a_field_the_api_cannot_change_stops_the_plan(world: World) -> None:
    world.write(WORLD.replace('name = "Folk"', 'name = "People"', 1))

    planned = world.plan(code=1)
    assert planned["actions"] == []
    assert "entry folk: it is called Folk here" in planned["problems"][0]
    assert world.apply("--keep")["kept"][0]["key"] == "folk"
