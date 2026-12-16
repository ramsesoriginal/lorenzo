"""POST /tenants/{t}/entities/batch (ADR 0578): many new entries with their values and notes."""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field, model_validator

from lorenzo_api.schemas.dice import DiceIn
from lorenzo_api.schemas.entities import EntityCreate, InformationCreate

# What one request may hold, over all of its entries.
MAX_ENTRIES = 200
MAX_NOTES = 1_000
MAX_VALUES = 5_000
MAX_KNOWERS = 5_000
MAX_TEXT_BYTES = 4_000_000
# The refusals one answer lists.
MAX_REFUSALS = 100


class BatchKnower(BaseModel):
    """Who knows a note: an entry of the library or of the same request."""

    entity_id: uuid.UUID
    confidence: int | None = Field(default=None, ge=0, le=100)


class BatchInformation(InformationCreate):
    """A note as `POST /entities/{id}/information` takes it, with its knowers."""

    id: uuid.UUID
    knowers: list[BatchKnower] = []


class BatchStat(BaseModel):
    """An own value. The entry also gets the group of the stat."""

    stat_definition_id: uuid.UUID
    value: int | str | float | bool | DiceIn


class BatchEntry(EntityCreate):
    """An entry as `POST /entities` takes it, with its own values and its notes."""

    id: uuid.UUID
    stats: list[BatchStat] = []
    information: list[BatchInformation] = []

    @model_validator(mode="after")
    def _once(self) -> BatchEntry:
        if len({stat.stat_definition_id for stat in self.stats}) < len(self.stats):
            raise ValueError("a stat is given twice")
        for note in self.information:
            if len({knower.entity_id for knower in note.knowers}) < len(note.knowers):
                raise ValueError("a knower is given twice")
        return self


class EntityBatchRequest(BaseModel):
    """The entries may name one another, in any order."""

    entries: list[BatchEntry] = Field(min_length=1, max_length=MAX_ENTRIES)

    @model_validator(mode="after")
    def _within_limits(self) -> EntityBatchRequest:
        notes = [note for entry in self.entries for note in entry.information]
        if len({entry.id for entry in self.entries}) < len(self.entries):
            raise ValueError("an entry's id is given twice")
        if len({note.id for note in notes}) < len(notes):
            raise ValueError("a note's id is given twice")
        for what, count, limit in (
            ("notes", len(notes), MAX_NOTES),
            ("values", sum(len(entry.stats) for entry in self.entries), MAX_VALUES),
            ("knowers", sum(len(note.knowers) for note in notes), MAX_KNOWERS),
            ("bytes of text", sum(len(note.content.encode()) for note in notes), MAX_TEXT_BYTES),
        ):
            if count > limit:
                raise ValueError(f"a request holds at most {limit:,} {what}, not {count:,}")
        return self


class EntityBatchRow(BaseModel):
    id: uuid.UUID
    status: Literal["created", "existing"]
    # The entry's version, as its own read gives it.
    updated_at: datetime


class EntityBatchOut(BaseModel):
    """One row for each entry, in the order of the request."""

    entries: list[EntityBatchRow]


class EntityBatchRefusal(BaseModel):
    """One row at fault, with the answer the route for one row would give."""

    # The entry in the request, counted from 0, and the field in it: `slug`, `stats[2].value`,
    # `information[0].knowers[1].entity_id`.
    index: int
    id: uuid.UUID
    field: str
    type: str
    title: str
    status: int
    detail: str | None


class EntityBatchProblem(BaseModel):
    """Nothing was written. `refused` lists the rows at fault, and `refused_count` counts them all.
    A body of the wrong shape gets the usual validation problem, with `errors`, and neither."""

    type: str
    title: str
    status: int
    detail: str | None = None
    refused: list[EntityBatchRefusal] = Field(default=[], max_length=MAX_REFUSALS)
    refused_count: int = 0
