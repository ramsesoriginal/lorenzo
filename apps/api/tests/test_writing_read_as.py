"""Read as (ADR 0569, R1): someone who may write a work reads it as one of the readers its Share
names, and gets what that reader gets, worked out by the same gate as the reader's own sign-in."""

import itertools
import uuid

from _admin_db import admin_session_factory
from _author_world import Actor, World, make_world
from _fake_jwks import FakeJwksServer
from conftest import make_campaign, make_character
from httpx import AsyncClient
from sqlalchemy import update
from test_manuscript_passages import write

from lorenzo_api.information_visibility import InformationVisibility, reading_as
from lorenzo_api.models import (
    CharacterPlayer,
    Entity,
    EntityAudience,
    EntityKnowledge,
    GroupMember,
    Information,
    Knowledge,
    ManuscriptPassage,
    Payload,
    PayloadDescription,
    Player,
)


def visibility(**fields: object) -> InformationVisibility:
    base: dict[str, object] = {
        "is_orga": False,
        "is_admin": False,
        "player_ids": frozenset(),
        "knower_entity_ids": frozenset(),
        "gm_reachable_entity_ids": frozenset(),
    }
    return InformationVisibility(**{**base, **fields})  # type: ignore[arg-type]


def info(*knowers: uuid.UUID, public: bool = False) -> Information:
    row = Information(id=uuid.uuid4(), entity_id=uuid.uuid4(), is_public=public)
    row.knowledge_links = [Knowledge(knower_entity_id=k) for k in knowers]
    return row


def test_a_reader_reads_one_of_its_ways_and_never_more_than_the_caller() -> None:
    a, b, group, hidden = uuid.uuid4(), uuid.uuid4(), uuid.uuid4(), uuid.uuid4()
    admin = visibility(is_admin=True)
    member_a = visibility(
        knower_entity_ids=frozenset({a, group}), hidden_entry_ids=frozenset({hidden})
    )
    member_b = visibility(knower_entity_ids=frozenset({b, group}))
    itself = visibility(knower_entity_ids=frozenset({group}), hidden_entry_ids=frozenset({hidden}))
    crew = reading_as(((itself,), (member_a, member_b)), admin)
    assert crew.can_see(info(group)) and crew.can_see(info(public=True))
    assert crew.can_see(info(a, b)) and not crew.can_see(info(a))
    # Hidden from the group itself and from one member: hidden from the group's reader.
    assert not crew.can_see_entry(hidden)
    # A caller who doesn't read a row doesn't get it read as anyone.
    player = visibility(knower_entity_ids=frozenset({b}))
    narrow = reading_as(((member_a,),), player)
    assert not narrow.can_see(info(a)) and narrow.can_see(info(a, b))
    assert not narrow.is_admin and not narrow.author_sees_all


# Each passage after the last one made, in the order a test makes them.
_POSITIONS = itertools.count(100)


async def passage(world: World, entry: str, text: str, *knowers: uuid.UUID) -> str:
    """A passage at the end of the entry's text, read by the characters and groups named."""
    async with admin_session_factory() as session:
        row = Information(
            tenant_id=world.tenant_id,
            entity_id=uuid.UUID(entry),
            title="Passage",
            type="manuscript_passage",
            is_public=False,
        )
        session.add(row)
        await session.flush()
        block = Payload(tenant_id=world.tenant_id, information_id=row.id, order=0)
        session.add(block)
        await session.flush()
        session.add_all(
            [
                PayloadDescription(
                    payload_id=block.id, tenant_id=world.tenant_id, locale="en", content=text
                ),
                ManuscriptPassage(
                    information_id=row.id,
                    tenant_id=world.tenant_id,
                    before_payload_id=None,
                    position=next(_POSITIONS),
                ),
                *(
                    Knowledge(tenant_id=world.tenant_id, information_id=row.id, knower_entity_id=k)
                    for k in knowers
                ),
            ]
        )
        await session.commit()
        return str(row.id)


async def table(world: World, work: str) -> dict[str, uuid.UUID]:
    """The outsider plays Mira; Tobi is another character; Mira and Tobi are the crew. The work is
    shared with the outsider's player, Tobi and the crew, on the entry and on its text."""
    async with admin_session_factory() as session:
        campaign = await make_campaign(session, tenant_id=world.tenant_id)
        player = Player(
            tenant_id=world.tenant_id, campaign_id=campaign.id, user_id=world.outsider.user_id
        )
        session.add(player)
        await session.flush()
        mira = await make_character(session, tenant_id=world.tenant_id, name="Mira")
        tobi = await make_character(session, tenant_id=world.tenant_id, name="Tobi")
        crew = Entity(tenant_id=world.tenant_id, name="The crew")
        session.add(crew)
        await session.flush()
        session.add_all(
            [
                CharacterPlayer(
                    tenant_id=world.tenant_id,
                    player_id=player.id,
                    character_entity_id=mira.entity_id,
                ),
                *(
                    GroupMember(
                        tenant_id=world.tenant_id,
                        group_entity_id=crew.id,
                        character_entity_id=member,
                    )
                    for member in (mira.entity_id, tobi.entity_id)
                ),
            ]
        )
        session.add(EntityAudience(entity_id=crew.id, tenant_id=world.tenant_id, is_public=True))
        manuscript = await session.scalar(
            update(Information)
            .where(Information.entity_id == uuid.UUID(work), Information.type == "manuscript")
            .values(is_public=False)
            .returning(Information.id)
        )
        assert manuscript is not None
        for knower in (
            dict(knower_player_id=player.id),
            {"knower_entity_id": tobi.entity_id},
            {"knower_entity_id": crew.id},
        ):
            session.add(
                EntityKnowledge(tenant_id=world.tenant_id, entity_id=uuid.UUID(work), **knower)
            )
            session.add(Knowledge(tenant_id=world.tenant_id, information_id=manuscript, **knower))
        await session.commit()
        return {
            "player": player.id,
            "mira": mira.entity_id,
            "tobi": tobi.entity_id,
            "crew": crew.id,
            "manuscript": manuscript,
        }


async def copy_of(actor: Actor, base: str, work: str, reader: str | None = None) -> list[str]:
    """The texts the reader's copy holds, in order, from the outline and its texts."""
    params = {"as": reader} if reader else {}
    outline = await actor.get(base + f"/writing/entries/{work}", params=params)
    assert outline.status_code == 200, outline.text
    texts = await actor.get(base + f"/writing/entries/{work}/texts", params=params)
    assert texts.status_code == 200, texts.text
    if reader:
        for read in (outline, texts):
            assert read.headers["cache-control"] == "private, no-store"
    (item,) = texts.json()["items"]
    passages = [e["id"] for e in outline.json()["elements"] if e["kind"] == "passage"]
    shown = [t["content"] for t in item["texts"]]
    assert len({t["passage_id"] for t in item["texts"]} - {None}) == len(passages)
    return shown


async def test_a_writer_reads_a_work_as_each_of_its_readers(
    raw_client: AsyncClient, fake_jwks_server: FakeJwksServer
) -> None:
    world = await make_world(raw_client, fake_jwks_server)
    author, player = world.author, world.outsider
    base = f"/tenants/{world.tenant_id}"
    try:
        work = (await author.post(base + "/writing/chapters", json={"name": "Letters"})).json()[
            "id"
        ]
        await write(author, base, work, "The court read every letter.")
        ids = await table(world, work)
        await passage(world, work, "Only for Mira.", ids["mira"])
        await passage(world, work, "For the crew.", ids["crew"])
        await passage(world, work, "For Tobi alone.", ids["tobi"])
        await passage(world, work, "For Mira and Tobi.", ids["mira"], ids["tobi"])
        everything = await copy_of(author, base, work)
        assert len(everything) == 5

        # As the player: exactly what their own sign-in reads.
        own = await copy_of(player, base, work)
        assert own == [
            "The court read every letter.",
            "Only for Mira.",
            "For the crew.",
            "For Mira and Tobi.",
        ]
        assert await copy_of(author, base, work, f"player:{ids['player']}") == own
        # As a character: what names it or its groups.
        assert await copy_of(author, base, work, f"entry:{ids['tobi']}") == [
            "The court read every letter.",
            "For the crew.",
            "For Tobi alone.",
            "For Mira and Tobi.",
        ]
        # As a group: what names it, or what all of its members read.
        assert await copy_of(author, base, work, f"entry:{ids['crew']}") == [
            "The court read every letter.",
            "For the crew.",
            "For Mira and Tobi.",
        ]

        readers = await author.get(base + f"/writing/entries/{work}/readers")
        assert readers.status_code == 200, readers.text
        assert readers.headers["cache-control"] == "private, no-store"
        assert [(r["kind"], r["reader"], r["members"]) for r in readers.json()] == [
            ("player", f"player:{ids['player']}", []),
            ("character", f"entry:{ids['tobi']}", []),
            ("group", f"entry:{ids['crew']}", ["Mira", "Tobi"]),
        ]

        # Only those who write the work ask, and only as one of its readers.
        url = base + f"/writing/entries/{work}"
        refused = await player.get(url, params={"as": f"player:{ids['player']}"})
        assert refused.status_code == 403, refused.text
        assert (await player.get(url + "/readers")).status_code == 403
        for reader in (
            f"entry:{ids['mira']}",
            f"player:{uuid.uuid4()}",
            "everyone",
            "someone",
            "entry:not-an-id",
        ):
            for path in ("", "/texts"):
                got = await author.get(url + path, params={"as": reader})
                assert got.status_code == 422, (reader, path, got.text)

        # Shared with everyone, the work reads as anyone in the library: its public text only.
        async with admin_session_factory() as session:
            audience = await session.get(EntityAudience, uuid.UUID(work))
            assert audience is not None
            audience.is_public = True
            await session.execute(
                update(Information)
                .where(Information.id == ids["manuscript"])
                .values(is_public=True)
            )
            await session.commit()
        assert await copy_of(author, base, work, "everyone") == ["The court read every letter."]
        assert (await author.get(url + "/readers")).json()[0]["reader"] == "everyone"
        # Named no more, the player still reads the work through the crew Mira is in, and is no
        # longer one of the readers that `as` takes.
        async with admin_session_factory() as session:
            audience = await session.get(EntityAudience, uuid.UUID(work))
            assert audience is not None
            audience.is_public = False
            # Share names readers on the work and on its manuscript alike.
            await session.execute(
                EntityKnowledge.__table__.delete().where(
                    EntityKnowledge.entity_id == uuid.UUID(work),
                    EntityKnowledge.knower_player_id == ids["player"],
                )
            )
            await session.execute(
                Knowledge.__table__.delete().where(
                    Knowledge.information_id == ids["manuscript"],
                    Knowledge.knower_player_id == ids["player"],
                )
            )
            await session.commit()
        assert (await player.get(url)).status_code == 200
        assert (await author.get(url, params={"as": f"player:{ids['player']}"})).status_code == 422
        assert (await author.get(url, params={"as": f"entry:{ids['tobi']}"})).status_code == 200
    finally:
        await world.clean_up()
