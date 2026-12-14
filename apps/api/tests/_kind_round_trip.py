"""The round trip of entries of given kinds through a repository and a library (ADR 0217, ADR
0558): building an entry of any kinds, the scene the round trip starts from, and the counts it
ends on. Shared by the golden matrix (`test_kind_matrix.py`) and the generated proof
(`test_kind_proof.py`).
"""

import uuid
from dataclasses import dataclass
from typing import Any

from _admin_db import admin_session_factory
from _fake_jwks import FakeJwksServer
from _repository_actors import Actor, make_actor
from httpx import AsyncClient
from sqlalchemy import func, select

from lorenzo_api.models import (
    Being,
    Character,
    Entity,
    EntityPrototype,
    EntityStat,
    Feature,
    FeatureInstance,
    Information,
    Item,
    ItemInstance,
    Payload,
    PayloadDescription,
    StatDefinition,
    StatGroup,
    StatValueType,
)

_ORDER = [
    "carrier",
    "book",
    "edition",
    "chapter",
    "scene_telling",
    "item",
    "item_instance",
    "being",
    "character",
    "fact",
    "calendar",
    "clock",
    "calendar_period",
    "event",
    "observance",
    "scene",
    "scene_appearance",
    "location",
    "map",
    "connection",
    "relationship",
    "social_web",
    "feature",
    "feature_instance",
]

MAP_SYSTEM = {"format": "lorenzo.map-system/1", "kind": "plane", "extent": [0, 0, 100, 100]}


def _expected(kinds: tuple[str, ...]) -> list[str]:
    return [k for k in _ORDER if k in kinds]


@dataclass
class _Scene:
    author: Actor
    gm: Actor
    repository: uuid.UUID
    table: uuid.UUID
    bridge: uuid.UUID | None
    weight: uuid.UUID
    ids: dict[str, uuid.UUID]
    tenants: list[uuid.UUID]

    async def publish(self, repository: uuid.UUID | None = None) -> None:
        response = await self.author.put(
            f"/tenants/{repository or self.repository}/published",
            json={"acknowledge_breaking": True},
        )
        assert response.status_code == 200, response.text

    async def updates(self) -> dict[str, Any]:
        response = await self.gm.get(
            f"/tenants/{self.table}/repositories/{self.repository}/updates"
        )
        assert response.status_code == 200, response.text
        return response.json()  # type: ignore[no-any-return]

    async def apply(self, actions: list[dict[str, Any]]) -> dict[str, Any]:
        response = await self.gm.post(
            f"/tenants/{self.table}/repositories/{self.repository}/updates",
            json={"actions": [{"confirm": True, **a} for a in actions]},
        )
        assert response.status_code == 200, response.text
        assert response.json()["not_applied"] == [], response.json()["not_applied"]
        return response.json()  # type: ignore[no-any-return]

    async def library_entry(self, name: str) -> dict[str, Any]:
        """The library's entry of that name, as its GM reads it."""
        async with admin_session_factory() as session:
            entity_id = (
                await session.scalars(
                    select(Entity.id).where(Entity.tenant_id == self.table, Entity.name == name)
                )
            ).one()
        response = await self.gm.get(f"/tenants/{self.table}/entities/{entity_id}")
        assert response.status_code == 200, response.text
        return response.json()  # type: ignore[no-any-return]

    async def library_names(self) -> set[str]:
        async with admin_session_factory() as session:
            return set(
                await session.scalars(select(Entity.name).where(Entity.tenant_id == self.table))
            )


async def _shared_scene(scene_author: Actor, repository: uuid.UUID) -> str:
    """The repository's first Scene, made as "Shared narrative" when it has none."""
    existing = (
        await scene_author.get(f"/tenants/{repository}/entities", params={"kind": "scene"})
    ).json()["items"]
    if existing:
        return str(existing[0]["id"])
    source = await scene_author.post(
        f"/tenants/{repository}/scenes", json={"name": "Shared narrative"}
    )
    assert source.status_code == 201, source.text
    return str(source.json()["id"])


async def _make(
    scene_author: Actor,
    repository: uuid.UUID,
    name: str,
    kinds: tuple[str, ...],
    parents: list[uuid.UUID],
) -> uuid.UUID:
    """An entry of those kinds in a repository: through the route where one exists, and straight
    in the database for an inventory item and a character, which no route makes this way."""
    if kinds in (("book",), ("edition",), ("chapter",), ("carrier",)):
        if kinds in (("chapter",), ("carrier",)):
            route = "carriers" if kinds == ("carrier",) else "chapters"
            response = await scene_author.post(
                f"/tenants/{repository}/writing/{route}",
                json={"name": name},
            )
            assert response.status_code == 201, response.text
            entity_id = response.json()["id"]
        elif kinds == ("book",):
            response = await scene_author.post(
                f"/tenants/{repository}/writing/books", json={"name": name}
            )
            assert response.status_code == 201, response.text
            entity_id = response.json()["id"]
            # This row tests a bare Book marker. The W2 composition test covers its Editions.
            removed = await scene_author.delete(
                f"/tenants/{repository}/entities/{response.json()['editions'][0]['id']}"
            )
            assert removed.status_code == 204, removed.text
        else:
            existing = await scene_author.get(
                f"/tenants/{repository}/entities", params={"kind": "edition"}
            )
            if existing.json()["items"]:
                response = await scene_author.post(
                    f"/tenants/{repository}/writing/editions",
                    json={"name": name, "source_edition_id": existing.json()["items"][0]["id"]},
                )
                assert response.status_code == 201, response.text
                entity_id = response.json()["id"]
            else:
                response = await scene_author.post(
                    f"/tenants/{repository}/writing/books", json={"name": "Manuscript work"}
                )
                assert response.status_code == 201, response.text
                entity_id = response.json()["editions"][0]["id"]
                renamed = await scene_author.patch(
                    f"/tenants/{repository}/entities/{entity_id}", json={"name": name}
                )
                assert renamed.status_code == 200, renamed.text
        parents_response = await scene_author.put(
            f"/tenants/{repository}/entities/{entity_id}/parents",
            json={"parent_ids": [str(p) for p in parents]},
        )
        assert parents_response.status_code == 200, parents_response.text
        return uuid.UUID(entity_id)
    if kinds == ("scene_appearance",):
        # Without a session (ADR 0563): an appearance of the repository's shared Scene.
        scene_id = await _shared_scene(scene_author, repository)
        made = await scene_author.post(
            f"/tenants/{repository}/entities",
            json={
                "name": name,
                "kinds": ["scene_appearance"],
                "scene_id": scene_id,
                "parents": [str(p) for p in parents],
            },
        )
        assert made.status_code == 201, made.text
        return uuid.UUID(made.json()["id"])
    if kinds == ("scene_telling",):
        scene_id = await _shared_scene(scene_author, repository)
        made = await scene_author.post(
            f"/tenants/{repository}/writing/tellings", json={"name": name, "scene_id": scene_id}
        )
        assert made.status_code == 201, made.text
        entity_id = made.json()["id"]
        linked = await scene_author.put(
            f"/tenants/{repository}/entities/{entity_id}/parents",
            json={"parent_ids": [str(p) for p in parents]},
        )
        assert linked.status_code == 200, linked.text
        return uuid.UUID(entity_id)
    if kinds == ("connection",):
        # It joins the parent to a hub that every entry of the matrix shares.
        async with admin_session_factory() as session:
            hub = await session.scalar(
                select(Entity.id).where(Entity.tenant_id == repository, Entity.name == "Matrix hub")
            )
        if hub is None:
            made_hub = await scene_author.post(
                f"/tenants/{repository}/entities", json={"name": "Matrix hub", "kinds": []}
            )
            assert made_hub.status_code == 201, made_hub.text
            hub = uuid.UUID(made_hub.json()["id"])
        response = await scene_author.post(
            f"/tenants/{repository}/connections",
            json={"name": name, "is_public": True, "end_a": str(parents[0]), "end_b": str(hub)},
        )
        assert response.status_code == 201, response.text
        entity_id = response.json()["id"]
        response = await scene_author.put(
            f"/tenants/{repository}/entities/{entity_id}/parents",
            json={"parent_ids": [str(p) for p in parents]},
        )
        assert response.status_code == 200, response.text
        return uuid.UUID(entity_id)
    if kinds == ("social_web",):
        response = await scene_author.post(
            f"/tenants/{repository}/social-webs", json={"name": name, "is_public": True}
        )
        assert response.status_code == 201, response.text
        entity_id = response.json()["id"]
        response = await scene_author.put(
            f"/tenants/{repository}/entities/{entity_id}/parents",
            json={"parent_ids": [str(p) for p in parents]},
        )
        assert response.status_code == 200, response.text
        return uuid.UUID(entity_id)
    if kinds == ("relationship",):
        # It ties two plain entries that every entry of the matrix shares (an end is never itself a
        # relationship, so the parent cannot be one).
        ends: list[uuid.UUID] = []
        for end_name in ("Matrix tie end one", "Matrix tie end two"):
            async with admin_session_factory() as session:
                found = await session.scalar(
                    select(Entity.id).where(Entity.tenant_id == repository, Entity.name == end_name)
                )
            if found is None:
                made_end = await scene_author.post(
                    f"/tenants/{repository}/entities", json={"name": end_name, "kinds": []}
                )
                assert made_end.status_code == 201, made_end.text
                found = uuid.UUID(made_end.json()["id"])
            ends.append(found)
        response = await scene_author.post(
            f"/tenants/{repository}/relationships",
            json={"name": name, "is_public": True, "end_a": str(ends[0]), "end_b": str(ends[1])},
        )
        assert response.status_code == 201, response.text
        entity_id = response.json()["id"]
        response = await scene_author.put(
            f"/tenants/{repository}/entities/{entity_id}/parents",
            json={"parent_ids": [str(p) for p in parents]},
        )
        assert response.status_code == 200, response.text
        return uuid.UUID(entity_id)
    if "map" in kinds:
        rest = tuple(k for k in kinds if k != "map")
        if rest:
            entity_id = await _make(scene_author, repository, name, rest, parents)
            added = await scene_author.put(
                f"/tenants/{repository}/entities/{entity_id}/kinds/map", json={"system": MAP_SYSTEM}
            )
            assert added.status_code in (200, 201), added.text
            return entity_id
        response = await scene_author.post(
            f"/tenants/{repository}/maps",
            json={"name": name, "is_public": True, "system": MAP_SYSTEM},
        )
        assert response.status_code == 201, response.text
        entity_id = response.json()["id"]
        response = await scene_author.put(
            f"/tenants/{repository}/entities/{entity_id}/parents",
            json={"parent_ids": [str(p) for p in parents]},
        )
        assert response.status_code == 200, response.text
        return uuid.UUID(entity_id)
    if "location" in kinds:
        rest = tuple(k for k in kinds if k != "location")
        if rest:
            entity_id = await _make(scene_author, repository, name, rest, parents)
            added = await scene_author.put(
                f"/tenants/{repository}/entities/{entity_id}/kinds/location"
            )
            assert added.status_code in (200, 201), added.text
            return entity_id
        response = await scene_author.post(
            f"/tenants/{repository}/locations", json={"name": name, "is_public": True}
        )
        assert response.status_code == 201, response.text
        entity_id = response.json()["id"]
        response = await scene_author.put(
            f"/tenants/{repository}/entities/{entity_id}/parents",
            json={"parent_ids": [str(p) for p in parents]},
        )
        assert response.status_code == 200, response.text
        return uuid.UUID(entity_id)
    if kinds == ("scene",):
        response = await scene_author.post(f"/tenants/{repository}/scenes", json={"name": name})
        assert response.status_code == 201, response.text
        entity_id = response.json()["id"]
        parents_response = await scene_author.put(
            f"/tenants/{repository}/entities/{entity_id}/parents",
            json={"parent_ids": [str(p) for p in parents]},
        )
        assert parents_response.status_code == 200, parents_response.text
        return uuid.UUID(entity_id)
    if kinds == ("clock",):
        response = await scene_author.post(
            f"/tenants/{repository}/clocks", json={"name": name, "is_public": True}
        )
        assert response.status_code == 201, response.text
        entity_id = response.json()["entity_id"]
        response = await scene_author.put(
            f"/tenants/{repository}/entities/{entity_id}/parents",
            json={"parent_ids": [str(p) for p in parents]},
        )
        assert response.status_code == 200, response.text
        return uuid.UUID(entity_id)
    if kinds == ("calendar",):
        response = await scene_author.post(
            f"/tenants/{repository}/calendars",
            json={
                "name": name,
                "is_public": True,
                "definition": {
                    "format": "lorenzo.calendar/1",
                    "segments": [{"key": "month", "name": "Month", "days": 30}],
                },
            },
        )
        assert response.status_code == 201, response.text
        entity_id = response.json()["entity_id"]
        response = await scene_author.put(
            f"/tenants/{repository}/entities/{entity_id}/parents",
            json={"parent_ids": [str(p) for p in parents]},
        )
        assert response.status_code == 200, response.text
        return uuid.UUID(entity_id)
    if kinds == ("observance",):
        calendars = await scene_author.get(f"/tenants/{repository}/calendars")
        calendar_id = next(
            (
                c["entity_id"]
                for c in calendars.json()["items"]
                if c["name"] == "Observance matrix calendar"
            ),
            None,
        )
        if calendar_id is None:
            calendar = await scene_author.post(
                f"/tenants/{repository}/calendars",
                json={
                    "name": "Observance matrix calendar",
                    "is_public": True,
                    "definition": {"segments": [{"key": "month", "name": "Month", "days": 30}]},
                },
            )
            assert calendar.status_code == 201, calendar.text
            calendar_id = calendar.json()["entity_id"]
        made = await scene_author.post(
            f"/tenants/{repository}/calendars/{calendar_id}/observances",
            json={"name": name, "rule": {"segment": "month", "day": 1}, "is_public": True},
        )
        assert made.status_code == 201, made.text
        entity_id = made.json()["entity_id"]
        response = await scene_author.put(
            f"/tenants/{repository}/entities/{entity_id}/parents",
            json={"parent_ids": [str(p) for p in parents]},
        )
        assert response.status_code == 200, response.text
        return uuid.UUID(entity_id)
    if kinds == ("calendar_period",):
        calendars = await scene_author.get(f"/tenants/{repository}/calendars")
        calendar_id = next(
            (
                c["entity_id"]
                for c in calendars.json()["items"]
                if c["name"] == "Period matrix calendar"
            ),
            None,
        )
        if calendar_id is None:
            calendar = await scene_author.post(
                f"/tenants/{repository}/calendars",
                json={
                    "name": "Period matrix calendar",
                    "is_public": True,
                    "definition": {"segments": [{"key": "month", "name": "Month", "days": 30}]},
                },
            )
            assert calendar.status_code == 201, calendar.text
            calendar_id = calendar.json()["entity_id"]
        period = await scene_author.post(
            f"/tenants/{repository}/calendars/{calendar_id}/periods",
            json={"year": {"Alpha": 0, "Beta": 1}[name], "is_public": True},
        )
        assert period.status_code == 200, period.text
        entity_id = period.json()["entity_id"]
        renamed = await scene_author.patch(
            f"/tenants/{repository}/entities/{entity_id}", json={"name": name}
        )
        assert renamed.status_code == 200, renamed.text
        response = await scene_author.put(
            f"/tenants/{repository}/entities/{entity_id}/parents",
            json={"parent_ids": [str(p) for p in parents]},
        )
        assert response.status_code == 200, response.text
        return uuid.UUID(entity_id)
    if set(kinds) <= {"item", "being", "fact", "event", "feature"}:
        response = await scene_author.post(
            f"/tenants/{repository}/entities",
            json={"name": name, "kinds": list(kinds), "parents": [str(p) for p in parents]},
        )
        assert response.status_code == 201, response.text
        return uuid.UUID(response.json()["id"])
    async with admin_session_factory() as session:
        entity = Entity(tenant_id=repository, name=name)
        session.add(entity)
        await session.flush()
        if "item_instance" in kinds:
            session.add(ItemInstance(entity_id=entity.id, tenant_id=repository))
        if "feature_instance" in kinds:
            session.add(FeatureInstance(entity_id=entity.id, tenant_id=repository))
        if "being" in kinds:
            session.add(Being(entity_id=entity.id, tenant_id=repository))
            await session.flush()
        if "character" in kinds:
            session.add(Character(entity_id=entity.id, tenant_id=repository))
        for parent in parents:
            session.add(
                EntityPrototype(entity_id=entity.id, prototype_id=parent, tenant_id=repository)
            )
        await session.commit()
        return entity.id


async def _describe(repository: uuid.UUID, entity_id: uuid.UUID, text: str) -> None:
    async with admin_session_factory() as session:
        info = Information(
            tenant_id=repository,
            entity_id=entity_id,
            title="Lore",
            type="description",
            is_public=True,
        )
        session.add(info)
        await session.flush()
        payload = Payload(tenant_id=repository, information_id=info.id, order=0)
        session.add(payload)
        await session.flush()
        session.add(
            PayloadDescription(
                payload_id=payload.id, tenant_id=repository, locale="en-US", content=text
            )
        )
        await session.commit()


async def _stat(repository: uuid.UUID, entity_id: uuid.UUID, weight: uuid.UUID, value: int) -> None:
    async with admin_session_factory() as session:
        row = await session.get(EntityStat, (entity_id, weight))
        if row is None:
            session.add(
                EntityStat(
                    entity_id=entity_id,
                    stat_definition_id=weight,
                    tenant_id=repository,
                    value_int=value,
                )
            )
        else:
            row.value_int = value
        await session.commit()


async def _share(author: Actor, repository: uuid.UUID, *libraries: uuid.UUID) -> None:
    for library in libraries:
        response = await author.put(f"/tenants/{repository}/subscribers/{library}")
        assert response.status_code in (200, 201), response.text


async def _scene(
    raw_client: AsyncClient, jwks: FakeJwksServer, kinds: tuple[str, ...], *, bridge: bool
) -> _Scene:
    """Armoury, with a stat (Weight), a bare parent (Base) and Alpha, the entry under test: of
    `kinds`, with Base as its parent, a Weight of 5, a link name and a note. Published, and
    copied by a library, directly or - in a bridge - through a bridge that copied it, added a
    parent of its own to Alpha, and was published and copied in turn."""
    author = await make_actor(raw_client, jwks, "author")
    gm = await make_actor(raw_client, jwks, "gm")
    repository = await author.create_tenant("Armoury", kind="repository")
    table = await gm.create_tenant("My Table")
    tenants = [table, repository]
    async with admin_session_factory() as session:
        group = StatGroup(tenant_id=repository, name="Body")
        session.add(group)
        await session.flush()
        weight = StatDefinition(
            tenant_id=repository,
            stat_group_id=group.id,
            name="Weight",
            value_type=StatValueType.INT,
        )
        session.add(weight)
        await session.commit()
        weight_id = weight.id
    base = await _make(author, repository, "Base", (), [])
    alpha = await _make(author, repository, "Alpha", kinds, [base])
    await _stat(repository, alpha, weight_id, 5)
    await _describe(repository, alpha, "An old thing.")
    scene = _Scene(
        author, gm, repository, table, None, weight_id, {"Base": base, "Alpha": alpha}, tenants
    )
    await _share(author, repository, table)
    await scene.publish()
    if not bridge:
        copied = await gm.post(f"/tenants/{table}/repositories/{repository}/copy", json={})
        assert copied.status_code == 201, copied.text
        return scene

    bridge_id = await author.create_tenant("Armoury 5e", kind="repository")
    tenants.append(bridge_id)
    scene.bridge = bridge_id
    await _share(author, repository, bridge_id)
    taken = await author.post(f"/tenants/{bridge_id}/repositories/{repository}/copy", json={})
    assert taken.status_code == 201, taken.text
    async with admin_session_factory() as session:
        copy_of_alpha = (
            await session.scalars(
                select(Entity.id).where(Entity.tenant_id == bridge_id, Entity.name == "Alpha")
            )
        ).one()
        silvered = Entity(tenant_id=bridge_id, name="Silvered")
        session.add(silvered)
        await session.flush()
        session.add(Item(entity_id=silvered.id, tenant_id=bridge_id))
        session.add(
            EntityPrototype(entity_id=copy_of_alpha, prototype_id=silvered.id, tenant_id=bridge_id)
        )
        await session.commit()
    await _share(author, bridge_id, table)
    await scene.publish(bridge_id)
    copied = await gm.post(f"/tenants/{table}/repositories/{bridge_id}/copy", json={})
    assert copied.status_code == 201, copied.text
    return scene


async def _marker_counts(tenant_id: uuid.UUID) -> dict[str, int]:
    async with admin_session_factory() as session:
        return {
            kind: (
                await session.scalar(
                    select(func.count()).select_from(model).where(model.tenant_id == tenant_id)
                )
            )
            or 0
            for kind, model in (
                ("item", Item),
                ("item_instance", ItemInstance),
                ("feature", Feature),
                ("feature_instance", FeatureInstance),
                ("being", Being),
                ("character", Character),
            )
        }
