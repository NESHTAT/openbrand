"""Bound concurrent Argon2 allocations in each API process."""

from contextlib import contextmanager
from threading import BoundedSemaphore

from argon2 import PasswordHasher
from fastapi import HTTPException


class PasswordService:
    def __init__(self):
        self._argon = PasswordHasher()
        self._slots = BoundedSemaphore(2)

    @contextmanager
    def _capacity(self):
        if not self._slots.acquire(timeout=0.3):
            raise HTTPException(503, "Сервис входа занят. Повторите попытку.", headers={"Retry-After": "2"})
        try:
            yield
        finally:
            self._slots.release()

    def hash(self, password: str) -> str:
        with self._capacity():
            return self._argon.hash(password)

    def verify(self, encoded: str, password: str) -> bool:
        with self._capacity():
            return self._argon.verify(encoded, password)
