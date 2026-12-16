"""Authoring computed stats - see ADR 0104/RFC 0016.

Authoring tier (get_tenant_context: any member, an Author too, ADR 0219), like stat
definitions: a formula defines what a stat *means* for every entity that inherits it,
not a per-character edit.
"""

from __future__ import annotations

import uuid
from collections.abc import Callable
from decimal import Decimal
from typing import Annotated

from fastapi import APIRouter, Body, Depends, Header, Query, Response
from sqlalchemy import func, select
from sqlalchemy.orm import selectinload

from lorenzo_api.activity_log import record_activity
from lorenzo_api.dependencies import (
    CurrentUser,
    SessionDep,
    get_entity_or_404,
    get_tenant_context,
    set_tenant_rls_context,
)
from lorenzo_api.etag import check_if_match, etag_for
from lorenzo_api.exceptions import (
    ComputedStatConflictError,
    ComputedStatCycleError,
    ComputedStatNotFoundError,
    FormulaChainTooDeepError,
    InvalidComputedStatError,
    StatDefinitionNotFoundError,
)
from lorenzo_api.models import (
    ComputedStat,
    ComputedStatComparison,
    ComputedStatContents,
    ComputedStatDice,
    ComputedStatDiceValue,
    ComputedStatExtremum,
    ComputedStatExtremumInput,
    ComputedStatLinear,
    ComputedStatProduct,
    ComputedStatProductFactor,
    ComputedStatRatio,
    ComputedStatSelect,
    ComputedStatSelectStep,
    ComputedStatSum,
    ComputedStatSumTerm,
    EntityStat,
    RoundMode,
    StatDefinition,
    StatValueType,
    VEffectiveStat,
    formula_load_options,
)
from lorenzo_api.schemas.computed_stats import (
    AnyFormulaBody,
    ComputedStatDependentOut,
    ComputedStatOut,
    ComputedStatPreviewIn,
    ComputedStatPreviewOut,
    FormulaBody,
    PreviewInputOut,
)
from lorenzo_api.stat_contents import load_contents
from lorenzo_api.stat_evaluation import (
    MAX_FORMULA_CHAIN,
    ComparisonFormula,
    ContentsFormula,
    DiceFormula,
    DiceValueFormula,
    ExtremumFormula,
    Formula,
    LinearFormula,
    ProductFormula,
    RatioFormula,
    SelectFormula,
    SelectResult,
    SumFormula,
    always_whole,
    evaluate,
    formula_of,
    input_ids,
    longest_formula_chain,
    same_entity_input_ids,
)
from lorenzo_api.vocabulary_check import WARNINGS_HELP, warnings_for_write

router = APIRouter(
    prefix="/tenants/{tenant_id}",
    tags=["computed-stats"],
    dependencies=[Depends(get_tenant_context)],
)

_NUMERIC = (StatValueType.INT, StatValueType.FLOAT)
# What a linear, sum, min or max formula reads (ADR 0444): a bool is 1 or 0, an enum is its
# `sort_order`.
_READABLE = (StatValueType.INT, StatValueType.FLOAT, StatValueType.BOOL, StatValueType.ENUM)


async def _get_stat_definition_or_404(
    session: SessionDep, stat_definition_id: uuid.UUID, tenant_id: uuid.UUID
) -> StatDefinition:
    stmt = (
        select(StatDefinition)
        .where(StatDefinition.id == stat_definition_id, StatDefinition.tenant_id == tenant_id)
        .options(selectinload(StatDefinition.enum_values))
    )
    stat_definition = (await session.execute(stmt)).scalar_one_or_none()
    if stat_definition is None:
        raise StatDefinitionNotFoundError(
            detail=f"No stat definition with id {stat_definition_id} in library or repository "
            f"{tenant_id}"
        )
    return stat_definition


async def _get_own_formula(
    session: SessionDep, *, entity_id: uuid.UUID, stat_definition_id: uuid.UUID
) -> ComputedStat | None:
    stmt = (
        select(ComputedStat)
        .where(
            ComputedStat.entity_id == entity_id,
            ComputedStat.stat_definition_id == stat_definition_id,
        )
        .options(*formula_load_options())
        # updated_at is set by the database on write; a re-read in the same
        # session must replace the identity-map copy.
        .execution_options(populate_existing=True)
    )
    return (await session.execute(stmt)).scalar_one_or_none()


def _check_contents(
    formula: ContentsFormula,
    target: StatDefinition,
    inputs: dict[uuid.UUID, StatDefinition],
    invalid: Callable[[str], InvalidComputedStatError],
) -> None:
    """ADR 0127 and 0447: what a contents formula reads, and the options that fit it."""
    if target.value_type not in _NUMERIC:
        raise invalid("a contents formula produces a number, so the stat must be int or float")
    source = (
        None
        if formula.source_stat_definition_id is None
        else inputs[formula.source_stat_definition_id]
    )
    if source is not None:
        if source.value_type not in _NUMERIC:
            raise invalid(f"a contents formula reads numbers, and {source.name!r} isn't one")
        if target.value_type is StatValueType.INT and source.value_type is not StatValueType.INT:
            raise invalid(
                f"an int stat can't take {source.name!r}, a float: the result could be a "
                "fraction, and a contents formula doesn't round"
            )
    if formula.where_stat_definition_id is not None:
        where = inputs[formula.where_stat_definition_id]
        if where.value_type is not StatValueType.BOOL:
            raise invalid(f"where is a bool stat, and {where.name!r} isn't one")
    if (
        formula.if_none is not None
        and target.value_type is StatValueType.INT
        and formula.if_none != formula.if_none.to_integral_value()
    ):
        raise invalid("an int stat takes a whole number as if_none")


def _check_select(
    formula: SelectFormula,
    target: StatDefinition,
    inputs: dict[uuid.UUID, StatDefinition],
    invalid: Callable[[str], InvalidComputedStatError],
) -> None:
    """ADR 0446's rules for a select: the source and the steps fit the mode, and every result
    fits the target."""
    source = inputs[formula.source]
    if formula.mode == "threshold":
        if source.value_type not in _READABLE:
            raise invalid(f"a threshold select reads a number, and {source.name!r} isn't one")
        keys = [step.threshold for step in formula.steps]
        if any(a is None or b is None or a >= b for a, b in zip(keys, keys[1:], strict=False)):
            raise invalid("the `from` values of a threshold select must rise, step after step")
    else:
        if source.value_type not in (StatValueType.TEXT, StatValueType.ENUM):
            raise invalid(f"a match select reads a text or an enum, and {source.name!r} isn't one")
        values = [step.match_value for step in formula.steps]
        if len(set(values)) != len(values):
            raise invalid("the values of a match select must differ")
        if source.value_type is StatValueType.ENUM:
            allowed = {row.value for row in source.enum_values}
            for value in values:
                if value not in allowed:
                    raise invalid(f"{value!r} is not one of the values of {source.name!r}")

    if target.value_type is StatValueType.DICE:
        raise invalid("a select gives a number, a flag or a text, never dice")
    results: list[SelectResult] = [step.result for step in formula.steps]
    if formula.otherwise is not None:
        results.append(formula.otherwise)
    allowed_targets = {
        StatValueType.INT: "a number",
        StatValueType.FLOAT: "a number",
        StatValueType.BOOL: "a flag",
        StatValueType.TEXT: "a text",
        StatValueType.ENUM: "a text",
    }
    for result in results:
        if result.stat_definition_id is not None:
            result_stat = inputs[result.stat_definition_id]
            if target.value_type not in _NUMERIC:
                raise invalid("a result that is a stat is for an int or float stat")
            if result_stat.value_type not in _READABLE:
                raise invalid(f"a result stat is a number, and {result_stat.name!r} isn't one")
            if (
                target.value_type is StatValueType.INT
                and result_stat.value_type is StatValueType.FLOAT
            ):
                raise invalid(
                    f"an int stat can't take {result_stat.name!r}, a float: a select does not round"
                )
            continue
        kind = (
            "a number"
            if result.number is not None
            else "a flag"
            if result.flag is not None
            else "a text"
        )
        if allowed_targets[target.value_type] != kind:
            raise invalid(
                f"a {target.value_type.value} stat takes "
                f"{allowed_targets[target.value_type]} as a result, not {kind}"
            )
        if target.value_type is StatValueType.INT and (
            result.number is not None and result.number != result.number.to_integral_value()
        ):
            raise invalid("an int stat takes a whole number as a result")
        if target.value_type is StatValueType.ENUM:
            allowed_values = {row.value for row in target.enum_values}
            if result.text not in allowed_values:
                raise invalid(f"{result.text!r} is not one of its allowed values")


def _check_types(
    formula: Formula, target: StatDefinition, inputs: dict[uuid.UUID, StatDefinition]
) -> None:
    """ADR 0104's type rules for each kind."""

    def invalid(detail: str) -> InvalidComputedStatError:
        return InvalidComputedStatError(detail=f"Stat {target.name!r}: {detail}")

    def check_rounding(
        round_mode: RoundMode,
        coefficients: list[Decimal],
        offset: Decimal,
        sources: list[uuid.UUID],
    ) -> None:
        """An int stat can't take a fraction, so it needs a rounding mode -
        unless the result is always whole (ADR 0126)."""
        if target.value_type is not StatValueType.INT or round_mode is not RoundMode.NONE:
            return
        if not always_whole(coefficients, offset, [inputs[i].value_type for i in sources]):
            raise invalid(
                "an int stat needs a rounding mode other than 'none', unless every stat it "
                "reads is an int and every multiplier, coefficient, and offset is whole"
            )

    if isinstance(formula, LinearFormula):
        source = inputs[formula.source_stat_definition_id]
        if source.value_type not in _READABLE:
            raise invalid(f"a linear formula reads a number, and {source.name!r} isn't one")
        if target.value_type not in _NUMERIC:
            raise invalid("a linear formula produces a number, so the stat must be int or float")
        check_rounding(formula.round_mode, [formula.multiplier], formula.offset, input_ids(formula))
        return

    if isinstance(formula, DiceFormula):
        if target.value_type is not StatValueType.DICE:
            raise invalid("a dice formula produces dice, so the stat must be a dice stat")
        for source_id in input_ids(formula):
            source = inputs[source_id]
            if source.value_type is not StatValueType.INT:
                raise invalid(
                    f"a dice formula reads whole numbers, and {source.name!r} isn't an int stat"
                )
        return

    if isinstance(formula, DiceValueFormula):
        source = inputs[formula.source_stat_definition_id]
        if source.value_type is not StatValueType.DICE:
            raise invalid(f"a dice_value reads dice, and {source.name!r} isn't one")
        if target.value_type not in _NUMERIC:
            raise invalid("a dice_value produces a number, so the stat must be int or float")
        if (
            target.value_type is StatValueType.INT
            and formula.read_as == "average"
            and formula.round_mode is RoundMode.NONE
        ):
            raise invalid(
                "an int stat needs a rounding mode other than 'none' for an average, "
                "which dice rarely make whole"
            )
        return

    if isinstance(formula, SelectFormula):
        _check_select(formula, target, inputs, invalid)
        return

    if isinstance(formula, ProductFormula):
        for source_id in input_ids(formula):
            source = inputs[source_id]
            if source.value_type not in _READABLE:
                raise invalid(f"a product multiplies numbers, and {source.name!r} isn't one")
        if target.value_type not in _NUMERIC:
            raise invalid("a product produces a number, so the stat must be int or float")
        check_rounding(formula.round_mode, [formula.multiplier], formula.offset, input_ids(formula))
        return

    if isinstance(formula, RatioFormula):
        for source_id in input_ids(formula):
            source = inputs[source_id]
            if source.value_type not in _READABLE:
                raise invalid(f"a ratio divides numbers, and {source.name!r} isn't one")
        if formula.denominator.constant == 0:
            raise invalid("a ratio can't divide by a constant 0")
        if target.value_type not in _NUMERIC:
            raise invalid("a ratio produces a number, so the stat must be int or float")
        if target.value_type is StatValueType.INT and formula.round_mode is RoundMode.NONE:
            raise invalid("an int stat needs a rounding mode other than 'none' for a ratio")
        return

    if isinstance(formula, ExtremumFormula):
        word = formula.pick
        for source_id in input_ids(formula):
            source = inputs[source_id]
            if source.value_type not in _READABLE:
                raise invalid(f"a {word} reads numbers, and {source.name!r} isn't one")
        if target.value_type not in _NUMERIC:
            raise invalid(f"a {word} produces a number, so the stat must be int or float")
        constants = [o.constant for o in formula.inputs if o.constant is not None]
        check_rounding(formula.round_mode, constants, Decimal(0), input_ids(formula))
        return

    if isinstance(formula, ContentsFormula):
        _check_contents(formula, target, inputs, invalid)
        return

    if isinstance(formula, SumFormula):
        ids = input_ids(formula)
        for term_id in ids:
            source = inputs[term_id]
            if ids.count(term_id) > 1:
                raise invalid(
                    f"a sum reads {source.name!r} more than once; give it one term with a "
                    "coefficient instead"
                )
            if source.value_type not in _READABLE:
                raise invalid(f"a sum reads numbers, and {source.name!r} isn't one")
        if target.value_type not in _NUMERIC:
            raise invalid("a sum produces a number, so the stat must be int or float")
        check_rounding(
            formula.round_mode, [term.coefficient for term in formula.terms], formula.offset, ids
        )
        return

    if (formula.right_stat_definition_id is None) == (formula.right_constant is None):
        raise invalid(
            "a comparison needs exactly one of right_stat_definition_id or right_constant"
        )
    for operand_id in input_ids(formula):
        operand = inputs[operand_id]
        if operand.value_type not in _NUMERIC:
            raise invalid(f"a comparison reads numbers, and {operand.name!r} isn't one")
    if target.value_type is StatValueType.BOOL:
        if formula.true_value is not None or formula.false_value is not None:
            raise invalid("a bool stat takes the comparison's outcome; leave the result values out")
        return
    if target.value_type not in (StatValueType.TEXT, StatValueType.ENUM):
        raise invalid("a comparison produces a bool, text, or enum value")
    if formula.true_value is None or formula.false_value is None:
        raise invalid("a text or enum stat needs both true_value and false_value")
    if target.value_type is StatValueType.ENUM:
        allowed = {row.value for row in target.enum_values}
        for result in (formula.true_value, formula.false_value):
            if result not in allowed:
                raise invalid(f"{result!r} is not one of its allowed values")


async def _check_no_cycle(
    session: SessionDep,
    *,
    tenant_id: uuid.UUID,
    entity_id: uuid.UUID,
    target_id: uuid.UUID,
    new_inputs: list[uuid.UUID],
) -> None:
    """ADR 0104: the graph is tenant-wide at the stat-definition level -
    an edge from each formula's stat to each stat it reads, across every
    entity. Conservative (it can reject formulas on unrelated entities that
    could never meet at runtime) but sound: any runtime cycle needs one
    here. A separate graph from entity_prototype's, which keeps its own
    trigger (ADR 0015).
    """
    stmt = (
        select(ComputedStat)
        .where(ComputedStat.tenant_id == tenant_id)
        .options(*formula_load_options())
    )
    edges: dict[uuid.UUID, set[uuid.UUID]] = {}
    for row in (await session.execute(stmt)).scalars():
        if row.entity_id == entity_id and row.stat_definition_id == target_id:
            continue  # the formula being replaced
        edges.setdefault(row.stat_definition_id, set()).update(row.source_stat_definition_ids())
    edges.setdefault(target_id, set()).update(new_inputs)

    # Depth-first from the target: reaching it again closes a cycle.
    stack: list[tuple[uuid.UUID, list[uuid.UUID]]] = [(target_id, [target_id])]
    seen: set[uuid.UUID] = set()
    while stack:
        node, path = stack.pop()
        for successor in edges.get(node, ()):
            if successor == target_id:
                result = await session.execute(
                    select(StatDefinition.id, StatDefinition.name).where(
                        StatDefinition.id.in_([*path, target_id])
                    )
                )
                names = {row_id: name for row_id, name in result.tuples()}
                chain = " -> ".join(names.get(step, str(step)) for step in [*path, target_id])
                raise ComputedStatCycleError(detail=f"Formula dependencies would loop: {chain}")
            if successor not in seen:
                seen.add(successor)
                stack.append((successor, [*path, successor]))

    # ADR 0443: evaluation follows a chain one formula at a time, so a write may not make one
    # longer than MAX_FORMULA_CHAIN. Only a chain through this stat is this write's doing; a
    # longer one already stored stays as it is.
    length = longest_formula_chain(edges, target_id)
    if length > MAX_FORMULA_CHAIN:
        raise FormulaChainTooDeepError(
            detail=f"That formula would make a chain of {length} formulas, one reading the next; "
            f"the limit is {MAX_FORMULA_CHAIN}"
        )


async def _validate(
    session: SessionDep,
    *,
    tenant_id: uuid.UUID,
    entity_id: uuid.UUID,
    target: StatDefinition,
    formula: Formula,
) -> dict[uuid.UUID, StatDefinition]:
    """Every write-time check (ADR 0104), shared by PUT and preview.
    Returns the input stat definitions by id. A contents formula may read
    its own stat - on the things inside, a level down (ADR 0127) - and adds
    no edge to the cycle check."""
    ids = input_ids(formula)
    edges = same_entity_input_ids(formula)
    if target.id in edges:
        raise InvalidComputedStatError(detail=f"Stat {target.name!r} can't read itself")
    rows = (
        await session.execute(
            select(StatDefinition)
            .where(StatDefinition.id.in_(ids), StatDefinition.tenant_id == tenant_id)
            .options(selectinload(StatDefinition.enum_values))
        )
    ).scalars()
    inputs = {row.id: row for row in rows}
    missing = [str(i) for i in ids if i not in inputs]
    if missing:
        raise InvalidComputedStatError(
            detail=f"Not a stat definition in this library or repository: {', '.join(missing)}"
        )
    _check_types(formula, target, inputs)

    direct = await session.get(EntityStat, (entity_id, target.id))
    if direct is not None:
        raise ComputedStatConflictError(
            detail=(
                f"Entity {entity_id} has a direct value for {target.name!r}; "
                "clear it before giving it a formula"
            )
        )
    await _check_no_cycle(
        session, tenant_id=tenant_id, entity_id=entity_id, target_id=target.id, new_inputs=edges
    )
    return inputs


def _formula_from_body(body: AnyFormulaBody) -> Formula:
    return body.to_formula()


def _concrete_row(
    formula: Formula, *, entity_id: uuid.UUID, stat_definition_id: uuid.UUID, tenant_id: uuid.UUID
) -> (
    ComputedStatLinear
    | ComputedStatComparison
    | ComputedStatSum
    | ComputedStatContents
    | ComputedStatExtremum
    | ComputedStatProduct
    | ComputedStatRatio
    | ComputedStatSelect
    | ComputedStatDiceValue
    | ComputedStatDice
):
    key = {
        "entity_id": entity_id,
        "stat_definition_id": stat_definition_id,
        "tenant_id": tenant_id,
    }
    if isinstance(formula, SelectFormula):
        otherwise = formula.otherwise
        return ComputedStatSelect(
            **key,
            source_stat_definition_id=formula.source,
            mode=formula.mode,
            otherwise_number=None if otherwise is None else otherwise.number,
            otherwise_text=None if otherwise is None else otherwise.text,
            otherwise_bool=None if otherwise is None else otherwise.flag,
            otherwise_stat_definition_id=None
            if otherwise is None
            else otherwise.stat_definition_id,
            steps=[
                ComputedStatSelectStep(
                    **key,
                    position=position,
                    threshold=step.threshold,
                    match_value=step.match_value,
                    result_number=step.result.number,
                    result_text=step.result.text,
                    result_bool=step.result.flag,
                    result_stat_definition_id=step.result.stat_definition_id,
                )
                for position, step in enumerate(formula.steps)
            ],
        )
    if isinstance(formula, ProductFormula):
        return ComputedStatProduct(
            **key,
            multiplier=formula.multiplier,
            offset=formula.offset,
            round_mode=formula.round_mode.value,
            factors=[
                ComputedStatProductFactor(**key, position=position, source_stat_definition_id=f)
                for position, f in enumerate(formula.factors)
            ],
        )
    if isinstance(formula, RatioFormula):
        return ComputedStatRatio(
            **key,
            numerator_stat_definition_id=formula.numerator,
            denominator_stat_definition_id=formula.denominator.stat_definition_id,
            denominator_constant=formula.denominator.constant,
            multiplier=formula.multiplier,
            offset=formula.offset,
            round_mode=formula.round_mode.value,
        )
    if isinstance(formula, ExtremumFormula):
        return ComputedStatExtremum(
            **key,
            pick=formula.pick,
            round_mode=formula.round_mode.value,
            inputs=[
                ComputedStatExtremumInput(
                    **key,
                    position=position,
                    source_stat_definition_id=operand.stat_definition_id,
                    constant=operand.constant,
                )
                for position, operand in enumerate(formula.inputs)
            ],
        )
    if isinstance(formula, DiceFormula):
        return ComputedStatDice(
            **key,
            count_stat_definition_id=formula.count_stat_definition_id,
            count_constant=formula.count_constant,
            sides_stat_definition_id=formula.sides_stat_definition_id,
            sides_constant=formula.sides_constant,
        )
    if isinstance(formula, DiceValueFormula):
        return ComputedStatDiceValue(
            **key,
            source_stat_definition_id=formula.source_stat_definition_id,
            read_as=formula.read_as,
            round_mode=formula.round_mode.value,
        )
    if isinstance(formula, LinearFormula):
        return ComputedStatLinear(
            **key,
            source_stat_definition_id=formula.source_stat_definition_id,
            multiplier=formula.multiplier,
            offset=formula.offset,
            round_mode=formula.round_mode.value,
        )
    if isinstance(formula, ContentsFormula):
        return ComputedStatContents(
            **key,
            source_stat_definition_id=formula.source_stat_definition_id,
            aggregate=formula.aggregate,
            only_active=formula.only_active,
            only_kind=formula.only_kind,
            where_stat_definition_id=formula.where_stat_definition_id,
            if_none=formula.if_none,
        )
    if isinstance(formula, SumFormula):
        return ComputedStatSum(
            **key,
            offset=formula.offset,
            round_mode=formula.round_mode.value,
            terms=[
                ComputedStatSumTerm(
                    **key,
                    source_stat_definition_id=term.source_stat_definition_id,
                    coefficient=term.coefficient,
                    position=position,
                )
                for position, term in enumerate(formula.terms)
            ],
        )
    assert isinstance(formula, ComparisonFormula)
    return ComputedStatComparison(
        **key,
        left_stat_definition_id=formula.left_stat_definition_id,
        comparator=formula.comparator.value,
        right_stat_definition_id=formula.right_stat_definition_id,
        right_constant=formula.right_constant,
        true_value=formula.true_value,
        false_value=formula.false_value,
    )


def _out(row: ComputedStat) -> ComputedStatOut:
    formula = formula_of(row)
    assert formula is not None
    return ComputedStatOut.from_row(row, formula)


@router.get("/entities/{entity_id}/computed-stats")
async def list_entity_computed_stats(
    tenant_id: uuid.UUID, entity_id: uuid.UUID, session: SessionDep
) -> list[ComputedStatOut]:
    """The formulas this entity holds itself - not inherited ones (ADR
    0104). Unpaginated: bounded by the tenant's stat definitions."""
    await get_entity_or_404(session, entity_id, tenant_id)
    stmt = (
        select(ComputedStat)
        .where(ComputedStat.entity_id == entity_id, ComputedStat.tenant_id == tenant_id)
        .options(*formula_load_options())
        .order_by(ComputedStat.stat_definition_id)
    )
    rows = (await session.execute(stmt)).scalars().all()
    return [_out(row) for row in rows if formula_of(row) is not None]


@router.put("/entities/{entity_id}/computed-stats/{stat_definition_id}")
async def set_computed_stat(
    tenant_id: uuid.UUID,
    entity_id: uuid.UUID,
    stat_definition_id: uuid.UUID,
    body: Annotated[FormulaBody, Body()],
    response: Response,
    session: SessionDep,
    user: CurrentUser,
    if_match: Annotated[str | None, Header()] = None,
    warnings: Annotated[bool, Query(description=WARNINGS_HELP)] = False,
) -> ComputedStatOut:
    """Creates or replaces this entity's formula for one stat - ADR 0104.
    Check order: entity and stat definition (404), If-Match against the
    existing formula (412), then the formula itself - inputs, types, the
    direct-value conflict (409), and cycles (422). A kind change replaces
    the concrete row.
    """
    await get_entity_or_404(session, entity_id, tenant_id)
    target = await _get_stat_definition_or_404(session, stat_definition_id, tenant_id)
    existing = await _get_own_formula(
        session, entity_id=entity_id, stat_definition_id=stat_definition_id
    )
    if existing is not None:
        check_if_match(if_match, updated_at=existing.updated_at)
    formula = _formula_from_body(body)
    await _validate(
        session, tenant_id=tenant_id, entity_id=entity_id, target=target, formula=formula
    )

    concrete = _concrete_row(
        formula, entity_id=entity_id, stat_definition_id=stat_definition_id, tenant_id=tenant_id
    )
    if existing is None:
        existing = ComputedStat(
            entity_id=entity_id, stat_definition_id=stat_definition_id, tenant_id=tenant_id
        )
        session.add(existing)
        await session.flush()
    else:
        # Remove the old concrete row first: the new one reuses its key.
        existing.linear = None
        existing.comparison = None
        existing.sum = None
        existing.contents = None
        existing.extremum = None
        existing.product = None
        existing.ratio = None
        existing.select = None
        existing.dice_value = None
        existing.dice = None
        await session.flush()
        existing.updated_at = func.now()
    session.add(concrete)
    await record_activity(
        session,
        tenant_id=tenant_id,
        actor_id=user.id,
        action="computed_stat.set",
        target_type="entity",
        target_id=entity_id,
        detail=f"stat_definition={stat_definition_id}, kind={body.kind}",
    )
    await session.commit()
    await set_tenant_rls_context(session, tenant_id)

    saved = await _get_own_formula(
        session, entity_id=entity_id, stat_definition_id=stat_definition_id
    )
    assert saved is not None
    response.headers["ETag"] = etag_for(saved.updated_at)
    written = _out(saved)
    if warnings:
        # The check reads the entry as it now is (ADR 0461): it refuses nothing, the write is made.
        written.warnings = await warnings_for_write(
            session,
            tenant_id=tenant_id,
            user_id=user.id,
            entity_id=entity_id,
            stat_definition_id=stat_definition_id,
        )
    return written


@router.delete("/entities/{entity_id}/computed-stats/{stat_definition_id}", status_code=204)
async def delete_computed_stat(
    tenant_id: uuid.UUID,
    entity_id: uuid.UUID,
    stat_definition_id: uuid.UUID,
    session: SessionDep,
    user: CurrentUser,
    if_match: Annotated[str | None, Header()] = None,
) -> None:
    """Removes this entity's own formula; the stat is inherited (or
    unset) again - ADR 0104. Check the dependents lookup first: other
    formulas may read this stat."""
    await get_entity_or_404(session, entity_id, tenant_id)
    existing = await _get_own_formula(
        session, entity_id=entity_id, stat_definition_id=stat_definition_id
    )
    if existing is None:
        raise ComputedStatNotFoundError(
            detail=f"Entity {entity_id} has no formula of its own for {stat_definition_id}"
        )
    check_if_match(if_match, updated_at=existing.updated_at)
    await session.delete(existing)
    await record_activity(
        session,
        tenant_id=tenant_id,
        actor_id=user.id,
        action="computed_stat.deleted",
        target_type="entity",
        target_id=entity_id,
        detail=f"stat_definition={stat_definition_id}",
    )
    await session.commit()


@router.post("/entities/{entity_id}/computed-stats/{stat_definition_id}/preview")
async def preview_computed_stat(
    tenant_id: uuid.UUID,
    entity_id: uuid.UUID,
    stat_definition_id: uuid.UUID,
    session: SessionDep,
    body: ComputedStatPreviewIn | None = None,
) -> ComputedStatPreviewOut:
    """Evaluates a stat on this entity without saving anything - ADR 0104.
    With a formula, every write-time check runs first, then the unsaved
    formula is evaluated in place of whatever would otherwise resolve.
    Without one, it reports whatever currently resolves.
    """
    await get_entity_or_404(session, entity_id, tenant_id)
    target = await _get_stat_definition_or_404(session, stat_definition_id, tenant_id)
    stats = (
        (
            await session.execute(
                select(VEffectiveStat)
                .where(VEffectiveStat.entity_id == entity_id)
                .options(
                    selectinload(VEffectiveStat.stat_definition),
                    selectinload(VEffectiveStat.stat_definition).selectinload(
                        StatDefinition.enum_values
                    ),
                    *formula_load_options(selectinload(VEffectiveStat.computed_stat)),
                )
            )
        )
        .scalars()
        .all()
    )

    candidate = (
        _formula_from_body(body.formula) if body is not None and body.formula is not None else None
    )
    # What a contents formula reads, when one is involved (ADR 0127).
    contents = (
        await load_contents(session, tenant_id=tenant_id, root_ids=[entity_id])
        if isinstance(candidate, ContentsFormula)
        or any(s.computed_stat is not None and s.computed_stat.contents for s in stats)
        else None
    )

    formula: Formula | None
    if candidate is not None:
        formula = candidate
        await _validate(
            session, tenant_id=tenant_id, entity_id=entity_id, target=target, formula=formula
        )
        values = evaluate(
            stats,
            overrides={target.id: (formula, target.value_type)},
            entity_id=entity_id,
            contents=contents,
        )
    else:
        values = evaluate(stats, entity_id=entity_id, contents=contents)
        winner = next((s for s in stats if s.stat_definition_id == target.id), None)
        if winner is None:
            return ComputedStatPreviewOut(
                stat_definition_id=target.id, value=None, source="unset", inputs=[]
            )
        if winner.computed_entity_id is None:
            return ComputedStatPreviewOut(
                stat_definition_id=target.id,
                value=values.get(target.id),
                source="direct",
                inputs=[],
            )
        formula = formula_of(winner.computed_stat) if winner.computed_stat else None

    # A contents formula's inputs are spread over what's inside: none listed.
    inputs: list[PreviewInputOut] = []
    if formula is not None and not isinstance(formula, ContentsFormula):
        ids = input_ids(formula)
        result = await session.execute(
            select(StatDefinition.id, StatDefinition.name).where(StatDefinition.id.in_(ids))
        )
        names = {row_id: name for row_id, name in result.tuples()}
        inputs = [
            PreviewInputOut(stat_definition_id=i, name=names.get(i, str(i)), value=values.get(i))
            for i in ids
        ]
    return ComputedStatPreviewOut(
        stat_definition_id=target.id,
        value=values.get(target.id),
        source="computed",
        inputs=inputs,
    )


@router.get("/stat-definitions/{stat_definition_id}/dependents")
async def list_stat_dependents(
    tenant_id: uuid.UUID, stat_definition_id: uuid.UUID, session: SessionDep
) -> list[ComputedStatDependentOut]:
    """Every formula in the tenant that reads this stat - check before
    changing or removing it (ADR 0104, after ADR 0073's prototype reverse
    lookup)."""
    await _get_stat_definition_or_404(session, stat_definition_id, tenant_id)
    linear = (
        await session.execute(
            select(ComputedStatLinear.entity_id, ComputedStatLinear.stat_definition_id).where(
                ComputedStatLinear.source_stat_definition_id == stat_definition_id,
                ComputedStatLinear.tenant_id == tenant_id,
            )
        )
    ).tuples()
    built = (
        await session.execute(
            select(ComputedStatDice.entity_id, ComputedStatDice.stat_definition_id)
            .where(
                (ComputedStatDice.count_stat_definition_id == stat_definition_id)
                | (ComputedStatDice.sides_stat_definition_id == stat_definition_id),
                ComputedStatDice.tenant_id == tenant_id,
            )
            .distinct()
        )
    ).tuples()
    reading = (
        await session.execute(
            select(ComputedStatDiceValue.entity_id, ComputedStatDiceValue.stat_definition_id).where(
                ComputedStatDiceValue.source_stat_definition_id == stat_definition_id,
                ComputedStatDiceValue.tenant_id == tenant_id,
            )
        )
    ).tuples()
    comparison = (
        await session.execute(
            select(
                ComputedStatComparison.entity_id, ComputedStatComparison.stat_definition_id
            ).where(
                (ComputedStatComparison.left_stat_definition_id == stat_definition_id)
                | (ComputedStatComparison.right_stat_definition_id == stat_definition_id),
                ComputedStatComparison.tenant_id == tenant_id,
            )
        )
    ).tuples()
    summed = (
        await session.execute(
            select(ComputedStatSumTerm.entity_id, ComputedStatSumTerm.stat_definition_id).where(
                ComputedStatSumTerm.source_stat_definition_id == stat_definition_id,
                ComputedStatSumTerm.tenant_id == tenant_id,
            )
        )
    ).tuples()
    contained = (
        await session.execute(
            select(ComputedStatContents.entity_id, ComputedStatContents.stat_definition_id).where(
                (ComputedStatContents.source_stat_definition_id == stat_definition_id)
                | (ComputedStatContents.where_stat_definition_id == stat_definition_id),
                ComputedStatContents.tenant_id == tenant_id,
            )
        )
    ).tuples()
    picked = (
        await session.execute(
            select(
                ComputedStatExtremum.entity_id,
                ComputedStatExtremum.stat_definition_id,
                ComputedStatExtremum.pick,
            )
            .join(
                ComputedStatExtremumInput,
                (ComputedStatExtremumInput.entity_id == ComputedStatExtremum.entity_id)
                & (
                    ComputedStatExtremumInput.stat_definition_id
                    == ComputedStatExtremum.stat_definition_id
                ),
            )
            .where(
                ComputedStatExtremumInput.source_stat_definition_id == stat_definition_id,
                ComputedStatExtremum.tenant_id == tenant_id,
            )
            .distinct()
        )
    ).tuples()
    multiplied = (
        await session.execute(
            select(
                ComputedStatProductFactor.entity_id, ComputedStatProductFactor.stat_definition_id
            )
            .where(
                ComputedStatProductFactor.source_stat_definition_id == stat_definition_id,
                ComputedStatProductFactor.tenant_id == tenant_id,
            )
            .distinct()
        )
    ).tuples()
    divided = (
        await session.execute(
            select(ComputedStatRatio.entity_id, ComputedStatRatio.stat_definition_id).where(
                (ComputedStatRatio.numerator_stat_definition_id == stat_definition_id)
                | (ComputedStatRatio.denominator_stat_definition_id == stat_definition_id),
                ComputedStatRatio.tenant_id == tenant_id,
            )
        )
    ).tuples()
    selecting = (
        await session.execute(
            select(ComputedStatSelect.entity_id, ComputedStatSelect.stat_definition_id)
            .outerjoin(
                ComputedStatSelectStep,
                (ComputedStatSelectStep.entity_id == ComputedStatSelect.entity_id)
                & (
                    ComputedStatSelectStep.stat_definition_id
                    == ComputedStatSelect.stat_definition_id
                ),
            )
            .where(
                ComputedStatSelect.tenant_id == tenant_id,
                (ComputedStatSelect.source_stat_definition_id == stat_definition_id)
                | (ComputedStatSelect.otherwise_stat_definition_id == stat_definition_id)
                | (ComputedStatSelectStep.result_stat_definition_id == stat_definition_id),
            )
            .distinct()
        )
    ).tuples()
    dependents = (
        [
            ComputedStatDependentOut(entity_id=e, stat_definition_id=s, kind="linear")
            for e, s in linear
        ]
        + [
            ComputedStatDependentOut(entity_id=e, stat_definition_id=s, kind="select")
            for e, s in selecting
        ]
        + [
            ComputedStatDependentOut(entity_id=e, stat_definition_id=s, kind="dice_value")
            for e, s in reading
        ]
        + [
            ComputedStatDependentOut(entity_id=e, stat_definition_id=s, kind="dice")
            for e, s in built
        ]
        + [
            ComputedStatDependentOut(entity_id=e, stat_definition_id=s, kind="product")
            for e, s in multiplied
        ]
        + [
            ComputedStatDependentOut(entity_id=e, stat_definition_id=s, kind="ratio")
            for e, s in divided
        ]
        + [
            ComputedStatDependentOut(entity_id=e, stat_definition_id=s, kind=pick)
            for e, s, pick in picked
        ]
        + [
            ComputedStatDependentOut(entity_id=e, stat_definition_id=s, kind="comparison")
            for e, s in comparison
        ]
        + [
            ComputedStatDependentOut(entity_id=e, stat_definition_id=s, kind="sum")
            for e, s in summed
        ]
        + [
            ComputedStatDependentOut(entity_id=e, stat_definition_id=s, kind="contents")
            for e, s in contained
        ]
    )
    return sorted(dependents, key=lambda d: (str(d.entity_id), str(d.stat_definition_id)))
