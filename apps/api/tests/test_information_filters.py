"""ADR 0551: the tenant-wide information list and its filters, with RFC 0029's acceptance queries
Q1 to Q4 answered by kind lists."""

import uuid
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from _admin_db import admin_session_factory
from conftest import delete_tenant, make_character, make_plain_participant, make_tenant
from httpx import AsyncClient
from sqlalchemy import select, update

from lorenzo_api.models import (
    Character,
    CharacterPlayer,
    Entity,
    Information,
    InformationVerdict,
    Item,
    Membership,
    MembershipRole,
    Player,
)

OUTCOMES = ("unresolved", "confirmed", "refuted", "partial", "moot", "contested")


@asynccontextmanager
async def _tenant(user_id: uuid.UUID) -> AsyncIterator[uuid.UUID]:
    tenant = await make_tenant(user_id)
    try:
        yield tenant
    finally:
        await delete_tenant(tenant)


class World:
    def __init__(self, client: AsyncClient, tenant: uuid.UUID) -> None:
        self.client, self.tenant = client, tenant
        self.base = f"/tenants/{tenant}"

    async def make(self) -> None:
        async with admin_session_factory() as session:
            crown = Entity(tenant_id=self.tenant, name="The crown")
            session.add(crown)
            await session.flush()
            session.add(Item(entity_id=crown.id, tenant_id=self.tenant))
            mira = await make_character(session, tenant_id=self.tenant, name="Mira")
            tobin = await make_character(session, tenant_id=self.tenant, name="Tobin")
            await session.commit()
            self.crown, self.mira, self.tobin = crown.id, mira.entity_id, tobin.entity_id

    async def info(
        self,
        title: str,
        kind: str | None = None,
        *,
        on: uuid.UUID | None = None,
        knowers: dict[uuid.UUID, int | None] | None = None,
        someone_else: bool = False,
    ) -> str:
        response = await self.client.post(
            f"{self.base}/entities/{on or self.crown}/information",
            json={
                "title": title,
                "type": "note",
                "is_public": False,
                "content": title,
                "epistemic_kind": kind,
            },
        )
        assert response.status_code == 201, response.text
        info = str(response.json()["id"])
        for knower, confidence in (knowers or {}).items():
            body = {} if confidence is None else {"confidence": confidence}
            put = await self.client.put(
                f"{self.base}/information/{info}/knowers/{knower}", json=body
            )
            assert put.status_code == 200, put.text
        if someone_else:
            async with admin_session_factory() as session:
                await session.execute(
                    update(Information)
                    .where(Information.id == uuid.UUID(info))
                    .values(created_by=None)
                )
                await session.commit()
        return info

    async def verdict(self, claim: str, evidence: str, verdict: str) -> None:
        response = await self.client.post(
            f"{self.base}/information/{claim}/verdicts",
            json={"evidence_information_id": evidence, "verdict": verdict},
        )
        assert response.status_code == 201, response.text

    async def ids(self, path: str, **query: object) -> set[str]:
        response = await self.client.get(f"{self.base}{path}", params=query)
        assert response.status_code == 200, response.text
        return {row["id"] for row in response.json()["items"]}


async def _play_mira(world: World, user: uuid.UUID) -> None:
    await make_plain_participant(world.tenant, user)
    async with admin_session_factory() as session:
        player = await session.scalar(
            select(Player).where(Player.tenant_id == world.tenant, Player.user_id == user)
        )
        assert player is not None
        await session.execute(
            update(Character)
            .where(Character.entity_id == world.mira)
            .values(owner_player_id=player.id)
        )
        session.add(
            CharacterPlayer(
                character_entity_id=world.mira, player_id=player.id, tenant_id=world.tenant
            )
        )
        await session.commit()


async def _own_again(world: World, user: uuid.UUID) -> None:
    async with admin_session_factory() as session:
        session.add(Membership(tenant_id=world.tenant, user_id=user, role=MembershipRole.OWNER))
        await session.commit()


async def _outcome_parity(world: World) -> None:
    """The outcome filter and /links give every visible row the same outcome."""
    by_filter: dict[str, str] = {}
    for outcome in OUTCOMES:
        for info in await world.ids("/information", outcome=outcome, size=100):
            assert info not in by_filter, info
            by_filter[info] = outcome
    for info, outcome in by_filter.items():
        links = await world.client.get(f"{world.base}/information/{info}/links")
        assert links.json()["outcome"] == outcome, info


async def test_the_four_queries_and_who_may_ask_them(
    client: AsyncClient, test_user_id: uuid.UUID
) -> None:
    async with _tenant(test_user_id) as tenant:
        w = World(client, tenant)
        await w.make()
        m, t = w.mira, w.tobin
        heard = await w.info("The crown is cursed", "Rumor", knowers={m: 20}, someone_else=True)
        tavern = await w.info(
            "The crown is fake", "tavern talk", knowers={m: 80}, someone_else=True
        )
        not_heard = await w.info(
            "The crown was stolen", "rumor", knowers={t: 50}, someone_else=True
        )
        plain = await w.info("The crown is heavy", knowers={m: 10}, someone_else=True)
        came_true = await w.info("The Duke has it", "Guess", on=m, knowers={m: None})
        wrong = await w.info("The Queen has it", "guess", on=m, knowers={m: None})
        gm_truth = await w.info("GM: the Duke has it", someone_else=True)
        shown = await w.info("The Queen was abroad", knowers={m: None}, someone_else=True)
        prophecy = await w.info("The crown returns", "Prophecy", knowers={m: 40}, someone_else=True)
        disputed = await w.info("The crown is gold", "rumor", knowers={m: 60}, someone_else=True)
        await w.verdict(came_true, gm_truth, "confirms")
        await w.verdict(wrong, shown, "refutes")
        await w.verdict(disputed, gm_truth, "confirms")
        # A second chain, written by someone who could not see the first (ADR 0549: two heads
        # that cannot see each other are contested).
        async with admin_session_factory() as session:
            session.add(
                InformationVerdict(
                    tenant_id=tenant,
                    claim_information_id=uuid.UUID(disputed),
                    evidence_information_id=uuid.UUID(shown),
                    verdict="refutes",
                )
            )
            await session.commit()

        # As the GM. Q2: which of my guesses came true.
        assert await w.ids(
            "/information", epistemic_kind="GUESS", authored_by="me", outcome="confirmed"
        ) == {came_true}
        assert await w.ids("/information", outcome="contested") == {disputed}
        kinds = (await client.get(f"{w.base}/information/epistemic-kinds")).json()
        assert kinds[0] == {"kind": "rumor", "count": 3}
        assert {"kind": "Guess", "count": 2} in kinds
        await _outcome_parity(w)

        await _play_mira(w, test_user_id)
        # Q1: every rumour Mira has heard about the crown.
        assert await w.ids(
            f"/entities/{w.crown}/information",
            epistemic_kind=["rumor", "Tavern Talk"],
            known_by=str(m),
        ) == {heard, tavern, disputed}
        # Q2 for the player: the GM's proof is hidden, so her guess is still open.
        assert await w.ids("/information", epistemic_kind="guess", outcome="confirmed") == set()
        assert await w.ids("/information", epistemic_kind="guess", outcome="unresolved") == {
            came_true
        }
        assert await w.ids("/information", epistemic_kind="guess", outcome="refuted") == {wrong}
        # Q3: every unresolved prophecy, over the characters she plays.
        assert await w.ids(
            "/information", epistemic_kind="prophecy", outcome="unresolved", known_by=str(m)
        ) == {prophecy}
        # Q4: what Mira believes with low confidence; unstated confidences never match.
        assert await w.ids("/information", known_by=str(m), confidence_max=30) == {heard, plain}
        assert await w.ids("/information", known_by=str(m), confidence_min=60) == {
            tavern,
            disputed,
        }
        # The disputed rumour is refuted for her: she sees only one of its two verdicts.
        assert disputed in await w.ids("/information", outcome="refuted")
        assert not_heard not in await w.ids("/information", epistemic_kind="rumor")
        kinds = (await client.get(f"{w.base}/information/epistemic-kinds")).json()
        # "Rumor" once and "rumor" once: the tie goes to the first alphabetically.
        assert {"kind": "Rumor", "count": 2} in kinds
        await _outcome_parity(w)

        # Who knows what is a secret: Tobin is not hers to ask about.
        refused = await client.get(f"{w.base}/information", params={"known_by": str(t)})
        assert refused.status_code == 404
        unknown = await client.get(f"{w.base}/information", params={"known_by": str(uuid.uuid4())})
        assert unknown.status_code == 404
        alone = await client.get(f"{w.base}/information", params={"confidence_max": 30})
        assert alone.status_code == 422

        await _own_again(w, test_user_id)
        assert await w.ids("/information", known_by=str(t)) == {not_heard}


async def test_the_list_is_newest_first_and_never_counts_hidden_rows(
    client: AsyncClient, test_user_id: uuid.UUID
) -> None:
    async with _tenant(test_user_id) as tenant:
        w = World(client, tenant)
        await w.make()
        first = await w.info("First", knowers={w.mira: None}, someone_else=True)
        await w.info("Hidden", someone_else=True)
        last = await w.info("Last", knowers={w.mira: None}, someone_else=True)
        await _play_mira(w, test_user_id)
        page = (await client.get(f"{w.base}/information", params={"size": 1})).json()
        assert page["total"] == 2
        assert [row["id"] for row in page["items"]] == [last]
        second = (await client.get(f"{w.base}/information", params={"size": 1, "page": 2})).json()
        assert [row["id"] for row in second["items"]] == [first]
