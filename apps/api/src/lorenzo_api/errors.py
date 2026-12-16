"""RFC 9457 ("Problem Details for HTTP APIs") error responses.

Wires fastapi-problem's exception handler onto the app so HTTPException,
request-validation errors, and any unhandled exception all render as
application/problem+json instead of FastAPI's default ad hoc shapes.

Two things are this app's own (ADR 0577): a name the database finds taken is the 409 the check
before it gives, on whatever route it happens, and an exception nobody expected says only that,
because its text can be a database statement. The log has the rest.
"""

from fastapi import FastAPI, Request, Response
from fastapi_problem.error import Problem
from fastapi_problem.handler import ExceptionHandler, add_exception_handler, new_exception_handler
from sqlalchemy.exc import IntegrityError

from lorenzo_api.exceptions import CampaignSlugConflictError, EntitySlugConflictError

# The unique constraints that say a slug is taken, and the answer each gives.
_TAKEN = {
    "entity_slug_tenant_id_slug_key": EntitySlugConflictError,
    "campaign_tenant_id_slug_key": CampaignSlugConflictError,
}


def _taken_name(error: IntegrityError) -> Problem | None:
    text = str(error.orig)
    for constraint, problem in _TAKEN.items():
        if f'"{constraint}"' in text:
            return problem(detail="That slug is already in use.")
    return None


def _unexpected(_handler: ExceptionHandler, _request: Request, _error: Exception) -> Problem:
    return Problem(
        title="Unhandled exception occurred.",
        type_="unhandled-exception",
        detail="Something went wrong on our side.",
    )


def register_error_handlers(app: FastAPI) -> None:
    handler = new_exception_handler()
    # Last, so that it answers only for what no other handler knows.
    handler.handlers[Exception] = _unexpected
    add_exception_handler(app, handler)

    async def integrity_error(request: Request, error: Exception) -> Response:
        taken = _taken_name(error) if isinstance(error, IntegrityError) else None
        if taken is None:
            raise error  # unexpected: logged, and answered as any other is
        return handler(request, taken)

    app.add_exception_handler(IntegrityError, integrity_error)
