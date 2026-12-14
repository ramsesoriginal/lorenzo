"""Structural kinds take what they need in the kind route (ADR 0560, RFC 0059 slice S6): a calendar
its definition, a calendar period its calendar, year and parent period, an observance its calendar
and rule, an Edition its Book, a Scene telling its Scene and a social web its layout, given to an
existing entry through the kind route or to a new one through `POST /entities`; missing or stray
data is a 422, an unseen or missing entry it names a 404; taking the kind away leaves the rest of
the entry unless something still rests on it; and a calendar or social web added upstream after a
copy reaches the library."""

import uuid
from typing import Any

from _admin_db import admin_session_factory
from _author_world import make_item, make_world
from _fake_jwks import FakeJwksServer
from _release_world import release_world
from conftest import delete_tenant, make_tenant
from httpx import AsyncClient
from test_calendars import DEFINITION
from test_placement import entry
from test_repository_kind_updates import _apply, _local, _remove_kind

from lorenzo_api.models import (
    Calendar,
    CalendarObservance,
    CalendarPeriod,
    EntityAudience,
    Item,
    SocialWeb,
)
from lorenzo_api.models.manuscript import Edition, SceneTelling


def _kinds(t: Any, identity: Any, kind: str) -> str:
    return f"/tenants/{t}/entities/{identity}/kinds/{kind}"


async def _get(model: Any, identity: Any) -> Any:
    async with admin_session_factory() as session:
        return await session.get(model, uuid.UUID(str(identity)))


async def test_an_entry_gains_a_calendar_with_its_definition(client, test_user_id):
    t = await make_tenant(test_user_id)
    gm = client
    try:
        relic = await entry(gm, t, "Star dial")
        url = _kinds(t, relic, "calendar")
        assert (await gm.put(url)).status_code == 422
        assert (await gm.put(url, json={"definition": {"format": "nope"}})).status_code == 422
        # A definition is only for a calendar.
        stray = await gm.put(_kinds(t, relic, "fact"), json={"definition": DEFINITION})
        assert stray.status_code == 422
        gained = await gm.put(url, json={"definition": DEFINITION})
        assert gained.status_code == 201, gained.text
        assert set(gained.json()["kinds"]) == {"item", "calendar"}
        read = await gm.get(f"/tenants/{t}/calendars/{relic}")
        assert read.status_code == 200, read.text
        # It had no audience row, and keeps being open (ADR 0561).
        audience = await _get(EntityAudience, relic)
        assert audience is not None and audience.is_public
        assert (await gm.put(url, json={"definition": DEFINITION})).status_code == 200
        gone = await gm.delete(url)
        assert gone.status_code == 200, gone.text
        assert set(gone.json()["kinds"]) == {"item"}
        assert await _get(Calendar, relic) is None
    finally:
        await delete_tenant(t)


async def test_an_entry_gains_a_calendar_period_under_its_parent(client, test_user_id):
    t = await make_tenant(test_user_id)
    gm = client
    try:
        calendar = await entry(gm, t, "Reckoning")
        made = await gm.put(_kinds(t, calendar, "calendar"), json={"definition": DEFINITION})
        assert made.status_code == 201, made.text
        year = await entry(gm, t, "Year one")
        month = await entry(gm, t, "First month")
        other = await entry(gm, t, "Again")
        year_url = _kinds(t, year, "calendar_period")
        # The calendar and the year are needed.
        assert (await gm.put(year_url)).status_code == 422
        assert (await gm.put(year_url, json={"calendar_id": calendar})).status_code == 422
        missing = await gm.put(year_url, json={"calendar_id": str(uuid.uuid4()), "year": 1})
        assert missing.status_code == 404
        # An entry that is no calendar is no calendar of a period.
        not_one = await gm.put(year_url, json={"calendar_id": other, "year": 1})
        assert not_one.status_code in (404, 422)
        # A year has no parent period.
        wrong = await gm.put(
            year_url, json={"calendar_id": calendar, "year": 1, "parent_period_id": other}
        )
        assert wrong.status_code == 422
        # The year's own data is stray on another kind.
        stray = await gm.put(_kinds(t, year, "fact"), json={"calendar_id": calendar, "year": 1})
        assert stray.status_code == 422
        gained = await gm.put(year_url, json={"calendar_id": calendar, "year": 1})
        assert gained.status_code == 201, gained.text
        assert set(gained.json()["kinds"]) == {"item", "calendar_period"}
        period = await _get(CalendarPeriod, year)
        assert (str(period.calendar_entity_id), period.year, period.parent_entity_id) == (
            calendar,
            1,
            None,
        )
        month_url = _kinds(t, month, "calendar_period")
        body = {"calendar_id": calendar, "year": 1, "segment": "first"}
        # A month needs its year as its parent.
        assert (await gm.put(month_url, json=body)).status_code == 422
        assert (
            await gm.put(month_url, json={**body, "parent_period_id": str(uuid.uuid4())})
        ).status_code == 404
        unknown = await gm.put(
            month_url, json={**body, "segment": "nowhere", "parent_period_id": year}
        )
        assert unknown.status_code == 422
        gained = await gm.put(month_url, json={**body, "parent_period_id": year})
        assert gained.status_code == 201, gained.text
        assert str((await _get(CalendarPeriod, month)).parent_entity_id) == year
        # One period a date.
        taken = await gm.put(
            _kinds(t, other, "calendar_period"), json={**body, "parent_period_id": year}
        )
        assert taken.status_code == 409
        # The year does not go while its month rests on it, nor the calendar while it has periods.
        assert (await gm.delete(year_url)).status_code == 409
        assert (await gm.delete(_kinds(t, calendar, "calendar"))).status_code == 409
        assert (await gm.delete(month_url)).status_code == 200
        assert (await gm.delete(year_url)).status_code == 200
        assert await _get(CalendarPeriod, year) is None
        assert await _get(Item, year) is not None
    finally:
        await delete_tenant(t)


async def test_an_entry_gains_an_observance_with_its_calendar_and_rule(client, test_user_id):
    t = await make_tenant(test_user_id)
    gm = client
    try:
        calendar = await entry(gm, t, "Reckoning")
        made = await gm.put(_kinds(t, calendar, "calendar"), json={"definition": DEFINITION})
        assert made.status_code == 201, made.text
        feast = await entry(gm, t, "Feast cake")
        url = _kinds(t, feast, "observance")
        rule = {"segment": "first", "day": 2}
        assert (await gm.put(url, json={"calendar_id": calendar})).status_code == 422
        assert (await gm.put(url, json={"rule": rule})).status_code == 422
        bad = await gm.put(url, json={"calendar_id": calendar, "rule": {"segment": "x", "day": 1}})
        assert bad.status_code == 422
        stray = await gm.put(_kinds(t, feast, "clock"), json={"rule": rule})
        assert stray.status_code == 422
        gained = await gm.put(url, json={"calendar_id": calendar, "rule": rule})
        assert gained.status_code == 201, gained.text
        assert set(gained.json()["kinds"]) == {"item", "observance"}
        read = await gm.get(f"/tenants/{t}/observances/{feast}")
        assert read.status_code == 200, read.text
        assert (await gm.delete(_kinds(t, calendar, "calendar"))).status_code == 409
        gone = await gm.delete(url)
        assert gone.status_code == 200, gone.text
        assert await _get(CalendarObservance, feast) is None
        assert (await gm.delete(_kinds(t, calendar, "calendar"))).status_code == 200
    finally:
        await delete_tenant(t)


async def test_an_entry_gains_an_edition_of_a_book_and_a_telling_of_a_scene(client, test_user_id):
    t = await make_tenant(test_user_id)
    gm = client
    try:
        book = await entry(gm, t, "Chronicle", ("book",))
        scene = await entry(gm, t, "Ambush", ("scene",))
        copy = await entry(gm, t, "Folio")
        url = _kinds(t, copy, "edition")
        assert (await gm.put(url)).status_code == 422
        assert (await gm.put(url, json={"book_id": str(uuid.uuid4())})).status_code == 404
        not_a_book = await gm.put(url, json={"book_id": scene})
        assert not_a_book.status_code in (404, 422)
        stray = await gm.put(_kinds(t, copy, "chapter"), json={"book_id": book})
        assert stray.status_code == 422
        gained = await gm.put(url, json={"book_id": book})
        assert gained.status_code == 201, gained.text
        assert set(gained.json()["kinds"]) == {"item", "edition"}
        assert str((await _get(Edition, copy)).book_entity_id) == book
        # An Edition, Book, Carrier and Chapter all at once.
        for kind in ("book", "carrier", "chapter"):
            assert (await gm.put(_kinds(t, copy, kind))).status_code == 201, kind
        # The Book does not go while an Edition is of it.
        assert (await gm.delete(_kinds(t, book, "book"))).status_code == 409

        telling_url = _kinds(t, copy, "scene_telling")
        assert (await gm.put(telling_url)).status_code == 422
        assert (await gm.put(telling_url, json={"scene_id": book})).status_code in (404, 422)
        gained = await gm.put(telling_url, json={"scene_id": scene})
        assert gained.status_code == 201, gained.text
        assert str((await _get(SceneTelling, copy)).scene_entity_id) == scene
        assert (await gm.get(f"/tenants/{t}/writing/entries/{copy}")).status_code == 200
        assert (await gm.delete(_kinds(t, scene, "scene"))).status_code == 409
        assert (await gm.delete(telling_url)).status_code == 200
        assert (await gm.delete(url)).status_code == 200
        assert await _get(Edition, copy) is None
        assert (await gm.delete(_kinds(t, book, "book"))).status_code == 200
    finally:
        await delete_tenant(t)


async def test_an_entry_gains_a_social_web_with_its_layout(client, test_user_id):
    t = await make_tenant(test_user_id)
    gm = client
    try:
        board = await entry(gm, t, "Pin board")
        url = _kinds(t, board, "social_web")
        assert (await gm.put(url)).status_code == 422
        assert (await gm.put(url, json={"layout": "spiral"})).status_code == 422
        stray = await gm.put(_kinds(t, board, "fact"), json={"layout": "circle"})
        assert stray.status_code == 422
        gained = await gm.put(url, json={"layout": "radial"})
        assert gained.status_code == 201, gained.text
        assert set(gained.json()["kinds"]) == {"item", "social_web"}
        assert (await _get(SocialWeb, board)).layout == "radial"
        read = await gm.get(f"/tenants/{t}/social-webs/{board}")
        assert read.status_code == 200, read.text
        # A social web takes other kinds too.
        assert (await gm.put(_kinds(t, board, "fact"))).status_code == 201
        gone = await gm.delete(url)
        assert gone.status_code == 200, gone.text
        assert set(gone.json()["kinds"]) == {"item", "fact"}
    finally:
        await delete_tenant(t)


async def test_feature_instance_stays_made_by_awarding(client, test_user_id):
    t = await make_tenant(test_user_id)
    gm = client
    try:
        thing = await entry(gm, t, "Thing")
        assert (await gm.put(_kinds(t, thing, "feature_instance"))).status_code == 422
    finally:
        await delete_tenant(t)


async def test_a_new_entry_is_made_with_a_structural_kind(client, test_user_id):
    t = await make_tenant(test_user_id)
    gm = client
    try:
        url = f"/tenants/{t}/entities"
        book = await entry(gm, t, "Chronicle", ("book",))
        scene = await entry(gm, t, "Ambush", ("scene",))
        calendar = await gm.post(
            url, json={"name": "Reckoning", "kinds": ["calendar"], "definition": DEFINITION}
        )
        assert calendar.status_code == 201, calendar.text
        cal = calendar.json()["id"]
        # A calendar alone starts restricted, as one made by its own route does.
        assert (await _get(EntityAudience, cal)).is_public is False
        year = await gm.post(
            url,
            json={"name": "Year 5", "kinds": ["calendar_period"], "calendar_id": cal, "year": 5},
        )
        assert year.status_code == 201, year.text
        bodies: dict[str, dict[str, Any]] = {
            "calendar": {"definition": DEFINITION},
            "calendar_period": {
                "calendar_id": cal,
                "year": 5,
                "segment": "first",
                "parent_period_id": year.json()["id"],
            },
            "observance": {"calendar_id": cal, "rule": {"segment": "first", "day": 1}},
            "edition": {"book_id": book},
            "scene_telling": {"scene_id": scene},
            "social_web": {"layout": "circle"},
        }
        for kind, body in bodies.items():
            bare = await gm.post(url, json={"name": "X", "kinds": ["item", kind]})
            assert bare.status_code == 422, kind
            stray = await gm.post(url, json={"name": "X", "kinds": ["item"], **body})
            assert stray.status_code == 422, kind
            made = await gm.post(
                url, json={"name": f"Also {kind}", "kinds": ["item", kind], **body}
            )
            assert made.status_code == 201, (kind, made.text)
            assert set(made.json()["kinds"]) == {"item", kind}
        # A new entry still never is a feature a holder has.
        refused = await gm.post(url, json={"name": "X", "kinds": ["feature_instance"]})
        assert refused.status_code == 422
    finally:
        await delete_tenant(t)


async def test_a_calendar_and_a_social_web_added_upstream_reach_the_library(
    raw_client: AsyncClient, fake_jwks_server: FakeJwksServer
) -> None:
    w = await release_world(raw_client, fake_jwks_server, copied=True)
    try:
        longsword, dagger = w.ids["Longsword"], w.ids["Dagger"]
        # Each alone, so the release may be published (the combined ones are slice S9's).
        gained = {
            longsword: ("calendar", {"definition": DEFINITION}),
            dagger: ("social_web", {"layout": "stress"}),
        }
        for origin, (kind, body) in gained.items():
            await _remove_kind(w, origin, "item")
            added = await w.author.put(_kinds(w.repository, origin, kind), json=body)
            assert added.status_code == 201, added.text
        await w.publish(label="1.1", acknowledge_breaking=True)
        for origin in gained:
            applied = await _apply(w, origin, confirm=True)
            assert applied.status_code == 200, applied.text
            assert applied.json()["not_applied"] == []
        calendar = await _get(Calendar, await _local(w, longsword))
        assert calendar is not None and calendar.tenant_id == w.table
        assert calendar.definition["segments"][0]["key"] == "first"
        web = await _get(SocialWeb, await _local(w, dagger))
        assert web is not None and web.layout == "stress"

        for origin, (kind, _) in gained.items():
            await _remove_kind(w, origin, kind)
        await w.publish(label="1.2", acknowledge_breaking=True)
        for origin in gained:
            applied = await _apply(w, origin, confirm=True)
            assert applied.status_code == 200, applied.text
            assert applied.json()["not_applied"] == []
        assert await _get(Calendar, await _local(w, longsword)) is None
        assert await _get(SocialWeb, await _local(w, dagger)) is None
    finally:
        await w.done()


async def test_a_period_or_observance_needs_write_access_on_its_calendar(
    raw_client: AsyncClient, fake_jwks_server: FakeJwksServer
) -> None:
    w = await make_world(raw_client, fake_jwks_server)
    try:
        t = w.tenant_id
        # A calendar that is also a being is out of an Author's reach (ADR 0562).
        made = await w.owner.post(
            f"/tenants/{t}/entities",
            json={"name": "Living year", "kinds": ["being", "calendar"], "definition": DEFINITION},
        )
        assert made.status_code == 201, made.text
        calendar = made.json()["id"]
        # The Author reads it but does not write it, as its own routes have it.
        assert (await w.author.get(f"/tenants/{t}/calendars/{calendar}")).status_code == 200
        own = await w.author.post(f"/tenants/{t}/calendars/{calendar}/periods", json={"year": 9})
        assert own.status_code == 403, own.text
        bodies = {
            "calendar_period": {"calendar_id": calendar, "year": 3},
            "observance": {"calendar_id": calendar, "rule": {"segment": "first", "day": 1}},
        }
        for kind, body in bodies.items():
            mine = await make_item(w.author, t, f"Author's {kind}")
            refused = await w.author.put(_kinds(t, mine, kind), json=body)
            assert refused.status_code == 403, (kind, refused.text)
            new = await w.author.post(
                f"/tenants/{t}/entities", json={"name": "X", "kinds": ["item", kind], **body}
            )
            assert new.status_code == 403, (kind, new.text)
            owned = await make_item(w.owner, t, f"Owner's {kind}")
            allowed = await w.owner.put(_kinds(t, owned, kind), json=body)
            assert allowed.status_code == 201, (kind, allowed.text)
    finally:
        await w.clean_up()
