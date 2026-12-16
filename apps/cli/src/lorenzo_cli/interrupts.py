"""Stopping a run of writes (ADR 0576): the first Ctrl-C or termination signal asks it to stop after
the requests in flight, the second stops it at once."""

from __future__ import annotations

import os
import signal
import threading
from collections.abc import Iterator
from contextlib import contextmanager
from types import FrameType

from lorenzo_cli import console

# What a shell gives a program that Ctrl-C ended.
INTERRUPTED = 130

_SIGNALS = ("SIGINT", "SIGTERM", "SIGBREAK")


class Stop:
    """Whether a run was asked to stop, and whether at once. The run looks: nothing is raised in
    the middle of what it is doing."""

    def __init__(self) -> None:
        self.asked = False
        self.at_once = False
        self._told = False

    def signalled(self, signum: int, frame: FrameType | None) -> None:
        self.at_once = self.asked
        self.asked = True

    def tell(self) -> None:
        """Say once that it is stopping. Not from the signal itself, which can arrive in the middle
        of another line."""
        if self.asked and not self._told:
            self._told = True
            console.notice(
                "Stopping when the requests in flight are done. Ctrl-C again stops at once."
            )


@contextmanager
def stoppable() -> Iterator[Stop]:
    """The signals ask this `Stop` while the block runs, and do what they did before after it."""
    stop = Stop()
    if threading.current_thread() is not threading.main_thread():
        yield stop  # only the main thread takes signals
        return
    known = [getattr(signal, name) for name in _SIGNALS if hasattr(signal, name)]
    before = {signum: signal.signal(signum, stop.signalled) for signum in known}
    try:
        yield stop
    finally:
        for signum, handler in before.items():
            signal.signal(signum, handler)


def leave_now() -> None:
    """End the process without waiting for the threads whose requests are still under way."""
    console.out.file.flush()
    console.err.file.flush()
    os._exit(INTERRUPTED)
