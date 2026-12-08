import uuid
from datetime import datetime

from pydantic import BaseModel, Field

__all__ = ["InformationAudience", "KnowerBody", "KnowledgeEntryOut", "KnowledgeOut"]


class KnowledgeEntryOut(BaseModel):
    """GET /tenants/{tenant_id}/knowledge - see ADR 0085. One grant of one
    piece of information to one knower. Ids only, never content: this is an
    index of *who knows what* for export and audit, and reading the
    information itself still goes through its own visibility-filtered
    read. Exactly one of `knower_entity_id` (a character or group) and
    `knower_player_id` is set, mirroring `knowledge`'s own CHECK constraint
    (ADR 0028).
    """

    id: uuid.UUID
    information_id: uuid.UUID
    entity_id: uuid.UUID
    knower_entity_id: uuid.UUID | None
    knower_player_id: uuid.UUID | None
    created_at: datetime


class InformationAudience(BaseModel):
    """The explicit audience; privileged access is resolved separately (ADR 0304)."""

    is_public: bool
    shared_with_participants: bool = Field(default_factory=lambda: False)
    entity_ids: list[uuid.UUID] = Field(default_factory=list, max_length=1000)
    player_ids: list[uuid.UUID] = Field(default_factory=list, max_length=1000)


class KnowerBody(BaseModel):
    """The optional body of the knower PUTs (ADR 0548): how sure this knower is, 0 to 100.
    Omitted leaves it as it is; null clears it."""

    confidence: int | None = Field(default=None, ge=0, le=100)


class KnowledgeOut(BaseModel):
    """GET .../information/{id}/knowers/{knower_entity_id} (ADR 0548): one knower's row, read by
    whoever may act as that knower or has GM-tier sight."""

    knower_entity_id: uuid.UUID
    information_id: uuid.UUID
    confidence: int | None
