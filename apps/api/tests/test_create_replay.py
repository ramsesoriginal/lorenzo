"""Every create that takes an `id` can be sent again (ADR 0577, completing ADR 0222): the second
send answers 200 with the row of the first and writes nothing. And what the database finds taken,
when two writes meet, is an answer and not a 500."""

import asyncio
import uuid
from typing import Any

import pytest
from _admin_db import admin_session_factory
from conftest import delete_tenant, make_tenant
from httpx import AsyncClient, Response
from sqlalchemy import func, select

from lorenzo_api.main import app
from lorenzo_api.models import AuditLog, Entity, EntitySlug, EntityStatGroup, StatGroup

DEFINITION = {
    "format": "lorenzo.calendar/1",
    "segments": [{"key": "thaw", "name": "Thaw", "days": 40}],
}
SYSTEM = {"format": "lorenzo.map-system/1", "kind": "plane", "extent": [0, 0, 1000, 800]}

# Every create whose body has an `id`, its body in a world where the ids in braces exist. The order
# is the order they are sent in. `{x}` is the id of the row a line above made under that name.
CREATES: list[tuple[str, str, dict[str, Any]]] = [
    ("being", "/entities", {"name": "Mira", "slug": "mira", "kinds": ["being"]}),
    ("event", "/entities", {"name": "The theft", "slug": "theft", "kinds": ["event"]}),
    ("item", "/items", {"name": "Seal", "slug": "seal"}),
    ("note", "/entities/{being}/information", {"title": "A", "type": "note", "content": "b"}),
    ("coast", "/locations", {"name": "Coast", "slug": "coast"}),
    ("port", "/locations", {"name": "Port", "slug": "port", "parent_id": "{coast}"}),
    ("map", "/maps", {"name": "Chart", "slug": "chart", "system": SYSTEM}),
    (
        "connection",
        "/connections",
        {"name": "Road", "slug": "road", "end_a": "{coast}", "end_b": "{port}"},
    ),
    (
        "relationship",
        "/relationships",
        {"name": "Fears", "slug": "fears", "end_a": "{being}", "end_b": "{coast}"},
    ),
    ("web", "/social-webs", {"name": "Folk", "slug": "folk"}),
    ("calendar", "/calendars", {"name": "Tides", "slug": "tides", "definition": DEFINITION}),
    (
        "observance",
        "/calendars/{calendar}/observances",
        {"name": "First tide", "slug": "first-tide", "rule": {"segment": "thaw", "day": 1}},
    ),
    ("clock", "/clocks", {"name": "Bell", "slug": "bell"}),
    ("scene", "/scenes", {"name": "At the Gull", "slug": "gull"}),
    ("book", "/writing/books", {"name": "Salt", "first_edition_id": "{edition}"}),
    ("second", "/writing/editions", {"name": "Second", "source_edition_id": "{edition}"}),
    ("chapter", "/writing/chapters", {"name": "One"}),
    ("biography", "/writing/biographies", {"name": "Of Mira"}),
    ("carrier", "/writing/carriers", {"name": "A folio"}),
    ("telling", "/writing/tellings", {"name": "As Mira", "scene_id": "{scene}"}),
]
# The eight that answered 409 to a second send before ADR 0577.
ONCE_REFUSED = {
    "coast",
    "port",
    "map",
    "connection",
    "relationship",
    "web",
    "calendar",
    "observance",
    "clock",
}
# Creates that take an id and have their replay tested where their world is built.
TESTED_ELSEWHERE = {
    "/information/{information_id}/texts",  # test_information_bundles
    "/events/{event_id}/participant-groups",  # test_event_groups
    "/sessions",  # test_story_sessions, as are the two below it
    "/sessions/{session_id}/scenes",
    "/sessions/{session_id}/scenes/{appearance_id}/presentations",  # test_session_play
    "/writing/alternatives",  # test_writing_alternatives
}


def _filled(value: Any, ids: dict[str, str]) -> Any:
    if isinstance(value, str) and value.startswith("{") and value.endswith("}"):
        return ids[value[1:-1]]
    return value


async def _count(model: Any, tenant_id: uuid.UUID) -> int:
    async with admin_session_factory() as session:
        counted = select(func.count()).select_from(model).where(model.tenant_id == tenant_id)
        return int(await session.scalar(counted) or 0)


def _id_of(response: Response) -> str:
    body = response.json()
    return str(body.get("id") or body.get("entity_id"))


async def _built(client: AsyncClient, tenant_id: uuid.UUID, until: str) -> dict[str, str]:
    """The world up to and without `until`: the ids of the creates before it."""
    ids = {"edition": str(uuid.uuid4())}
    for name, path, body in CREATES:
        if name == until:
            return ids
        ids[name] = str(uuid.uuid4())
        made = await client.post(
            f"/tenants/{tenant_id}{path.format(**ids)}",
            json={"id": ids[name]} | {k: _filled(v, ids) for k, v in body.items()},
        )
        assert made.status_code == 201, (name, made.text)
    raise AssertionError(until)


def test_every_create_that_takes_an_id_is_known_here() -> None:
    schema = app.openapi()
    components = schema["components"]["schemas"]
    taking = set()
    for path, methods in schema["paths"].items():
        content = methods.get("post", {}).get("requestBody", {}).get("content", {})
        for media in content.values():
            body = media["schema"]
            if "$ref" in body:
                body = components[body["$ref"].rsplit("/", 1)[-1]]
            if "id" in body.get("properties", {}):
                taking.add(path.removeprefix("/tenants/{tenant_id}"))

    def route(path: str) -> str:
        for here, there in {
            "/entities/{being}": "/entities/{entity_id}",
            "/calendars/{calendar}": "/calendars/{calendar_id}",
        }.items():
            path = path.replace(here, there)
        return path

    assert taking == {route(path) for _, path, _ in CREATES} | TESTED_ELSEWHERE


@pytest.mark.parametrize("name", [name for name, _, _ in CREATES])
async def test_a_create_sent_again_returns_the_first_and_writes_nothing(
    client: AsyncClient, test_user_id: uuid.UUID, name: str
) -> None:
    tenant_id = await make_tenant(test_user_id)
    ids = await _built(client, tenant_id, name)
    path, body = next((p, b) for n, p, b in CREATES if n == name)
    url = f"/tenants/{tenant_id}{path.format(**ids)}"
    sent = {"id": str(uuid.uuid4())} | {k: _filled(v, ids) for k, v in body.items()}

    first = await client.post(url, json=sent)
    assert first.status_code == 201, first.text
    before = [await _count(model, tenant_id) for model in (Entity, EntitySlug, AuditLog)]
    again = await client.post(url, json=sent)

    assert again.status_code == 200, again.text
    assert _id_of(again) == _id_of(first)
    assert [await _count(m, tenant_id) for m in (Entity, EntitySlug, AuditLog)] == before
    if name in ONCE_REFUSED:
        assert again.json() == first.json()
        assert again.headers["etag"] == first.headers["etag"]
    await delete_tenant(tenant_id)


@pytest.mark.parametrize("name", sorted(ONCE_REFUSED))
async def test_an_id_of_another_kind_or_another_library_is_the_generic_409(
    client: AsyncClient, test_user_id: uuid.UUID, name: str
) -> None:
    mine, theirs = await make_tenant(test_user_id), await make_tenant(test_user_id)
    ids = await _built(client, mine, name)
    path, body = next((p, b) for n, p, b in CREATES if n == name)
    url = f"/tenants/{mine}{path.format(**ids)}"
    sent = {k: _filled(v, ids) for k, v in body.items()}
    foreign = await client.post(f"/tenants/{theirs}/entities", json={"name": "Theirs"})
    before = await _count(Entity, mine)

    for taken in (ids["item"], foreign.json()["id"]):
        refused = await client.post(url, json=sent | {"id": taken})
        assert refused.status_code == 409, refused.text
        assert refused.json()["title"] == "Id not available"
        assert str(theirs) not in refused.text
    assert await _count(Entity, mine) == before
    await delete_tenant(mine)
    await delete_tenant(theirs)


async def test_an_observance_of_another_calendar_is_not_a_replay(
    client: AsyncClient, test_user_id: uuid.UUID
) -> None:
    tenant_id = await make_tenant(test_user_id)
    ids = await _built(client, tenant_id, "clock")
    other = await client.post(
        f"/tenants/{tenant_id}/calendars", json={"name": "Moons", "definition": DEFINITION}
    )
    refused = await client.post(
        f"/tenants/{tenant_id}/calendars/{other.json()['entity_id']}/observances",
        json={"id": ids["observance"], "name": "X", "rule": {"segment": "thaw", "day": 1}},
    )
    assert refused.status_code == 409, refused.text
    await delete_tenant(tenant_id)


async def test_the_bulk_route_replays_a_create_and_makes_the_rest(
    client: AsyncClient, test_user_id: uuid.UUID
) -> None:
    tenant_id = await make_tenant(test_user_id)
    ids = await _built(client, tenant_id, "relationship")
    url = f"/tenants/{tenant_id}/relationships/bulk"

    def create(id: uuid.UUID, name: str) -> dict[str, Any]:
        ends = {"end_a": ids["being"], "end_b": ids["coast"]}
        return {"op": "create", "id": str(id), "name": name, "slug": name} | ends

    one, two = uuid.uuid4(), uuid.uuid4()
    first = await client.post(url, json={"operations": [create(one, "owes")]})
    assert first.status_code == 200, first.text
    again = await client.post(
        url, json={"operations": [create(one, "renamed"), create(two, "trusts")]}
    )

    assert again.status_code == 200, again.text
    rows = [row["relationship"] for row in again.json()["results"]]
    assert [(row["id"], row["name"]) for row in rows] == [(str(one), "owes"), (str(two), "trusts")]
    logged = await _count(AuditLog, tenant_id)
    third = await client.post(
        url, json={"operations": [create(one, "owes"), create(two, "trusts")]}
    )
    assert third.status_code == 200
    assert await _count(AuditLog, tenant_id) == logged
    await delete_tenant(tenant_id)


async def test_a_campaign_slug_that_is_taken_is_a_409_that_says_so(
    client: AsyncClient, test_user_id: uuid.UUID
) -> None:
    tenant_id = await make_tenant(test_user_id)
    url = f"/tenants/{tenant_id}/campaigns"
    body = {"name": "Salt", "slug": "salt", "game_system": "none", "description": "x"}
    assert (await client.post(url, json=body)).status_code == 201

    refused = await client.post(url, json=body)

    assert refused.status_code == 409, refused.text
    assert refused.headers["content-type"] == "application/problem+json"
    assert refused.json()["title"] == "A campaign with this slug already exists"
    assert "INSERT" not in refused.text and "sqlalchemy" not in refused.text
    other = await client.post(url, json=body | {"slug": "clay"})
    moved = await client.patch(f"{url}/{other.json()['id']}", json={"slug": "salt"})
    assert moved.status_code == 409, moved.text
    await delete_tenant(tenant_id)


async def test_a_slug_taken_at_the_same_moment_is_a_409(
    client: AsyncClient, test_user_id: uuid.UUID
) -> None:
    tenant_id = await make_tenant(test_user_id)
    async with admin_session_factory() as other:
        entity = Entity(tenant_id=tenant_id, name="First")
        other.add(entity)
        await other.flush()
        other.add(EntitySlug(entity_id=entity.id, tenant_id=tenant_id, slug="same"))
        await other.flush()  # not committed: the check in the route cannot see it
        waiting = asyncio.create_task(
            client.post(f"/tenants/{tenant_id}/entities", json={"name": "Second", "slug": "same"})
        )
        await asyncio.sleep(0.5)
        assert not waiting.done()
        await other.commit()
    refused = await waiting

    assert refused.status_code == 409, refused.text
    assert refused.json()["title"] == "Slug already in use"
    assert await _count(Entity, tenant_id) == 1
    await delete_tenant(tenant_id)


async def test_two_values_of_one_group_written_at_once_are_both_there(
    client: AsyncClient, test_user_id: uuid.UUID
) -> None:
    tenant_id = await make_tenant(test_user_id)
    base = f"/tenants/{tenant_id}"
    group = (await client.post(f"{base}/stat-groups", json={"name": "body", "priority": 1})).json()
    stat = await client.post(
        f"{base}/stat-definitions",
        json={"name": "might", "stat_group_id": group["id"], "value_type": "int"},
    )
    entry = (await client.post(f"{base}/entities", json={"name": "Golem"})).json()["id"]
    async with admin_session_factory() as other:
        # What the write of another value of the group has done and not yet committed.
        assert await other.get(StatGroup, uuid.UUID(group["id"])) is not None
        other.add(
            EntityStatGroup(
                entity_id=uuid.UUID(entry),
                stat_group_id=uuid.UUID(group["id"]),
                tenant_id=tenant_id,
            )
        )
        await other.flush()
        waiting = asyncio.create_task(
            client.put(
                f"{base}/entities/{entry}/stats/{stat.json()['id']}",
                json={"value": 4, "acquire_group": True},
            )
        )
        await asyncio.sleep(0.5)
        assert not waiting.done()
        await other.commit()
    written = await waiting

    assert written.status_code == 200, written.text
    assert [g["name"] for g in written.json()["stat_groups"]] == ["body"]
    await delete_tenant(tenant_id)
