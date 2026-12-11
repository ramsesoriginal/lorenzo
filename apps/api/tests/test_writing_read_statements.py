"""ADR 0556: what an outline read and a composition write cost in statements.

The bounds are the measured counts with a little room. They fail when library-wide work comes back
(every Scene telling or every visible entry of the library listed for one outline, who-sees-what
worked out again for each check), not when someone adds a statement of their own. The library has
sixty other Scenes, so a list of the library's would show.
"""

import time
from collections.abc import Iterator
from contextlib import contextmanager

from _author_world import make_world
from _fake_jwks import FakeJwksServer
from httpx import AsyncClient
from sqlalchemy import event

from lorenzo_api.db import engine

OUTLINE_READ = 50
COMPOSITION_WRITE = 130


@contextmanager
def _statements() -> Iterator[list[str]]:
    seen: list[str] = []

    def record(conn, cursor, statement, parameters, context, executemany):  # type: ignore[no-untyped-def]
        seen.append(statement)

    event.listen(engine.sync_engine, "before_cursor_execute", record)
    try:
        yield seen
    finally:
        event.remove(engine.sync_engine, "before_cursor_execute", record)


async def test_an_outline_read_and_a_move_cost_what_the_part_holds(
    raw_client: AsyncClient, fake_jwks_server: FakeJwksServer
) -> None:
    world = await make_world(raw_client, fake_jwks_server)
    try:
        author = world.author
        base = f"/tenants/{world.tenant_id}"
        for i in range(60):
            assert (await author.post(base + "/scenes", json={"name": f"Other {i}"})).is_success
        chapter = (await author.post(base + "/writing/chapters", json={"name": "One"})).json()["id"]
        prose = "\n\n".join(f"Paragraph {i}." for i in range(20))
        made = await author.post(
            base + f"/entities/{chapter}/information",
            json={"type": "manuscript", "title": "Manuscript", "content": prose},
        )
        assert made.status_code == 201, made.text
        tellings = []
        for name in ["Dawn", "Noon", "Dusk"]:
            scene = (await author.post(base + "/scenes", json={"name": name})).json()["id"]
            told = await author.post(
                base + "/writing/tellings", json={"name": name, "scene_id": scene}
            )
            tellings.append(told.json()["id"])
        url = base + f"/writing/entries/{chapter}"
        outline = (await author.get(url)).json()
        blocks = [e["id"] for e in outline["elements"]]

        async def compose(version: str, order: list[str]) -> dict:
            put = await raw_client.put(
                url + "/composition",
                headers={**author.headers, "If-Match": version},
                json={"elements": order},
            )
            assert put.status_code == 200, put.text
            return put.json()

        dawn, noon, dusk = tellings
        placed = await compose(
            outline["version"],
            [*blocks[:3], dawn, *blocks[3:8], noon, *blocks[8:12], dusk, *blocks[12:]],
        )

        with _statements() as seen:
            started = time.perf_counter()
            read = await author.get(url)
            took = time.perf_counter() - started
        assert read.status_code == 200
        assert [e["name"] for e in read.json()["elements"] if e["kind"] == "scene_telling"] == [
            "Dawn",
            "Noon",
            "Dusk",
        ]
        print(f"\noutline read: {len(seen)} statements, {took * 1000:.0f} ms")
        assert len(seen) <= OUTLINE_READ, len(seen)

        with _statements() as seen:
            started = time.perf_counter()
            moved = await compose(
                placed["version"],
                [*blocks[:3], noon, *blocks[3:8], dawn, *blocks[8:12], dusk, *blocks[12:]],
            )
            took = time.perf_counter() - started
        assert [e["id"] for e in moved["elements"] if e["kind"] == "scene_telling"] == [
            noon,
            dawn,
            dusk,
        ]
        print(f"composition write: {len(seen)} statements, {took * 1000:.0f} ms")
        assert len(seen) <= COMPOSITION_WRITE, len(seen)
    finally:
        await world.clean_up()
