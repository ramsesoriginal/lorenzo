"""The API's version of a row, worked out from the `updated_at` it was read with, so a list read can
carry the version each write needs without one more read a row (apps/api's `etag.py` says it so)."""

from __future__ import annotations

from datetime import datetime

from pydantic import TypeAdapter

_TIMESTAMP: TypeAdapter[datetime] = TypeAdapter(datetime)

# The version of something that was not there when it was read. It is no version the API gives, so a
# write that carries it is refused when the row has been made since, and goes through when not.
ABSENT = 'W/"absent"'


def etag_for(updated_at: datetime) -> str:
    return f'W/"{_TIMESTAMP.dump_python(updated_at, mode="json")}"'
