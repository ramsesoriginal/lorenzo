"""The kinds that need no data of their own on any entry (RFC 0059 slice S3, ADR 0557): fact, event,
clock, scene, book, carrier and chapter are added and removed through the kind route beside any
other kind, an entry that gains one keeps its audience (ADR 0561), and what is unsound stays
refused."""

import uuid
from typing import Any

import pytest
from _admin_db import admin_session_factory
from conftest import delete_tenant, make_tenant
from httpx import AsyncClient
from test_event_participation import participate

from lorenzo_api.models import (
    Book,
    Carrier,
    Chapter,
    Clock,
    EntityAudience,
    Fact,
    Scene,
    StoryEvent,
)

FREE: dict[str, Any] = {
    "fact": Fact,
    "event": StoryEvent,
    "clock": Clock,
    "scene": Scene,
    "book": Book,
    "carrier": Carrier,
    "chapter": Chapter,
}


def _url(tenant_id: uuid.UUID, *rest: object) -> str:
    return "/".join([f"/tenants/{tenant_id}/entities", *(str(r) for r in rest)])


async def _made(client: AsyncClient, tenant_id: uuid.UUID, **body: Any) -> uuid.UUID:
    response = await client.post(_url(tenant_id), json={"name": "Entry", **body})
    assert response.status_code == 201, response.text
    return uuid.UUID(response.json()["id"])


async def _location(client: AsyncClient, tenant_id: uuid.UUID, *, is_public: bool) -> uuid.UUID:
    response = await client.post(
        f"/tenants/{tenant_id}/locations", json={"name": "Keep", "is_public": is_public}
    )
    assert response.status_code == 201, response.text
    return uuid.UUID(response.json()["id"])


async def _marker(model: Any, entity_id: uuid.UUID) -> bool:
    async with admin_session_factory() as session:
        return await session.get(model, entity_id) is not None


async def _audience(entity_id: uuid.UUID) -> bool | None:
    """The entry's audience: public, restricted, or None for no row."""
    async with admin_session_factory() as session:
        row = await session.get(EntityAudience, entity_id)
        return None if row is None else row.is_public


@pytest.mark.parametrize("kind", sorted(FREE))
@pytest.mark.parametrize("base", ["item", "being", "location"])
async def test_a_free_kind_is_added_to_and_removed_from_any_entry(
    client: AsyncClient, test_user_id: uuid.UUID, base: str, kind: str
) -> None:
    tenant_id = await make_tenant(test_user_id)
    entry = (
        await _location(client, tenant_id, is_public=True)
        if base == "location"
        else await _made(client, tenant_id, kinds=[base])
    )
    added = await client.put(_url(tenant_id, entry, "kinds", kind))
    assert added.status_code == 201, added.text
    assert set(added.json()["kinds"]) == {base, kind}
    assert await _marker(FREE[kind], entry)
    again = await client.put(_url(tenant_id, entry, "kinds", kind))
    assert again.status_code == 200
    # The entry was readable by everyone, and still is.
    assert await _audience(entry) is True
    read = await client.get(_url(tenant_id, entry))
    assert read.status_code == 200 and set(read.json()["kinds"]) == {base, kind}

    removed = await client.delete(_url(tenant_id, entry, "kinds", kind))
    assert removed.status_code == 200, removed.text
    assert removed.json()["kinds"] == [base]
    assert not await _marker(FREE[kind], entry)
    # The audience row stays while any kind remains (ADR 0557).
    assert await _audience(entry) is True
    await delete_tenant(tenant_id)


async def test_free_kinds_pile_up_on_one_entry_and_come_off_again(
    client: AsyncClient, test_user_id: uuid.UUID
) -> None:
    tenant_id = await make_tenant(test_user_id)
    entry = await _made(client, tenant_id, kinds=["item", "being"])
    for kind in FREE:
        assert (await client.put(_url(tenant_id, entry, "kinds", kind))).status_code == 201
    read = await client.get(_url(tenant_id, entry))
    assert set(read.json()["kinds"]) == {"item", "being", *FREE}
    for kind in FREE:
        response = await client.delete(_url(tenant_id, entry, "kinds", kind))
        assert response.status_code == 200, (kind, response.text)
    assert set((await client.get(_url(tenant_id, entry))).json()["kinds"]) == {"item", "being"}
    await delete_tenant(tenant_id)


async def test_a_feature_combines_with_an_item_either_way(
    client: AsyncClient, test_user_id: uuid.UUID
) -> None:
    tenant_id = await make_tenant(test_user_id)
    sword = await _made(client, tenant_id, kinds=["item"])
    response = await client.put(_url(tenant_id, sword, "kinds", "feature"))
    assert response.status_code == 201, response.text
    rage = await _made(client, tenant_id, kinds=["feature"])
    response = await client.put(_url(tenant_id, rage, "kinds", "item"))
    assert response.status_code == 201, response.text
    both = await client.post(
        _url(tenant_id), json={"name": "Blade", "kinds": ["feature", "item", "fact"]}
    )
    assert both.status_code == 201, both.text
    await delete_tenant(tenant_id)


@pytest.mark.parametrize(
    "kinds", [["item", "fact"], ["being", "event"], ["event", "fact"], ["being", "fact", "item"]]
)
async def test_a_new_entry_is_made_with_several_kinds_and_keeps_todays_default(
    client: AsyncClient, test_user_id: uuid.UUID, kinds: list[str]
) -> None:
    tenant_id = await make_tenant(test_user_id)
    made = await client.post(_url(tenant_id), json={"name": "Many", "kinds": kinds})
    assert made.status_code == 201, made.text
    assert set(made.json()["kinds"]) == set(kinds)
    # A new fact or Event starts restricted, beside whatever else it is.
    assert await _audience(uuid.UUID(made.json()["id"])) is False
    opened = await client.post(
        _url(tenant_id), json={"name": "Open", "kinds": kinds, "visibility": "library"}
    )
    assert opened.status_code == 201, opened.text
    assert await _audience(uuid.UUID(opened.json()["id"])) is True
    await delete_tenant(tenant_id)


@pytest.mark.parametrize("kind", ["fact", "event", "clock"])
async def test_an_entry_that_gains_an_audience_kind_keeps_its_audience(
    client: AsyncClient, test_user_id: uuid.UUID, kind: str
) -> None:
    tenant_id = await make_tenant(test_user_id)
    # No audience row: everyone read it, and everyone still does.
    sword = await _made(client, tenant_id, kinds=["item"])
    assert await _audience(sword) is None
    assert (await client.put(_url(tenant_id, sword, "kinds", kind))).status_code == 201
    assert await _audience(sword) is True
    # A restricted entry stays restricted, an open one open.
    hidden = await _location(client, tenant_id, is_public=False)
    assert (await client.put(_url(tenant_id, hidden, "kinds", kind))).status_code == 201
    assert await _audience(hidden) is False
    shown = await _location(client, tenant_id, is_public=True)
    assert (await client.put(_url(tenant_id, shown, "kinds", kind))).status_code == 201
    assert await _audience(shown) is True
    await delete_tenant(tenant_id)


async def test_removing_a_kind_keeps_a_restricted_audience_while_a_kind_remains(
    client: AsyncClient, test_user_id: uuid.UUID
) -> None:
    tenant_id = await make_tenant(test_user_id)
    entry = await _made(client, tenant_id, kinds=["item", "fact"])
    assert await _audience(entry) is False
    removed = await client.delete(_url(tenant_id, entry, "kinds", "fact"))
    assert removed.status_code == 200, removed.text
    assert await _audience(entry) is False
    # The last kind goes only from an open entry, and its row with it.
    # An item is no audience kind: it goes, and the row stays.
    assert (await client.delete(_url(tenant_id, entry, "kinds", "item"))).status_code == 200
    assert await _audience(entry) is False
    lone = await _made(client, tenant_id, kinds=["event"])
    refused = await client.delete(_url(tenant_id, lone, "kinds", "event"))
    assert refused.status_code == 422, refused.text
    await delete_tenant(tenant_id)


async def test_an_event_kind_is_removed_unless_something_refers_to_it(
    client: AsyncClient, test_user_id: uuid.UUID
) -> None:
    tenant_id = await make_tenant(test_user_id)
    event = await _made(client, tenant_id, kinds=["being", "event"])
    traveller = await _made(client, tenant_id, name="Traveller", kinds=["being"])
    assert (await participate(client, tenant_id, event, traveller)).status_code == 200
    refused = await client.delete(_url(tenant_id, event, "kinds", "event"))
    assert refused.status_code == 409, refused.text
    assert await _marker(StoryEvent, event)
    plain = await _made(client, tenant_id, kinds=["item", "event"])
    removed = await client.delete(_url(tenant_id, plain, "kinds", "event"))
    assert removed.status_code == 200, removed.text
    assert removed.json()["kinds"] == ["item"]
    await delete_tenant(tenant_id)


async def test_a_book_with_editions_keeps_its_kind(
    client: AsyncClient, test_user_id: uuid.UUID
) -> None:
    tenant_id = await make_tenant(test_user_id)
    made = await client.post(f"/tenants/{tenant_id}/writing/books", json={"name": "Codex"})
    assert made.status_code == 201, made.text
    book = uuid.UUID(made.json()["id"])
    assert (await client.put(_url(tenant_id, book, "kinds", "item"))).status_code == 201
    # Its first Edition refers to it as a book: the kind stays until the Edition goes.
    refused = await client.delete(_url(tenant_id, book, "kinds", "book"))
    assert refused.status_code == 409, refused.text
    assert await _marker(Book, book)
    # The item it also is comes off freely.
    assert (await client.delete(_url(tenant_id, book, "kinds", "item"))).status_code == 200
    await delete_tenant(tenant_id)


async def test_what_is_unsound_stays_refused(client: AsyncClient, test_user_id: uuid.UUID) -> None:
    tenant_id = await make_tenant(test_user_id)
    entry = await _made(client, tenant_id, kinds=["item"])
    for kind in ("connection", "relationship", "social_web"):
        assert (await client.put(_url(tenant_id, entry, "kinds", kind))).status_code == 422
    for kind in ("session", "scene_appearance", "calendar", "edition"):
        assert (await client.put(_url(tenant_id, entry, "kinds", kind))).status_code == 422
    # A Map needs its system.
    assert (await client.put(_url(tenant_id, entry, "kinds", "map"))).status_code == 422
    # A fact holds information, and is no container even beside an item.
    lore = await _made(client, tenant_id, kinds=["item", "fact"])
    sword = await _made(client, tenant_id, name="Sword", kinds=["item"])
    inside = await client.post(
        f"/tenants/{tenant_id}/item-instances",
        json={"prototype_id": str(sword), "container_entity_id": str(lore)},
    )
    assert inside.status_code == 422, inside.text
    await delete_tenant(tenant_id)


async def _hold_in(client: AsyncClient, tenant_id: uuid.UUID, container: uuid.UUID) -> int:
    pebble = await _made(client, tenant_id, name="Pebble", kinds=["item"])
    response = await client.post(
        f"/tenants/{tenant_id}/item-instances",
        json={"prototype_id": str(pebble), "container_entity_id": str(container)},
    )
    return response.status_code


@pytest.mark.parametrize(
    ("kinds", "holds"),
    [
        (["item", "event"], True),
        (["being", "event"], True),
        (["item"], True),
        (["event"], False),
        (["fact"], False),
        # ADR 0557 refuses a fact as a physical container, beside an item too.
        (["item", "fact"], False),
    ],
)
async def test_a_physical_marker_makes_an_event_a_container_and_a_fact_never(
    client: AsyncClient, test_user_id: uuid.UUID, kinds: list[str], holds: bool
) -> None:
    tenant_id = await make_tenant(test_user_id)
    container = await _made(client, tenant_id, name="Box", kinds=kinds)
    assert (await _hold_in(client, tenant_id, container) == 201) is holds
    await delete_tenant(tenant_id)


async def test_a_calendar_is_no_container_even_as_an_item(
    client: AsyncClient, test_user_id: uuid.UUID
) -> None:
    tenant_id = await make_tenant(test_user_id)
    made = await client.post(
        f"/tenants/{tenant_id}/calendars",
        json={
            "name": "Reckoning",
            "definition": {"segments": [{"key": "m", "name": "M", "days": 30}]},
        },
    )
    assert made.status_code == 201, made.text
    calendar = uuid.UUID(made.json()["entity_id"])
    assert await _hold_in(client, tenant_id, calendar) == 422
    assert (await client.put(_url(tenant_id, calendar, "kinds", "item"))).status_code == 201
    assert await _hold_in(client, tenant_id, calendar) == 422
    await delete_tenant(tenant_id)


async def test_an_entry_is_made_with_all_its_kinds_at_once(
    client: AsyncClient, test_user_id: uuid.UUID
) -> None:
    tenant_id = await make_tenant(test_user_id)
    kinds = ["item", "being", "location", "clock", "scene", "book", "carrier", "chapter"]
    made = await client.post(_url(tenant_id), json={"name": "All", "kinds": kinds})
    assert made.status_code == 201, made.text
    assert set(made.json()["kinds"]) == set(kinds)
    system = {"format": "lorenzo.map-system/1", "kind": "plane", "extent": [0, 0, 1000, 800]}
    mapped = await client.post(
        _url(tenant_id), json={"name": "Atlas", "kinds": ["item", "map"], "system": system}
    )
    assert mapped.status_code == 201, mapped.text
    assert set(mapped.json()["kinds"]) == {"item", "map"}
    no_system = await client.post(_url(tenant_id), json={"name": "Atlas", "kinds": ["map"]})
    assert no_system.status_code == 422
    stray = await client.post(
        _url(tenant_id), json={"name": "X", "kinds": ["item"], "system": system}
    )
    assert stray.status_code == 422
    for kind in ("connection", "relationship", "social_web"):
        refused = await client.post(_url(tenant_id), json={"name": "X", "kinds": [kind]})
        assert refused.status_code == 422, kind
    await delete_tenant(tenant_id)
