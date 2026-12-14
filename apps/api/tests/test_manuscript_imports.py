"""A Writing archive comes back in (ADR 0565): always as a new copy, whole or not at all, with what
it names outside the work linked again where found."""

import hashlib
import io
import json
import uuid
import zipfile
from typing import Any

import pytest
from _admin_db import admin_session_factory
from _author_world import Actor, World, make_world
from _fake_jwks import FakeJwksServer
from httpx import AsyncClient, Response
from sqlalchemy import select

from lorenzo_api.models import (
    Entity,
    Information,
    Knowledge,
    ManuscriptPassage,
    Payload,
    PayloadDescription,
)

PNG = b"\x89PNG\r\n\x1a\n" + b"picture bytes"


async def read(actor: Actor, base: str, id: str) -> dict[str, Any]:
    response = await actor.get(base + f"/writing/entries/{id}")
    assert response.status_code == 200, response.text
    return response.json()


async def put(raw: AsyncClient, actor: Actor, base: str, id: str, what: str, body: object) -> None:
    version = (await read(actor, base, id))["version"]
    done = await raw.put(
        base + f"/writing/entries/{id}/{what}",
        headers={**actor.headers, "If-Match": version},
        json=body,
    )
    assert done.status_code == 200, done.text


async def place(raw: AsyncClient, actor: Actor, base: str, id: str, children: list[str]) -> None:
    view = await read(actor, base, id)
    done = await raw.put(
        base + f"/writing/entries/{id}/composition",
        headers={**actor.headers, "If-Match": view["version"]},
        json={"elements": [el["id"] for el in view["elements"]] + children},
    )
    assert done.status_code == 200, done.text


async def write(actor: Actor, base: str, id: str, content: str) -> dict[str, Any]:
    made = await actor.post(
        base + f"/entities/{id}/information",
        json={"type": "manuscript", "title": "Manuscript", "content": content},
    )
    assert made.status_code == 201, made.text
    return dict(made.json())


async def add_passage(world: World, entry: str, text: str, knower: str) -> None:
    """A passage at the end of the entry, read by one character."""
    async with admin_session_factory() as session:
        info = Information(
            tenant_id=world.tenant_id,
            entity_id=uuid.UUID(entry),
            title="The secret",
            type="manuscript_passage",
            is_public=False,
        )
        session.add(info)
        await session.flush()
        payload = Payload(tenant_id=world.tenant_id, information_id=info.id, order=0)
        session.add(payload)
        await session.flush()
        session.add_all(
            [
                PayloadDescription(
                    payload_id=payload.id, tenant_id=world.tenant_id, locale="en", content=text
                ),
                ManuscriptPassage(
                    information_id=info.id,
                    tenant_id=world.tenant_id,
                    before_payload_id=None,
                    position=99,
                ),
                Knowledge(
                    tenant_id=world.tenant_id,
                    information_id=info.id,
                    knower_entity_id=uuid.UUID(knower),
                ),
            ]
        )
        await session.commit()


async def crier(raw: AsyncClient, world: World) -> dict[str, str]:
    """An issue of a newspaper with every kind of thing an archive holds: a look, a number, a
    Chapter with text, a picture, bylines and a passage, and a telling of a Scene in a slot."""
    actor = world.author
    base = f"/tenants/{world.tenant_id}"
    book = (await actor.post(base + "/writing/books", json={"name": "The Harbour Crier"})).json()
    edition = book["editions"][0]["id"]
    await put(raw, actor, base, edition, "look", {"look": "newspaper"})
    await put(raw, actor, base, edition, "issue-number", {"issue_number": 14})
    orlea = (
        await actor.post(base + "/entities", json={"name": "Orlea", "kinds": ["being"]})
    ).json()["id"]
    chapter = (await actor.post(base + "/writing/chapters", json={"name": "Front page"})).json()[
        "id"
    ]
    text = await write(actor, base, chapter, "# Front page\n\nThe *tide* came in.\n")
    picture = await raw.post(
        base + f"/information/{text['id']}/payloads",
        headers=actor.headers,
        files={"file": ("map.png", PNG, "image/png")},
    )
    assert picture.status_code == 201, picture.text
    await put(
        raw,
        actor,
        base,
        chapter,
        "bylines",
        {"bylines": [{"entity_id": orlea}, {"name": "A friend of the court"}]},
    )
    await add_passage(world, chapter, "Only Orlea knows.", orlea)
    scene = (await actor.post(base + "/scenes", json={"name": "The East Gate"})).json()["id"]
    await write(actor, base, scene, "The gate fell at dawn.")
    telling = (
        await actor.post(
            base + "/writing/tellings",
            json={"name": "The gate", "scene_id": scene, "viewpoint_id": orlea},
        )
    ).json()["id"]
    await place(raw, actor, base, edition, [chapter, telling])
    await put(raw, actor, base, telling, "slot", {"slot": "lead"})
    return {
        "book": book["id"],
        "edition": edition,
        "chapter": chapter,
        "telling": telling,
        "scene": scene,
        "orlea": orlea,
    }


async def export(raw: AsyncClient, actor: Actor, base: str, id: str) -> tuple[dict, bytes]:
    preview = await actor.get(base + f"/writing/entries/{id}/export")
    assert preview.status_code == 200, preview.text
    snapshot = preview.json()
    source = await raw.get(
        base + f"/writing/entries/{id}/export/source",
        headers={**actor.headers, "If-Match": snapshot["version"]},
    )
    assert source.status_code == 200, source.text
    return snapshot, source.content


async def bring_in(
    raw: AsyncClient, actor: Actor, base: str, archive: bytes, into: str | None = None
) -> Response:
    return await raw.post(
        base + "/writing/imports",
        headers=actor.headers,
        files={"file": ("work.zip", archive, "application/zip")},
        data={"into_book_id": into} if into else {},
    )


def shape(snapshot: dict) -> dict:
    """A snapshot without its ids: what a round trip must keep."""
    entries = {e["id"]: e for e in snapshot["entries"]}
    payloads = {p["id"]: p for p in snapshot["payloads"]}

    def block(id: str) -> object:
        p = payloads[id]
        return p["content"] if p["kind"] == "text" else (p["media_type"], p["sha256"])

    def node(id: str) -> dict:
        e = entries[id]
        readers = {x["id"]: x["readers"] for x in e["passages"]}
        elements: list[object] = []
        for el in e["elements"]:
            if el["kind"] == "payload":
                elements.append(block(el["id"]))
            elif el["kind"] == "passage":
                elements.append(("passage", [block(b) for b in el["payloads"]], readers[el["id"]]))
            elif el["kind"] == "coverage":
                target = entries[el["target_id"]]["name"]
                elements.append(
                    ("covers", target, block(el["payload_id"]) if el["payload_id"] else None)
                )
            else:
                elements.append(node(el["id"]))
        return {
            key: e[key]
            for key in (
                "name",
                "kind",
                "look",
                "slot",
                "issue_number",
                "numbering",
                "contents_settings",
                "shows_title",
                "bylines",
                "viewpoint_id",
            )
        } | {"elements": elements}

    return node(snapshot["root_id"])


async def test_an_archive_comes_back_as_a_new_book_and_into_its_own(
    raw_client: AsyncClient, fake_jwks_server: FakeJwksServer
) -> None:
    world = await make_world(raw_client, fake_jwks_server, kind="repository")
    actor = world.author
    base = f"/tenants/{world.tenant_id}"
    try:
        made = await crier(raw_client, world)
        before, archive = await export(raw_client, actor, base, made["edition"])
        assert before["book_name"] == "The Harbour Crier"
        assert before["entries"][0]["look"] == "newspaper"
        telling = next(e for e in before["entries"] if e["id"] == made["telling"])
        # An Author's archive names the Scene and viewpoint it can read (ADR 0565).
        assert telling["scene_id"] == made["scene"]
        assert telling["viewpoint_id"] == made["orlea"]
        with zipfile.ZipFile(io.BytesIO(archive)) as zipped:
            assert "imports it" in zipped.read("README.txt").decode()

        response = await bring_in(raw_client, actor, base, archive)
        assert response.status_code == 201, response.text
        result = response.json()
        summary = result["summary"]
        assert result["name"] == "The Harbour Crier"
        assert summary["chapters"] == 1 and summary["pictures"] == 1
        for key in ("new_scenes", "viewpoints_left_out", "bylines_as_names", "passages_narrowed"):
            assert summary[key] == [], key
        book = await read(actor, base, result["id"])
        assert book["kind"] == "book"
        assert [e["id"] for e in book["editions"]] == [result["open_id"]]

        after, _ = await export(raw_client, actor, base, result["open_id"])
        # Everything came back, under new ids; the telling found its Scene and keeps the text
        # as its own, so the Scene's own text is untouched.
        assert shape(after) == shape(before)
        old_ids = {e["id"] for e in before["entries"]} | {p["id"] for p in before["payloads"]}
        new_ids = {e["id"] for e in after["entries"]} | {p["id"] for p in after["payloads"]}
        assert not old_ids & new_ids
        copied = next(e for e in after["entries"] if e["name"] == "The gate")
        assert copied["scene_id"] == made["scene"] and copied["uses_scene_manuscript"] is False
        assert copied["bylines"] == [] and copied["slot"] == "lead"

        # The original is as it was.
        again, _ = await export(raw_client, actor, base, made["edition"])
        assert again["version"] == before["version"]

        # Into its own Book, as its newest Edition.
        into = await bring_in(raw_client, actor, base, archive, into=made["book"])
        assert into.status_code == 201, into.text
        assert into.json()["id"] == into.json()["open_id"]
        editions = (await read(actor, base, made["book"]))["editions"]
        assert [e["id"] for e in editions][-1] == into.json()["open_id"]
        assert len(editions) == 2

        # Only Authors import.
        refused = await bring_in(raw_client, world.outsider, base, archive)
        assert refused.status_code in {403, 404}, refused.text
    finally:
        await world.clean_up()


async def test_in_another_library_what_isnt_found_is_kept_as_names_or_narrowed(
    raw_client: AsyncClient, fake_jwks_server: FakeJwksServer
) -> None:
    home = await make_world(raw_client, fake_jwks_server, kind="repository")
    away = await make_world(raw_client, fake_jwks_server, kind="repository")
    try:
        made = await crier(raw_client, home)
        _, archive = await export(
            raw_client, home.author, f"/tenants/{home.tenant_id}", made["edition"]
        )
        base = f"/tenants/{away.tenant_id}"
        response = await bring_in(raw_client, away.author, base, archive)
        assert response.status_code == 201, response.text
        summary = response.json()["summary"]
        assert summary["new_scenes"] == ["The gate"]
        assert summary["viewpoints_left_out"] == ["The gate"]
        assert summary["bylines_as_names"] == ["Orlea"]
        assert summary["passages_narrowed"] == ["Front page"]
        after, _ = await export(raw_client, away.author, base, response.json()["open_id"])
        chapter = next(e for e in after["entries"] if e["name"] == "Front page")
        assert [b["name"] for b in chapter["bylines"]] == ["Orlea", "A friend of the court"]
        assert all(b["entity_id"] is None for b in chapter["bylines"])
        readers = chapter["passages"][0]["readers"]
        assert readers == {"everyone": False, "entries": [], "players": []}
        telling = next(e for e in after["entries"] if e["name"] == "The gate")
        # A new Scene holds the text the telling shared, and the telling shares it again.
        assert telling["uses_scene_manuscript"] is True
        assert telling["scene_id"] not in {None, made["scene"]}
        assert telling["viewpoint_id"] is None
        texts = {p["content"] for p in after["payloads"] if p["kind"] == "text"}
        assert "The gate fell at dawn." in texts and "Only Orlea knows." in texts
    finally:
        await home.clean_up()
        await away.clean_up()


def zipped(manifest: dict, files: dict[str, bytes], name: str = "manifest.json") -> bytes:
    output = io.BytesIO()
    with zipfile.ZipFile(output, "w", compression=zipfile.ZIP_DEFLATED) as archive:
        archive.writestr(name, json.dumps(manifest))
        for path, body in files.items():
            archive.writestr(path, body)
    return output.getvalue()


def text(id: str, content: str) -> tuple[dict, dict[str, bytes]]:
    raw = content.encode()
    path = f"text/{id}.lorenzoscript"
    return (
        {
            "id": id,
            "kind": "text",
            "information_id": str(uuid.uuid4()),
            "locale": "en",
            "sha256": hashlib.sha256(raw).hexdigest(),
            "path": path,
        },
        {path: raw},
    )


def carrier_archive() -> tuple[dict, dict[str, bytes]]:
    """A Carrier with its own text, covering a Chapter whole and one of its blocks."""
    carrier, chapter, own, covered = (str(uuid.uuid4()) for _ in range(4))
    first, first_file = text(own, "Bound in sealskin.")
    second, second_file = text(covered, "The first entry.")
    manifest = {
        "format": "lorenzo-writing/1",
        "root_id": carrier,
        "entries": [
            {
                "id": carrier,
                "name": "The Logbook",
                "kind": "carrier",
                "elements": [
                    {"id": own, "kind": "payload"},
                    {"id": str(uuid.uuid4()), "kind": "coverage", "target_id": chapter},
                    {
                        "id": str(uuid.uuid4()),
                        "kind": "coverage",
                        "target_id": chapter,
                        "payload_id": covered,
                    },
                ],
            },
            {
                "id": chapter,
                "name": "Day one",
                "kind": "chapter",
                "elements": [{"id": covered, "kind": "payload"}],
            },
        ],
        "payloads": [first, second],
    }
    return manifest, first_file | second_file


async def test_a_carrier_and_its_coverage_come_back(
    raw_client: AsyncClient, fake_jwks_server: FakeJwksServer
) -> None:
    world = await make_world(raw_client, fake_jwks_server, kind="repository")
    actor = world.author
    base = f"/tenants/{world.tenant_id}"
    try:
        manifest, files = carrier_archive()
        response = await bring_in(raw_client, actor, base, zipped(manifest, files))
        assert response.status_code == 201, response.text
        result = response.json()
        assert result["id"] == result["open_id"] and result["name"] == "The Logbook"
        after, _ = await export(raw_client, actor, base, result["id"])
        assert shape(after)["elements"] == [
            "Bound in sealskin.",
            ("covers", "Day one", None),
            ("covers", "Day one", "The first entry."),
        ]
        # A Carrier isn't an Edition: it can't go into a Book.
        book = (await actor.post(base + "/writing/books", json={"name": "Shelf"})).json()["id"]
        into = await bring_in(raw_client, actor, base, zipped(manifest, files), into=book)
        assert into.status_code == 422, into.text
        assert "holds a Carrier, not an Edition" in into.text
    finally:
        await world.clean_up()


async def test_an_archive_that_isnt_right_is_refused_whole(
    raw_client: AsyncClient, fake_jwks_server: FakeJwksServer, monkeypatch: pytest.MonkeyPatch
) -> None:
    from lorenzo_api import manuscript_import

    world = await make_world(raw_client, fake_jwks_server, kind="repository")
    actor = world.author
    base = f"/tenants/{world.tenant_id}"
    try:
        manifest, files = carrier_archive()

        async def refused(archive: bytes, words: str) -> None:
            response = await bring_in(raw_client, actor, base, archive)
            assert response.status_code == 422, response.text
            assert words in response.json()["detail"], response.text

        await refused(b"not a zip at all", "isn't a Writing archive")
        await refused(zipped(manifest, files, name="other.json"), "isn't a Writing archive")
        await refused(zipped({**manifest, "format": "lorenzo-writing/2"}, files), "newer Lorenzo")
        changed = {path: body + b"!" for path, body in files.items()}
        await refused(zipped(manifest, changed), "doesn't match its checksum")
        await refused(zipped(manifest, {}), "is missing")
        looped = json.loads(json.dumps(manifest))
        chapter = looped["entries"][1]
        chapter["elements"].append({"id": chapter["id"], "kind": "chapter"})
        await refused(zipped(looped, files), "damaged")
        monkeypatch.setattr(manuscript_import, "MAX_ARCHIVE_BYTES", 10)
        await refused(zipped(manifest, files), "too large")
        # Nothing was made by any of them.
        async with admin_session_factory() as session:
            names = await session.scalars(
                select(Entity.name).where(Entity.tenant_id == world.tenant_id)
            )
            assert "The Logbook" not in set(names)
    finally:
        await world.clean_up()
