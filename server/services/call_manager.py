"""In-memory connection, presence, and active call managers.

Designed with clean, narrow methods so the backing store can be swapped for
Redis pub/sub when scaling beyond a single FastAPI worker.
"""

import asyncio
from dataclasses import dataclass, field
from typing import Literal
import uuid

from fastapi import WebSocket

from core.languages import supports_tts

CallStatus = Literal["ringing", "active"]

CALL_RING_TIMEOUT_SECONDS = 30


@dataclass
class ActiveCall:
    call_id: uuid.UUID
    caller_id: uuid.UUID
    caller_name: str
    callee_id: uuid.UUID
    callee_name: str
    caller_spoken_language: str = "en-IN"
    caller_listening_language: str = "en-IN"
    callee_spoken_language: str = "en-IN"
    callee_listening_language: str = "en-IN"
    translation_enabled: bool = False
    status: CallStatus = "ringing"
    timeout_task: asyncio.Task[None] | None = field(default=None, repr=False)

    def other_participant(self, user_id: uuid.UUID) -> uuid.UUID | None:
        if user_id == self.caller_id:
            return self.callee_id
        if user_id == self.callee_id:
            return self.caller_id
        return None

    def get_languages_for_user(self, user_id: uuid.UUID) -> tuple[str, str]:
        """Return ``(spoken_language, listening_language)`` for ``user_id``."""
        if user_id == self.caller_id:
            return self.caller_spoken_language, self.caller_listening_language
        return self.callee_spoken_language, self.callee_listening_language

    def set_languages_for_user(
        self,
        user_id: uuid.UUID,
        spoken_language: str | None = None,
        listening_language: str | None = None,
    ) -> None:
        if user_id == self.caller_id:
            if spoken_language is not None:
                self.caller_spoken_language = spoken_language
            if listening_language is not None:
                self.caller_listening_language = listening_language
        elif user_id == self.callee_id:
            if spoken_language is not None:
                self.callee_spoken_language = spoken_language
            if listening_language is not None:
                self.callee_listening_language = listening_language

    def serialize_translation_state(self) -> dict:
        return {
            "enabled": self.translation_enabled,
            "participants": {
                str(self.caller_id): {
                    "name": self.caller_name,
                    "spoken_language": self.caller_spoken_language,
                    "listening_language": self.caller_listening_language,
                    "tts_available": supports_tts(self.caller_listening_language),
                },
                str(self.callee_id): {
                    "name": self.callee_name,
                    "spoken_language": self.callee_spoken_language,
                    "listening_language": self.callee_listening_language,
                    "tts_available": supports_tts(self.callee_listening_language),
                },
            },
        }


class ConnectionManager:
    """Maps authenticated user UUIDs to their active signaling WebSocket."""

    def __init__(self) -> None:
        self._connections: dict[uuid.UUID, WebSocket] = {}

    async def connect(self, user_id: uuid.UUID, ws: WebSocket) -> None:
        """Register a user's socket, cleanly closing any previous duplicate."""
        previous = self._connections.get(user_id)
        if previous is not None and previous is not ws:
            try:
                await previous.close(code=1000, reason="Replaced by new session")
            except Exception:
                pass
        self._connections[user_id] = ws

    def disconnect(self, user_id: uuid.UUID, ws: WebSocket) -> bool:
        """Remove the socket if it is still the active one for ``user_id``.

        Returns ``True`` if the user is now offline.
        """
        current = self._connections.get(user_id)
        if current is ws:
            del self._connections[user_id]
            return True
        return False

    def is_online(self, user_id: uuid.UUID) -> bool:
        return user_id in self._connections

    def online_user_ids(self) -> list[str]:
        return [str(uid) for uid in self._connections.keys()]

    async def send_json(self, user_id: uuid.UUID, payload: dict) -> bool:
        """Send a JSON event to ``user_id``. Returns ``False`` if unavailable."""
        ws = self._connections.get(user_id)
        if ws is None:
            return False
        try:
            await ws.send_json(payload)
            return True
        except Exception:
            return False

    async def broadcast_presence(
        self,
        user_id: uuid.UUID,
        is_online: bool,
    ) -> None:
        """Notify all other connected users when a user's presence changes."""
        payload = {
            "type": "presence.update",
            "user_id": str(user_id),
            "is_online": is_online,
        }
        stale_ids = list(self._connections.keys())
        for uid in stale_ids:
            if uid != user_id:
                await self.send_json(uid, payload)


class ActiveCallManager:
    """Tracks ringing and active one-to-one calls in memory."""

    def __init__(self) -> None:
        self._calls: dict[uuid.UUID, ActiveCall] = {}
        self._user_to_call: dict[uuid.UUID, uuid.UUID] = {}

    def get_call(self, call_id: uuid.UUID) -> ActiveCall | None:
        return self._calls.get(call_id)

    def get_user_call(self, user_id: uuid.UUID) -> ActiveCall | None:
        call_id = self._user_to_call.get(user_id)
        if call_id is None:
            return None
        return self._calls.get(call_id)

    def is_busy(self, user_id: uuid.UUID) -> bool:
        return user_id in self._user_to_call

    def create_call(
        self,
        caller_id: uuid.UUID,
        caller_name: str,
        callee_id: uuid.UUID,
        callee_name: str,
        *,
        caller_preferred_language: str = "en-IN",
        callee_preferred_language: str = "en-IN",
        translation_enabled: bool = False,
    ) -> ActiveCall:
        call = ActiveCall(
            call_id=uuid.uuid4(),
            caller_id=caller_id,
            caller_name=caller_name,
            callee_id=callee_id,
            callee_name=callee_name,
            caller_spoken_language=caller_preferred_language,
            caller_listening_language=caller_preferred_language,
            callee_spoken_language=callee_preferred_language,
            callee_listening_language=callee_preferred_language,
            translation_enabled=translation_enabled,
        )
        self._calls[call.call_id] = call
        self._user_to_call[caller_id] = call.call_id
        self._user_to_call[callee_id] = call.call_id
        return call

    def mark_active(self, call_id: uuid.UUID) -> ActiveCall | None:
        call = self._calls.get(call_id)
        if call is None:
            return None
        call.status = "active"
        if call.timeout_task is not None:
            call.timeout_task.cancel()
            call.timeout_task = None
        return call

    def remove_call(self, call_id: uuid.UUID) -> ActiveCall | None:
        call = self._calls.pop(call_id, None)
        if call is None:
            return None
        if call.timeout_task is not None:
            call.timeout_task.cancel()
            call.timeout_task = None
        if self._user_to_call.get(call.caller_id) == call_id:
            del self._user_to_call[call.caller_id]
        if self._user_to_call.get(call.callee_id) == call_id:
            del self._user_to_call[call.callee_id]
        return call


connection_manager = ConnectionManager()
call_manager = ActiveCallManager()
