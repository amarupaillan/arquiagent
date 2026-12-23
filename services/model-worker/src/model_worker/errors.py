"""The one error the reconstruction raises on purpose: a code for the machine and a sentence for
the person."""

from __future__ import annotations


class ScanError(Exception):
    """The scan cannot be reconstructed. Trying again with the same photos gives the same, unless
    `retryable`."""

    def __init__(self, code: str, message: str, *, retryable: bool = False) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.retryable = retryable
