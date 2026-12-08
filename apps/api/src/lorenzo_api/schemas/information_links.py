"""Verdicts and derivations between information rows, and a claim's outcome (ADR 0549)."""

import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel

Verdict = Literal["confirms", "refutes", "partial", "moot"]
Outcome = Literal["unresolved", "confirmed", "refuted", "partial", "moot", "contested"]


class VerdictCreate(BaseModel):
    """The evidence must already exist. Send `supersedes_verdict_id` when the claim already has
    a verdict you can see: the newest one."""

    evidence_information_id: uuid.UUID
    verdict: Verdict
    supersedes_verdict_id: uuid.UUID | None = None


class VerdictOut(BaseModel):
    """`supersedes_verdict_id` is the nearest earlier verdict in the chain that this caller can
    see, or null."""

    id: uuid.UUID
    claim_information_id: uuid.UUID
    evidence_information_id: uuid.UUID
    verdict: Verdict
    supersedes_verdict_id: uuid.UUID | None
    created_at: datetime


class DerivationCreate(BaseModel):
    """The information this one retells."""

    to_information_id: uuid.UUID


class DerivationOut(BaseModel):
    """`from_information_id` retells `to_information_id`."""

    id: uuid.UUID
    from_information_id: uuid.UUID
    to_information_id: uuid.UUID
    created_at: datetime


class InformationLinks(BaseModel):
    """Every link of one information row that this caller can see both ends of, and the outcome
    of the row as a claim, derived for this caller. Do not cache it across users."""

    outcome: Outcome
    verdicts_on_claim: list[VerdictOut]
    verdicts_as_evidence: list[VerdictOut]
    derived_from: list[DerivationOut]
    retold_by: list[DerivationOut]


__all__ = [
    "DerivationCreate",
    "DerivationOut",
    "InformationLinks",
    "Outcome",
    "Verdict",
    "VerdictCreate",
    "VerdictOut",
]
