"""Small manuscript steps the structural-undo tests share (ADR 0543)."""

import uuid
from typing import Any

from _author_world import Actor
from httpx import AsyncClient


async def read(actor: Actor, base: str, id: str) -> dict[str, Any]:
    response = await actor.get(base + f"/writing/entries/{id}")
    assert response.status_code == 200, response.text
    return dict(response.json())


async def write(actor: Actor, base: str, id: str, content: str) -> str:
    """Gives the entry a manuscript with one text, and answers that text's payload id."""
    made = await actor.post(
        base + f"/entities/{id}/information",
        json={"type": "manuscript", "title": "Manuscript", "content": content},
    )
    assert made.status_code == 201, made.text
    return str(made.json()["payloads"][0]["id"])


async def texts(actor: Actor, base: str, id: str) -> dict[str, str]:
    """The entry's manuscript texts, by payload id, in order."""
    entity = (await actor.get(base + f"/entities/{id}")).json()
    return {
        p["id"]: p["content"]
        for i in entity["information"]
        if i["type"] == "manuscript"
        for p in i["payloads"]
    }


async def split(
    raw_client: AsyncClient, actor: Actor, base: str, id: str, payload: str, point: int = 0
) -> tuple[str, str]:
    """Splits one text at one of its split points; answers the new text's id and the undo url."""
    points = (
        await actor.get(base + f"/writing/entries/{id}/payloads/{payload}/split-points")
    ).json()
    second = str(uuid.uuid4())
    url = base + f"/writing/entries/{id}/splits/{uuid.uuid4()}"
    made = await raw_client.post(
        url,
        headers={**actor.headers, "If-Match": points["version"]},
        json={
            "payload_id": payload,
            "second_payload_id": second,
            "offset": points["points"][point]["offset"],
        },
    )
    assert made.status_code == 200, made.text
    return second, url


async def edit(
    raw_client: AsyncClient, actor: Actor, base: str, id: str, payload: str, content: str
) -> None:
    """Saves new words into one text of the entry, as typing on the page does."""
    entity = (await actor.get(base + f"/entities/{id}")).json()
    current = next(
        p
        for i in entity["information"]
        if i["type"] == "manuscript"
        for p in i["payloads"]
        if p["id"] == payload
    )
    saved = await raw_client.patch(
        base + f"/payloads/{payload}",
        headers={**actor.headers, "If-Match": f'W/"{current["updated_at"]}"'},
        json={"content": content},
    )
    assert saved.status_code == 200, saved.text
