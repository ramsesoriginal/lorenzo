"""Extract complete composition elements without changing their contents (ADR 0345)."""

import hashlib
import json
import uuid
from collections.abc import Mapping
from datetime import UTC, datetime
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Header, Response
from pydantic import BaseModel, Field
from sqlalchemy import delete, select

from lorenzo_api.client_ids import existing_in_tenant, insert_with_client_id
from lorenzo_api.dependencies import (
    CurrentUser,
    SessionDep,
    get_tenant_or_404,
    set_tenant_rls_context,
)
from lorenzo_api.exceptions import (
    ClientIdUnavailableError,
    EntityNotFoundError,
    ManuscriptMoveConflictError,
)
from lorenzo_api.manuscript_access import require_no_new_readers
from lorenzo_api.manuscript_alternatives import require_no_slot
from lorenzo_api.manuscript_digests import payload_digests, require_unchanged
from lorenzo_api.manuscript_passages import Passage, passages_of
from lorenzo_api.models import (
    Chapter,
    Edition,
    Entity,
    EntityAudience,
    EntityKnowledge,
    Information,
    Knowledge,
    ManuscriptExtraction,
    ManuscriptPlacement,
    ManuscriptSceneExtraction,
    Scene,
    SceneTelling,
)
from lorenzo_api.routers.entities import authorize_information_edit
from lorenzo_api.routers.manuscript_moves import require_version
from lorenzo_api.routers.story_sessions import create_entry
from lorenzo_api.routers.writing import author, children, entry, manuscript_payloads, result

router = APIRouter(
    prefix="/tenants/{tenant_id}/writing",
    tags=["Writing"],
    dependencies=[Depends(get_tenant_or_404)],
)


class ExtractChapter(BaseModel):
    chapter_id: uuid.UUID
    name: str = Field(min_length=1, max_length=300)
    elements: list[uuid.UUID] = Field(min_length=1)


class ExtractScene(BaseModel):
    scene_id: uuid.UUID
    telling_id: uuid.UUID
    name: str = Field(min_length=1, max_length=300)
    elements: list[uuid.UUID] = Field(min_length=1)
    # Whether the telling left in place prints its name above its text (ADR 0552).
    shows_title: bool = True


class SceneExtractionAcknowledgement(BaseModel):
    operation_id: uuid.UUID
    source_id: uuid.UUID
    scene_id: uuid.UUID
    telling_id: uuid.UUID


class ExtractionAcknowledgement(BaseModel):
    operation_id: uuid.UUID
    source_id: uuid.UUID
    chapter_id: uuid.UUID


class UndoneExtraction(ExtractionAcknowledgement):
    version: str = Field(description="The source's version, for the next save or undo (ADR 0543).")


class ExtractionCheckpoint(ExtractionAcknowledgement):
    checkpoint: dict[str, Any]


def place(
    session: SessionDep,
    tenant: uuid.UUID,
    parent: uuid.UUID,
    ids: list[uuid.UUID],
    payload_ids: set[uuid.UUID],
    passages: Mapping[uuid.UUID, Passage] | None = None,
) -> None:
    """Places an outline's Chapters, tellings and passages before the block that follows each of
    them, or at the end. A passage listed here becomes the parent's (ADR 0546); the parent's
    placements are deleted before this is called, while a passage keeps its row."""
    anchor = None
    for position, child in reversed(list(enumerate(ids))):
        if child in payload_ids:
            anchor = child
        elif passages is not None and child in passages:
            passage = passages[child]
            passage.info.entity_id = parent
            passage.place.before_payload_id = anchor
            passage.place.position = position
        else:
            session.add(
                ManuscriptPlacement(
                    tenant_id=tenant,
                    parent_entity_id=parent,
                    child_entity_id=child,
                    before_payload_id=anchor,
                    position=position,
                )
            )


async def extract_elements(
    tenant_id: uuid.UUID,
    id: uuid.UUID,
    operation_id: uuid.UUID,
    body: ExtractChapter | ExtractScene,
    response: Response,
    session: SessionDep,
    user: CurrentUser,
    if_match: Annotated[str | None, Header()] = None,
) -> ExtractionAcknowledgement | SceneExtractionAcknowledgement:
    await author(session, tenant_id, user)
    source = await entry(session, tenant_id, id, user, lock=True)
    as_scene = isinstance(body, ExtractScene)
    target_id = body.scene_id if isinstance(body, ExtractScene) else body.chapter_id
    placed_id = body.telling_id if isinstance(body, ExtractScene) else target_id
    if id in {target_id, placed_id} or (as_scene and target_id == placed_id):
        raise ManuscriptMoveConflictError(detail="Use new identities for the extracted writing.")
    # A slot has no text to take blocks from (ADR 0566).
    await require_no_slot(session, [id])

    def acknowledgement() -> ExtractionAcknowledgement | SceneExtractionAcknowledgement:
        if isinstance(body, ExtractScene):
            return SceneExtractionAcknowledgement(
                operation_id=operation_id,
                source_id=id,
                scene_id=body.scene_id,
                telling_id=body.telling_id,
            )
        return ExtractionAcknowledgement(
            operation_id=operation_id, source_id=id, chapter_id=body.chapter_id
        )

    fingerprint = hashlib.sha256(
        json.dumps(
            {
                "source": str(id),
                "version": if_match,
                # A request that leaves shows_title as it was before ADR 0552 keeps its fingerprint.
                "body": body.model_dump(
                    mode="json",
                    exclude={"shows_title"}
                    if isinstance(body, ExtractScene) and body.shows_title
                    else None,
                ),
            },
            sort_keys=True,
        ).encode()
    ).hexdigest()
    response.headers["Cache-Control"] = "private, no-store"
    previous = (
        await existing_in_tenant(session, ManuscriptSceneExtraction, operation_id, tenant_id)
        if as_scene
        else await existing_in_tenant(session, ManuscriptExtraction, operation_id, tenant_id)
    )
    if previous:
        if (
            previous.actor_id != user.id
            or previous.source_id != id
            or previous.request_hash != fingerprint
        ):
            raise ClientIdUnavailableError(detail="That extraction id is already in use.")
        await entry(session, tenant_id, target_id, user)
        if as_scene:
            await entry(session, tenant_id, placed_id, user)
        return acknowledgement()
    if not await session.get(Edition, id) and not await session.get(Chapter, id):
        raise ManuscriptMoveConflictError(detail="Extract from an Edition or Chapter outline.")
    info, payloads = await manuscript_payloads(session, tenant_id, id, lock=True)
    if info:
        await authorize_information_edit(session, tenant_id=tenant_id, user=user, information=info)
    current = await result(session, tenant_id, id, user, response)
    require_version(if_match, current.version)
    ids = [el.id for el in current.elements]
    selected = body.elements
    links = await children(session, tenant_id, id)
    passages = {x.id: x for x in await passages_of(session, tenant_id, id, lock=True)}
    if set(ids) != {p.id for p in payloads} | {p.child_entity_id for p in links} | set(passages):
        raise ManuscriptMoveConflictError(
            detail="The entire outline must be readable to extract writing."
        )
    if selected[0] not in ids or len(selected) != len(set(selected)):
        raise ManuscriptMoveConflictError(detail="Choose a consecutive range from this outline.")
    start = ids.index(selected[0])
    if ids[start : start + len(selected)] != selected:
        raise ManuscriptMoveConflictError(detail="Choose a consecutive range in its current order.")
    for link in links:
        await entry(session, tenant_id, link.child_entity_id, user, lock=True)
    own = {p.id for p in payloads}
    if as_scene and not set(selected) <= own | set(passages):
        raise ManuscriptMoveConflictError(
            detail="A Scene can hold text and pictures, not Chapters or other tellings."
        )
    # Passages go with the writing they stand in, keeping their own readers (ADR 0546).
    carried = [passages[x] for x in selected if x in passages]
    for new_id in {target_id, placed_id}:
        if await existing_in_tenant(session, Entity, new_id, tenant_id):
            raise ClientIdUnavailableError(detail="That extraction entry id is already in use.")
    new = await create_entry(session, tenant_id, user, target_id, body.name)
    if as_scene:
        session.add(Scene(entity_id=target_id, tenant_id=tenant_id))
        await session.flush()
        await create_entry(session, tenant_id, user, placed_id, body.name)
        session.add(
            SceneTelling(
                entity_id=placed_id,
                tenant_id=tenant_id,
                scene_entity_id=target_id,
                uses_scene_manuscript=True,
                shows_title=body.shows_title if isinstance(body, ExtractScene) else True,
            )
        )
    else:
        session.add(Chapter(entity_id=target_id, tenant_id=tenant_id))
    await session.flush()
    outer = await session.get(EntityAudience, id)
    for new_id in {target_id, placed_id}:
        target_outer = await session.get(EntityAudience, new_id)
        assert target_outer is not None
        target_outer.is_public = outer.is_public if outer else True
        target_outer.shared_with_participants = outer.shared_with_participants if outer else False
        if outer:
            for grant in await session.scalars(
                select(EntityKnowledge).where(EntityKnowledge.entity_id == id)
            ):
                session.add(
                    EntityKnowledge(
                        tenant_id=tenant_id,
                        entity_id=new_id,
                        knower_entity_id=grant.knower_entity_id,
                        knower_player_id=grant.knower_player_id,
                    )
                )
    if as_scene:
        await session.flush()
        for passage in carried:
            await require_no_new_readers(session, tenant_id, id, target_id, passage.info, None)
    taken = set(selected) & own
    if taken:
        assert info is not None
        target_info = Information(
            id=uuid.uuid4(),
            tenant_id=tenant_id,
            entity_id=target_id,
            type="manuscript",
            title=info.title,
            created_by=info.created_by,
            is_public=info.is_public,
            shared_with_participants=info.shared_with_participants,
            epistemic_kind=info.epistemic_kind,
        )
        session.add(target_info)
        await session.flush()
        for knowledge in info.knowledge_links:
            session.add(
                Knowledge(
                    tenant_id=tenant_id,
                    information_id=target_info.id,
                    knower_entity_id=knowledge.knower_entity_id,
                    knower_player_id=knowledge.knower_player_id,
                    confidence=knowledge.confidence,
                )
            )
        from lorenzo_api.routers.information_links import copy_verdicts

        await copy_verdicts(
            session, tenant_id=tenant_id, source_id=info.id, target_id=target_info.id
        )
        if as_scene:
            await session.flush()
            await session.refresh(target_info, ["knowledge_links"])
            await require_no_new_readers(session, tenant_id, id, target_id, info, target_info)
            await require_no_new_readers(session, tenant_id, id, placed_id, None, None)
        # Stage order changes BEFORE reassignment: the existing trigger snapshots the old bundle.
        # A disjoint range also avoids unique (information_id, order) collisions during compaction.
        floor = min((p.order for p in payloads), default=0) - len(payloads) - 1
        for n, payload in enumerate(payloads):
            payload.order = floor + n
        await session.flush()
        remaining_order = extracted_order = 0
        for payload in payloads:
            if payload.id in taken:
                payload.information_id = target_info.id
                payload.order = extracted_order
                extracted_order += 1
            else:
                payload.order = remaining_order
                remaining_order += 1
            payload.updated_at = datetime.now(UTC)
        info.updated_at = datetime.now(UTC)
    after = ids[:start] + [placed_id] + ids[start + len(selected) :]
    await session.execute(
        delete(ManuscriptPlacement).where(
            ManuscriptPlacement.tenant_id == tenant_id, ManuscriptPlacement.parent_entity_id == id
        )
    )
    place(session, tenant_id, id, after, own - taken, passages)
    # A Scene's selection holds no Chapters, so only its passages are placed.
    place(session, tenant_id, target_id, selected, taken, passages)
    for row in (source, new):
        row.updated_at = datetime.now(UTC)
        row.updated_by = user.id
    await session.flush()
    checkpoint_data = {
        "before": {str(id): [str(x) for x in ids]},
        "after": {str(id): [str(x) for x in after], str(target_id): [str(x) for x in selected]},
        # What the moved texts were, for the undo to check (ADR 0543).
        "digests": await payload_digests(
            session, taken | {p.id for passage in carried for p in passage.payloads}
        ),
    }
    if isinstance(body, ExtractScene):
        receipt = ManuscriptSceneExtraction(
            id=operation_id,
            tenant_id=tenant_id,
            source_id=id,
            scene_id=target_id,
            telling_id=placed_id,
            actor_id=user.id,
            request_hash=fingerprint,
            checkpoint=checkpoint_data,
        )
        await insert_with_client_id(session, receipt)
    else:
        await insert_with_client_id(
            session,
            ManuscriptExtraction(
                id=operation_id,
                tenant_id=tenant_id,
                source_id=id,
                chapter_id=target_id,
                actor_id=user.id,
                request_hash=fingerprint,
                checkpoint=checkpoint_data,
            ),
        )
    await session.commit()
    await set_tenant_rls_context(session, tenant_id)
    del response.headers["ETag"]
    return acknowledgement()


@router.post("/entries/{id}/extractions/{operation_id}")
async def extract(
    tenant_id: uuid.UUID,
    id: uuid.UUID,
    operation_id: uuid.UUID,
    body: ExtractChapter,
    response: Response,
    session: SessionDep,
    user: CurrentUser,
    if_match: Annotated[str | None, Header()] = None,
) -> ExtractionAcknowledgement:
    answer = await extract_elements(
        tenant_id, id, operation_id, body, response, session, user, if_match
    )
    assert isinstance(answer, ExtractionAcknowledgement)
    return answer


@router.post("/entries/{id}/scene-extractions/{operation_id}")
async def extract_scene(
    tenant_id: uuid.UUID,
    id: uuid.UUID,
    operation_id: uuid.UUID,
    body: ExtractScene,
    response: Response,
    session: SessionDep,
    user: CurrentUser,
    if_match: Annotated[str | None, Header()] = None,
) -> SceneExtractionAcknowledgement:
    answer = await extract_elements(
        tenant_id, id, operation_id, body, response, session, user, if_match
    )
    assert isinstance(answer, SceneExtractionAcknowledgement)
    return answer


@router.get("/entries/{id}/extractions/{operation_id}")
async def checkpoint(
    tenant_id: uuid.UUID,
    id: uuid.UUID,
    operation_id: uuid.UUID,
    response: Response,
    session: SessionDep,
    user: CurrentUser,
) -> ExtractionCheckpoint:
    await author(session, tenant_id, user)
    await entry(session, tenant_id, id, user)
    receipt = await existing_in_tenant(session, ManuscriptExtraction, operation_id, tenant_id)
    if receipt is None or receipt.source_id != id:
        raise EntityNotFoundError(detail="No such extraction checkpoint.")
    await entry(session, tenant_id, receipt.chapter_id, user)
    response.headers["Cache-Control"] = "private, no-store"
    return ExtractionCheckpoint(
        operation_id=operation_id,
        source_id=id,
        chapter_id=receipt.chapter_id,
        checkpoint=receipt.checkpoint,
    )


@router.delete("/entries/{id}/extractions/{operation_id}")
async def undo_extraction(
    tenant_id: uuid.UUID,
    id: uuid.UUID,
    operation_id: uuid.UUID,
    response: Response,
    session: SessionDep,
    user: CurrentUser,
    if_match: Annotated[str | None, Header()] = None,
) -> UndoneExtraction:
    """Puts an extracted Chapter's writing back where it was and removes the Chapter (ADR 0515).

    For a Chapter or a Scene extraction by the caller (ADR 0517), while both outlines are as the
    extraction left them and the texts it moved are unchanged: an edit to another text of the
    source does not block it (ADR 0543). `If-Match` is optional; when it still matches the source,
    the moved texts are not checked. An extraction recorded before its texts were needs
    `If-Match`, as before. The answer carries the source's new version.
    """
    await author(session, tenant_id, user)
    source = await entry(session, tenant_id, id, user, lock=True)
    receipt: ManuscriptExtraction | ManuscriptSceneExtraction | None = await existing_in_tenant(
        session, ManuscriptExtraction, operation_id, tenant_id
    )
    telling_id: uuid.UUID | None = None
    if receipt is None:
        receipt = await existing_in_tenant(
            session, ManuscriptSceneExtraction, operation_id, tenant_id
        )
    if receipt is None or receipt.source_id != id or receipt.actor_id != user.id:
        raise EntityNotFoundError(detail="No such extraction to undo.")
    if isinstance(receipt, ManuscriptSceneExtraction):
        target_id, telling_id = receipt.scene_id, receipt.telling_id
    else:
        target_id = receipt.chapter_id
    info, payloads = await manuscript_payloads(session, tenant_id, id, lock=True)
    if info:
        await authorize_information_edit(session, tenant_id=tenant_id, user=user, information=info)
    current = await result(session, tenant_id, id, user, response)
    response.headers["Cache-Control"] = "private, no-store"
    digests: dict[str, str] | None = receipt.checkpoint.get("digests")
    if digests is None:
        require_version(if_match, current.version)
    target = await result(session, tenant_id, target_id, user, Response())
    before = [uuid.UUID(x) for x in receipt.checkpoint["before"][str(id)]]
    after_source = [uuid.UUID(x) for x in receipt.checkpoint["after"][str(id)]]
    if telling_id is not None:
        await entry(session, tenant_id, telling_id, user, lock=True)
    after_target = [uuid.UUID(x) for x in receipt.checkpoint["after"][str(target_id)]]
    if [el.id for el in current.elements] != after_source or [
        el.id for el in target.elements
    ] != after_target:
        raise ManuscriptMoveConflictError(
            detail="The page or the new Chapter changed since, so the extraction cannot be undone."
        )
    if digests is not None:
        await require_unchanged(
            session,
            if_match,
            current.version,
            digests,
            f"A text moved into the new {'Scene' if telling_id else 'Chapter'} was edited since, "
            "so the extraction cannot be undone.",
        )
    target_info, target_payloads = await manuscript_payloads(
        session, tenant_id, target_id, lock=True
    )
    everything = list(payloads) + list(target_payloads)
    by_id = {p.id: p for p in everything}
    wanted = [i for i in before if i in by_id]
    passages = {
        x.id: x
        for parent in (id, target_id)
        for x in await passages_of(session, tenant_id, parent, lock=True)
    }
    if target_payloads:
        assert info is not None and target_info is not None
        floor = min((p.order for p in everything), default=0) - len(everything) - 1
        for n, payload in enumerate(everything):
            payload.order = floor + n
        await session.flush()
        for payload in target_payloads:
            payload.information_id = info.id
        for position, payload_id in enumerate(wanted):
            by_id[payload_id].order = position
            by_id[payload_id].updated_at = datetime.now(UTC)
        info.updated_at = datetime.now(UTC)
        await session.flush()
    for parent in (id, target_id):
        await session.execute(
            delete(ManuscriptPlacement).where(
                ManuscriptPlacement.tenant_id == tenant_id,
                ManuscriptPlacement.parent_entity_id == parent,
            )
        )
    place(session, tenant_id, id, before, set(wanted), passages)
    await session.flush()
    from lorenzo_api.routers.information_links import require_verdicts_visible_for_delete

    gone = {target_id} if telling_id is None else {target_id, telling_id}
    await require_verdicts_visible_for_delete(
        session, tenant_id=tenant_id, user=user, entity_ids=gone
    )
    if telling_id is not None:
        await session.delete(await session.get_one(Entity, telling_id))
        await session.flush()
    await session.delete(await session.get_one(Entity, target_id))
    source.updated_at = datetime.now(UTC)
    source.updated_by = user.id
    await session.commit()
    await set_tenant_rls_context(session, tenant_id)
    del response.headers["ETag"]
    return UndoneExtraction(
        operation_id=operation_id,
        source_id=id,
        chapter_id=target_id,
        version=(await result(session, tenant_id, id, user, Response())).version,
    )
