"""ADR 0549: verdicts and derivations between information rows, and a claim's outcome, derived
for each caller from the verdicts they can see."""

import uuid
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from _admin_db import admin_session_factory
from _content_fixtures import full_content
from conftest import (
    delete_tenant,
    make_character,
    make_opted_out_admin,
    make_plain_participant,
    make_tenant,
)
from httpx import AsyncClient
from sqlalchemy import delete, select, update

from lorenzo_api import release_document as rd
from lorenzo_api.models import (
    AuditLog,
    Character,
    CharacterPlayer,
    Entity,
    Information,
    Item,
    Membership,
    MembershipRole,
    Player,
    TenantAdminCampaignOptOut,
)
from lorenzo_api.repository_content import VerdictData


@asynccontextmanager
async def _tenant(user_id: uuid.UUID) -> AsyncIterator[uuid.UUID]:
    tenant = await make_tenant(user_id)
    try:
        yield tenant
    finally:
        await delete_tenant(tenant)


async def _world(tenant: uuid.UUID) -> tuple[uuid.UUID, uuid.UUID]:
    """The Duke's cellar (an item) and Mira (a character)."""
    async with admin_session_factory() as session:
        duke = Entity(tenant_id=tenant, name="The Duke's cellar")
        session.add(duke)
        await session.flush()
        session.add(Item(entity_id=duke.id, tenant_id=tenant))
        mira = await make_character(session, tenant_id=tenant, name="Mira")
        await session.commit()
        return duke.id, mira.entity_id


async def _info(
    client: AsyncClient, tenant: uuid.UUID, entity: uuid.UUID, title: str, *, public: bool = False
) -> str:
    response = await client.post(
        f"/tenants/{tenant}/entities/{entity}/information",
        json={"title": title, "type": "note", "is_public": public, "content": title},
    )
    assert response.status_code == 201, response.text
    return str(response.json()["id"])


async def _play_mira(tenant: uuid.UUID, user: uuid.UUID, mira: uuid.UUID) -> None:
    """The test user stops being an owner and plays Mira."""
    await make_plain_participant(tenant, user)
    async with admin_session_factory() as session:
        player = await session.scalar(
            select(Player).where(Player.tenant_id == tenant, Player.user_id == user)
        )
        assert player is not None
        await session.execute(
            update(Character).where(Character.entity_id == mira).values(owner_player_id=player.id)
        )
        session.add(
            CharacterPlayer(character_entity_id=mira, player_id=player.id, tenant_id=tenant)
        )
        await session.commit()


async def _own_again(tenant: uuid.UUID, user: uuid.UUID) -> None:
    async with admin_session_factory() as session:
        session.add(Membership(tenant_id=tenant, user_id=user, role=MembershipRole.OWNER))
        await session.commit()


async def _actions(tenant: uuid.UUID) -> list[str]:
    async with admin_session_factory() as session:
        return list(
            await session.scalars(
                select(AuditLog.action)
                .where(AuditLog.tenant_id == tenant, AuditLog.action.like("information.verdict_%"))
                .order_by(AuditLog.created_at)
            )
        )


async def test_a_verdict_settles_a_claim_for_whoever_sees_both_rows(
    client: AsyncClient, test_user_id: uuid.UUID
) -> None:
    async with _tenant(test_user_id) as tenant:
        duke, mira = await _world(tenant)
        rumour = await _info(client, tenant, duke, "Gold flows from the cellar")
        truth = await _info(client, tenant, duke, "It is smuggled wine")
        base = f"/tenants/{tenant}"
        assert (await client.put(f"{base}/information/{rumour}/knowers/{mira}")).status_code == 200
        etag = (await client.get(f"{base}/information/{rumour}")).headers["ETag"]

        links = (await client.get(f"{base}/information/{rumour}/links")).json()
        assert links["outcome"] == "unresolved"

        created = await client.post(
            f"{base}/information/{rumour}/verdicts",
            json={"evidence_information_id": truth, "verdict": "refutes"},
        )
        assert created.status_code == 201, created.text
        first = created.json()
        assert first["supersedes_verdict_id"] is None
        assert (await client.get(f"{base}/information/{rumour}")).headers["ETag"] == etag

        links = (await client.get(f"{base}/information/{rumour}/links")).json()
        assert links["outcome"] == "refuted"
        assert [v["id"] for v in links["verdicts_on_claim"]] == [first["id"]]
        as_evidence = (await client.get(f"{base}/information/{truth}/links")).json()
        assert [v["id"] for v in as_evidence["verdicts_as_evidence"]] == [first["id"]]
        assert as_evidence["outcome"] == "unresolved"

        again = await client.post(
            f"{base}/information/{rumour}/verdicts",
            json={"evidence_information_id": truth, "verdict": "confirms"},
        )
        assert again.status_code == 409
        assert again.json()["type"].endswith("verdict-exists")

        later = await _info(client, tenant, duke, "The wine was gold all along")
        second = await client.post(
            f"{base}/information/{rumour}/verdicts",
            json={
                "evidence_information_id": later,
                "verdict": "confirms",
                "supersedes_verdict_id": first["id"],
            },
        )
        assert second.status_code == 201, second.text
        assert second.json()["supersedes_verdict_id"] == first["id"]
        assert (await client.get(f"{base}/information/{rumour}/links")).json()[
            "outcome"
        ] == "confirmed"

        # The chain does not fork: the first verdict is no longer the head.
        fork = await client.post(
            f"{base}/information/{rumour}/verdicts",
            json={
                "evidence_information_id": later,
                "verdict": "moot",
                "supersedes_verdict_id": first["id"],
            },
        )
        assert fork.status_code == 409

        # The player who knows the rumour sees neither GM-only row, so nothing is settled.
        await _play_mira(tenant, test_user_id, mira)
        seen = (await client.get(f"{base}/information/{rumour}/links")).json()
        assert seen == {
            "outcome": "unresolved",
            "verdicts_on_claim": [],
            "verdicts_as_evidence": [],
            "derived_from": [],
            "retold_by": [],
        }
        assert (await client.get(f"{base}/information/{truth}/links")).status_code == 404
        await _own_again(tenant, test_user_id)

        # Verdicts come off the top of the stack.
        refused = await client.delete(f"{base}/information-verdicts/{first['id']}")
        assert refused.status_code == 409
        assert refused.json()["type"].endswith("epistemic-link-in-use")
        assert (
            await client.delete(f"{base}/information-verdicts/{second.json()['id']}")
        ).status_code == 204
        assert (await client.get(f"{base}/information/{rumour}/links")).json()[
            "outcome"
        ] == "refuted"
        assert await _actions(tenant) == [
            "information.verdict_created",
            "information.verdict_created",
            "information.verdict_deleted",
        ]


async def test_visible_heads_that_disagree_are_contested_and_hidden_links_are_skipped(
    client: AsyncClient, test_user_id: uuid.UUID
) -> None:
    async with _tenant(test_user_id) as tenant:
        duke, mira = await _world(tenant)
        base = f"/tenants/{tenant}"
        claim = await _info(client, tenant, mira, "The Duke smuggles", public=True)
        seen_by_mira = await _info(client, tenant, mira, "Mira saw the barrels")
        hidden = await _info(client, tenant, duke, "GM: the barrels were empty")
        assert (
            await client.put(f"{base}/information/{seen_by_mira}/knowers/{mira}")
        ).status_code == 200
        root = (
            await client.post(
                f"{base}/information/{claim}/verdicts",
                json={"evidence_information_id": seen_by_mira, "verdict": "confirms"},
            )
        ).json()
        hidden_head = await client.post(
            f"{base}/information/{claim}/verdicts",
            json={
                "evidence_information_id": hidden,
                "verdict": "refutes",
                "supersedes_verdict_id": root["id"],
            },
        )
        assert hidden_head.status_code == 201
        other = await client.post(
            f"{base}/information/{claim}/verdicts",
            json={
                "evidence_information_id": seen_by_mira,
                "verdict": "partial",
                "supersedes_verdict_id": hidden_head.json()["id"],
            },
        )
        assert other.status_code == 201
        assert (await client.get(f"{base}/information/{claim}/links")).json()[
            "outcome"
        ] == "partial"

        await _play_mira(tenant, test_user_id, mira)
        links = (await client.get(f"{base}/information/{claim}/links")).json()
        # Mira cannot see the GM's middle verdict: the head skips it to the root.
        assert links["outcome"] == "partial"
        heads = {v["id"]: v["supersedes_verdict_id"] for v in links["verdicts_on_claim"]}
        assert heads == {root["id"]: None, other.json()["id"]: root["id"]}

        # Mira wrote nothing here, but cannot delete her row either: it would take the GM's
        # hidden verdict with it.
        refused = await client.delete(f"{base}/information/{seen_by_mira}")
        assert refused.status_code == 409
        assert refused.json()["type"].endswith("epistemic-link-in-use")


async def test_who_may_settle_and_who_may_publish_evidence(
    client: AsyncClient, test_user_id: uuid.UUID
) -> None:
    async with _tenant(test_user_id) as tenant:
        _, mira = await _world(tenant)
        base = f"/tenants/{tenant}"
        gm_claim = await _info(client, tenant, mira, "GM: Mira is the heir")
        async with admin_session_factory() as session:
            # Written by someone else: the test user only acts as the GM here.
            await session.execute(
                update(Information)
                .where(Information.id == uuid.UUID(gm_claim))
                .values(created_by=None)
            )
            await session.commit()
        assert (
            await client.put(f"{base}/information/{gm_claim}/knowers/{mira}")
        ).status_code == 200
        await _play_mira(tenant, test_user_id, mira)

        public_note = await _info(client, tenant, mira, "Mira's public diary", public=True)
        forbidden = await client.post(
            f"{base}/information/{gm_claim}/verdicts",
            json={"evidence_information_id": public_note, "verdict": "refutes"},
        )
        assert forbidden.status_code == 403

        private_note = await _info(client, tenant, mira, "Mira's private diary")
        allowed = await client.post(
            f"{base}/information/{gm_claim}/verdicts",
            json={"evidence_information_id": private_note, "verdict": "refutes"},
        )
        assert allowed.status_code == 201, allowed.text

        widening = await client.patch(
            f"{base}/information/{private_note}", json={"is_public": True}
        )
        assert widening.status_code == 409
        assert widening.json()["type"].endswith("verdict-visibility-widening")

        await _own_again(tenant, test_user_id)
        assert (
            await client.patch(f"{base}/information/{private_note}", json={"is_public": True})
        ).status_code == 200


async def test_derivations_both_ways_and_one_hop(
    client: AsyncClient, test_user_id: uuid.UUID
) -> None:
    async with _tenant(test_user_id) as tenant:
        duke, _ = await _world(tenant)
        base = f"/tenants/{tenant}"
        tale = await _info(client, tenant, duke, "The tale")
        retold = await _info(client, tenant, duke, "The tale, retold")
        made = await client.post(
            f"{base}/information/{retold}/derivations", json={"to_information_id": tale}
        )
        assert made.status_code == 201, made.text
        same = await client.post(
            f"{base}/information/{retold}/derivations", json={"to_information_id": tale}
        )
        assert same.json()["id"] == made.json()["id"]
        cycle = await client.post(
            f"{base}/information/{tale}/derivations", json={"to_information_id": retold}
        )
        assert cycle.status_code == 201
        links = (await client.get(f"{base}/information/{retold}/links")).json()
        assert [d["to_information_id"] for d in links["derived_from"]] == [tale]
        assert [d["from_information_id"] for d in links["retold_by"]] == [tale]
        assert (
            await client.delete(f"{base}/information-derivations/{made.json()['id']}")
        ).status_code == 204
        assert (await client.get(f"{base}/information/{retold}/links")).json()["derived_from"] == []


def test_verdicts_and_derivations_travel_in_release_documents() -> None:
    content = full_content()
    a, b = list(content.information)[:2]
    root, head = uuid.uuid4(), uuid.uuid4()
    content.information_verdicts = {
        root: VerdictData(a, b, "confirms"),
        head: VerdictData(a, b, "refutes", root),
    }
    content.information_derivations = [(b, a)]
    document, files = rd.encode(content)
    back = rd.decode(document, files)
    assert back.information_verdicts == content.information_verdicts
    assert back.information_derivations == [(b, a)]

    older = {
        k: v
        for k, v in document.items()
        if k not in ("information_verdicts", "information_derivations")
    }
    old = rd.decode(older, files, format=54)
    assert old.information_verdicts == {}
    assert old.information_derivations == []


async def test_a_copy_of_a_repository_keeps_verdict_chains_and_derivations(
    client: AsyncClient, test_user_id: uuid.UUID
) -> None:
    """ADR 0550: verdicts and derivations are content, copied as rows, chains from the root."""
    from datetime import UTC, datetime

    from sqlalchemy import text

    from lorenzo_api.models import (
        InformationDerivation,
        InformationVerdict,
        RepositorySubscription,
        Tenant,
        TenantKind,
    )
    from lorenzo_api.repository_copying import apply_plan, plan_copy

    async with admin_session_factory() as s:
        repo = Tenant(name="Rumours", kind=TenantKind.REPOSITORY)
        s.add(repo)
        await s.flush()
        s.add(Membership(tenant_id=repo.id, user_id=test_user_id, role=MembershipRole.OWNER))
        await s.commit()
        source = repo.id
    target = await make_tenant(test_user_id)
    try:
        duke, _ = await _world(source)
        base = f"/tenants/{source}"
        claim = await _info(client, source, duke, "Gold flows")
        first = await _info(client, source, duke, "It is wine")
        second = await _info(client, source, duke, "It is gold after all")
        root = await client.post(
            f"{base}/information/{claim}/verdicts",
            json={"evidence_information_id": first, "verdict": "refutes"},
        )
        head = await client.post(
            f"{base}/information/{claim}/verdicts",
            json={
                "evidence_information_id": second,
                "verdict": "confirms",
                "supersedes_verdict_id": root.json()["id"],
            },
        )
        assert head.status_code == 201, head.text
        derived = await client.post(
            f"{base}/information/{second}/derivations", json={"to_information_id": first}
        )
        assert derived.status_code == 201
        async with admin_session_factory() as s:
            (await s.get_one(Tenant, source)).published_at = datetime.now(UTC)
            s.add(RepositorySubscription(repository_tenant_id=source, subscriber_tenant_id=target))
            await s.commit()
            await s.execute(text("SELECT set_config('app.tenant_id',:t,true)"), {"t": str(target)})
            plan = await plan_copy(
                s, tenant_id=target, repository_id=source, user_id=test_user_id, resolutions=[]
            )
            await apply_plan(s, plan, user_id=test_user_id)
            await s.commit()
            verdicts = list(
                await s.scalars(
                    select(InformationVerdict).where(InformationVerdict.tenant_id == target)
                )
            )
            derivations = list(
                await s.scalars(
                    select(InformationDerivation).where(InformationDerivation.tenant_id == target)
                )
            )
        by_value = {v.verdict: v for v in verdicts}
        assert set(by_value) == {"refutes", "confirms"}
        assert by_value["refutes"].supersedes_verdict_id is None
        assert by_value["confirms"].supersedes_verdict_id == by_value["refutes"].id
        assert by_value["confirms"].claim_information_id != uuid.UUID(claim)
        assert len(derivations) == 1
    finally:
        await delete_tenant(target)
        await delete_tenant(source)


async def test_deleting_an_entry_is_refused_when_it_takes_a_hidden_verdict_with_it(
    client: AsyncClient, test_user_id: uuid.UUID
) -> None:
    """ADR 0549 D3 holds for an entry's delete too: its information goes with it."""
    async with _tenant(test_user_id) as tenant:
        duke, mira = await _world(tenant)
        base = f"/tenants/{tenant}"
        claim = await _info(client, tenant, mira, "The Duke smuggles", public=True)
        hidden = await _info(client, tenant, duke, "GM: the barrels were empty")
        verdict = await client.post(
            f"{base}/information/{claim}/verdicts",
            json={"evidence_information_id": hidden, "verdict": "refutes"},
        )
        assert verdict.status_code == 201

        # An administrator who opted out of GM sight may delete the cellar, but not the GM's
        # verdict they cannot see along with it.
        await make_opted_out_admin(tenant, test_user_id)
        refused = await client.delete(f"{base}/entities/{duke}")
        assert refused.status_code == 409
        assert refused.json()["type"].endswith("epistemic-link-in-use")
        refused = await client.delete(f"{base}/items/{duke}")
        assert refused.status_code == 409

        async with admin_session_factory() as session:
            await session.execute(
                delete(TenantAdminCampaignOptOut).where(
                    TenantAdminCampaignOptOut.tenant_id == tenant
                )
            )
            await session.commit()
        assert (await client.delete(f"{base}/entities/{duke}")).status_code == 204
        links = (await client.get(f"{base}/information/{claim}/links")).json()
        assert links["verdicts_on_claim"] == []


async def test_manuscript_operations_carry_verdicts_onto_the_new_row(
    client: AsyncClient, test_user_id: uuid.UUID
) -> None:
    """Join, extract and block move hand the source row's verdicts, on both sides and with their
    supersession chains, to the row the text moves to."""
    from lorenzo_api.routers.information_links import copy_verdicts

    async with _tenant(test_user_id) as tenant:
        duke, _ = await _world(tenant)
        base = f"/tenants/{tenant}"
        claim, wine, ledger, other = [
            await _info(client, tenant, duke, title)
            for title in ("Gold flows", "Smuggled wine", "The ledger", "The Duke is broke")
        ]

        async def verdict(on: str, evidence: str, value: str, supersedes: str | None = None) -> str:
            response = await client.post(
                f"{base}/information/{on}/verdicts",
                json={
                    "evidence_information_id": evidence,
                    "verdict": value,
                    "supersedes_verdict_id": supersedes,
                },
            )
            assert response.status_code == 201, response.text
            return str(response.json()["id"])

        first = await verdict(claim, wine, "refutes")
        await verdict(claim, ledger, "confirms", first)
        await verdict(other, claim, "partial")

        async with admin_session_factory() as session:
            moved = Information(
                tenant_id=tenant,
                entity_id=duke,
                title="Gold flows",
                type="note",
                created_by=test_user_id,
            )
            session.add(moved)
            await session.flush()
            await copy_verdicts(
                session, tenant_id=tenant, source_id=uuid.UUID(claim), target_id=moved.id
            )
            await session.commit()
            new_id = str(moved.id)

        links = (await client.get(f"{base}/information/{new_id}/links")).json()
        assert links["outcome"] == "confirmed"
        on_claim = {v["evidence_information_id"]: v for v in links["verdicts_on_claim"]}
        assert set(on_claim) == {wine, ledger}
        assert on_claim[ledger]["supersedes_verdict_id"] == on_claim[wine]["id"]
        assert on_claim[wine]["id"] != first
        assert [v["claim_information_id"] for v in links["verdicts_as_evidence"]] == [other]
        original = (await client.get(f"{base}/information/{claim}/links")).json()
        assert len(original["verdicts_on_claim"]) == 2
