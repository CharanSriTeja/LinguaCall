"""Controllers for user search, ICE server config, and authenticated WebRTC signaling."""

import asyncio
import os
import uuid

from fastapi import WebSocket, WebSocketDisconnect
from pydantic import ValidationError
from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from core.security import COOKIE_NAME, decode_access_token
from database import AsyncSessionLocal
from models.user import User
from schemas.call_schema import (
    CallActionMessage,
    CallInviteMessage,
    CallTranslationConfigureMessage,
    IceServerConfig,
    IceServersResponse,
    UserSearchItem,
    WebRTCIceMessage,
    WebRTCSdpMessage,
)
from services.auth_service import get_user_by_id
from services.call_manager import (
    CALL_RING_TIMEOUT_SECONDS,
    call_manager,
    connection_manager,
)
from services.call_translation import translation_registry


def get_ice_servers() -> IceServersResponse:
    """Return STUN defaults plus optional TURN servers configured in .env."""
    stun_urls = [
        u.strip()
        for u in os.getenv(
            "STUN_URLS",
            "stun:stun.l.google.com:19302,stun:stun1.l.google.com:19302",
        ).split(",")
        if u.strip()
    ]
    servers: list[IceServerConfig] = [IceServerConfig(urls=stun_urls)]

    turn_urls = [
        u.strip()
        for u in os.getenv("TURN_URLS", "").split(",")
        if u.strip()
    ]
    turn_username = os.getenv("TURN_USERNAME", "").strip() or None
    turn_credential = os.getenv("TURN_CREDENTIAL", "").strip() or None

    if turn_urls and turn_username and turn_credential:
        servers.append(
            IceServerConfig(
                urls=turn_urls,
                username=turn_username,
                credential=turn_credential,
            )
        )

    return IceServersResponse(ice_servers=servers)


async def search_users(
    query: str,
    current_user_id: uuid.UUID,
    db: AsyncSession,
    limit: int = 20,
) -> list[UserSearchItem]:
    """Search registered users by name or mobile number, excluding caller."""
    cleaned = query.strip()
    stmt = select(User).where(User.id != current_user_id)

    if cleaned:
        pattern = f"%{cleaned}%"
        stmt = stmt.where(
            or_(
                User.name.ilike(pattern),
                User.mobile_number.ilike(pattern),
            )
        )

    stmt = stmt.order_by(User.name.asc()).limit(limit)
    result = await db.execute(stmt)
    rows = result.scalars().all()

    return [
        UserSearchItem(
            id=row.id,
            name=row.name,
            mobile_number=row.mobile_number,
            preferred_language=row.preferred_language,
            is_online=connection_manager.is_online(row.id),
        )
        for row in rows
    ]


async def _authenticate_ws_user(ws: WebSocket) -> User | None:
    print("[WS AUTH] Authentication started")

    token = ws.cookies.get(COOKIE_NAME)

    if not token:
        print("[WS AUTH] FAILED: Cookie not received")
        return None

    print("[WS AUTH] Cookie received")

    try:
        user_id = decode_access_token(token)
        print("[WS AUTH] JWT decoded successfully")
    except ValueError as exc:
        print(f"[WS AUTH] JWT validation failed: {exc}")
        return None

    async with AsyncSessionLocal() as db:
        user = await get_user_by_id(db, user_id)

    if user is None:
        print("[WS AUTH] FAILED: User not found in database")
        return None

    print("[WS AUTH] Authentication successful")
    return user

async def _schedule_call_timeout(call_id: uuid.UUID) -> None:
    """Expire a ringing call if the callee does not answer in time."""
    try:
        await asyncio.sleep(CALL_RING_TIMEOUT_SECONDS)
    except asyncio.CancelledError:
        return

    call = call_manager.get_call(call_id)
    if call is None or call.status != "ringing":
        return

    call_manager.remove_call(call_id)
    await translation_registry.close_session(call_id)
    payload = {"type": "call.timeout", "call_id": str(call_id)}
    await connection_manager.send_json(call.caller_id, payload)
    await connection_manager.send_json(call.callee_id, payload)


async def _handle_invite(user: User, raw: dict) -> None:
    msg = CallInviteMessage.model_validate(raw)

    if msg.callee_id == user.id:
        await connection_manager.send_json(
            user.id,
            {"type": "error", "message": "You cannot call yourself."},
        )
        return

    if call_manager.is_busy(user.id):
        await connection_manager.send_json(
            user.id,
            {"type": "call.busy", "message": "You are already in a call."},
        )
        return

    async with AsyncSessionLocal() as db:
        callee = await get_user_by_id(db, msg.callee_id)

    if callee is None:
        await connection_manager.send_json(
            user.id,
            {"type": "error", "message": "User not found."},
        )
        return

    if not connection_manager.is_online(callee.id):
        await connection_manager.send_json(
            user.id,
            {
                "type": "call.unavailable",
                "callee_id": str(callee.id),
                "callee_name": callee.name,
                "message": f"{callee.name} is currently offline.",
            },
        )
        return

    if call_manager.is_busy(callee.id):
        await connection_manager.send_json(
            user.id,
            {
                "type": "call.busy",
                "callee_id": str(callee.id),
                "callee_name": callee.name,
                "message": f"{callee.name} is on another call.",
            },
        )
        return

    call = call_manager.create_call(
        caller_id=user.id,
        caller_name=user.name,
        callee_id=callee.id,
        callee_name=callee.name,
        caller_preferred_language=user.preferred_language,
        callee_preferred_language=callee.preferred_language,
        translation_enabled=msg.translation_enabled,
    )
    call.timeout_task = asyncio.create_task(_schedule_call_timeout(call.call_id))

    translation_state = call.serialize_translation_state()

    await connection_manager.send_json(
        user.id,
        {
            "type": "call.outgoing",
            "call_id": str(call.call_id),
            "callee_id": str(callee.id),
            "callee_name": callee.name,
            "translation": translation_state,
        },
    )
    delivered = await connection_manager.send_json(
        callee.id,
        {
            "type": "call.incoming",
            "call_id": str(call.call_id),
            "caller_id": str(user.id),
            "caller_name": user.name,
            "translation": translation_state,
        },
    )
    if not delivered:
        call_manager.remove_call(call.call_id)
        await connection_manager.send_json(
            user.id,
            {
                "type": "call.unavailable",
                "callee_id": str(callee.id),
                "callee_name": callee.name,
                "message": f"{callee.name} went offline.",
            },
        )


async def _handle_call_action(user: User, raw: dict) -> None:
    msg = CallActionMessage.model_validate(raw)
    call = call_manager.get_call(msg.call_id)

    if call is None:
        await connection_manager.send_json(
            user.id,
            {"type": "error", "message": "Call no longer exists."},
        )
        return

    other_id = call.other_participant(user.id)
    if other_id is None:
        await connection_manager.send_json(
            user.id,
            {"type": "error", "message": "Unauthorized call action."},
        )
        return

    if msg.type == "call.accept":
        if user.id != call.callee_id or call.status != "ringing":
            await connection_manager.send_json(
                user.id,
                {"type": "error", "message": "Cannot accept this call."},
            )
            return
        call_manager.mark_active(call.call_id)
        translation_state = call.serialize_translation_state()
        await connection_manager.send_json(
            call.caller_id,
            {
                "type": "call.accepted",
                "call_id": str(call.call_id),
                "translation": translation_state,
            },
        )
        await connection_manager.send_json(
            call.callee_id,
            {
                "type": "call.accepted",
                "call_id": str(call.call_id),
                "translation": translation_state,
            },
        )
        return

    if msg.type == "call.reject":
        if user.id != call.callee_id or call.status != "ringing":
            await connection_manager.send_json(
                user.id,
                {"type": "error", "message": "Cannot reject this call."},
            )
            return
        call_manager.remove_call(call.call_id)
        await translation_registry.close_session(call.call_id)
        await connection_manager.send_json(
            call.caller_id,
            {"type": "call.rejected", "call_id": str(call.call_id)},
        )
        return

    if msg.type == "call.cancel":
        if user.id != call.caller_id or call.status != "ringing":
            await connection_manager.send_json(
                user.id,
                {"type": "error", "message": "Cannot cancel this call."},
            )
            return
        call_manager.remove_call(call.call_id)
        await translation_registry.close_session(call.call_id)
        await connection_manager.send_json(
            call.callee_id,
            {"type": "call.cancelled", "call_id": str(call.call_id)},
        )
        return

    if msg.type == "call.end":
        call_manager.remove_call(call.call_id)
        await translation_registry.close_session(call.call_id)
        await connection_manager.send_json(
            other_id,
            {"type": "call.ended", "call_id": str(call.call_id)},
        )
        await connection_manager.send_json(
            user.id,
            {"type": "call.ended", "call_id": str(call.call_id)},
        )


async def _handle_translation_configure(user: User, raw: dict) -> None:
    msg = CallTranslationConfigureMessage.model_validate(raw)
    call = call_manager.get_call(msg.call_id)
    if call is None:
        await connection_manager.send_json(
            user.id,
            {"type": "error", "message": "Call no longer exists."},
        )
        return

    if call.other_participant(user.id) is None:
        await connection_manager.send_json(
            user.id,
            {"type": "error", "message": "Unauthorized translation update."},
        )
        return

    previous_enabled = call.translation_enabled
    previous_spoken, previous_listening = call.get_languages_for_user(user.id)

    if msg.enabled is not None:
        call.translation_enabled = msg.enabled
    call.set_languages_for_user(
        user.id,
        spoken_language=msg.spoken_language,
        listening_language=msg.listening_language,
    )

    new_spoken, _ = call.get_languages_for_user(user.id)
    session = translation_registry.get(call.call_id)
    if session is not None:
        if not call.translation_enabled:
            await session.stop_pipeline_for(call.caller_id)
            await session.stop_pipeline_for(call.callee_id)
        elif not previous_enabled:
            await session.restart_pipeline_for(call.caller_id)
            await session.restart_pipeline_for(call.callee_id)
        elif new_spoken != previous_spoken:
            await session.restart_pipeline_for(user.id)
        elif (
            msg.listening_language is not None
            and msg.listening_language != previous_listening
        ):
            # Target language changed; no STT restart needed, next segment picks it up.
            pass

    state_payload = {
        "type": "call.translation.state",
        "call_id": str(call.call_id),
        "translation": call.serialize_translation_state(),
    }
    await connection_manager.send_json(call.caller_id, state_payload)
    await connection_manager.send_json(call.callee_id, state_payload)


async def _handle_webrtc_signal(user: User, raw: dict) -> None:
    msg_type = raw.get("type")
    if msg_type in ("webrtc.offer", "webrtc.answer"):
        msg = WebRTCSdpMessage.model_validate(raw)
    else:
        msg = WebRTCIceMessage.model_validate(raw)

    call = call_manager.get_call(msg.call_id)
    if call is None or call.status != "active":
        await connection_manager.send_json(
            user.id,
            {"type": "error", "message": "No active call for signaling."},
        )
        return

    other_id = call.other_participant(user.id)
    if other_id is None:
        await connection_manager.send_json(
            user.id,
            {"type": "error", "message": "Unauthorized signaling attempt."},
        )
        return

    await connection_manager.send_json(
        other_id,
        {
            "type": msg.type,
            "call_id": str(call.call_id),
            "from_user_id": str(user.id),
            "data": msg.data,
        },
    )


async def handle_call_websocket(ws: WebSocket) -> None:
    """Lifecycle handler for the authenticated ``/ws/calls`` signaling socket."""
    user = await _authenticate_ws_user(ws)
    if user is None:
        await ws.close(code=1008, reason="Authentication required")
        return

    await ws.accept()
    await connection_manager.connect(user.id, ws)

    await connection_manager.send_json(
        user.id,
        {
            "type": "presence.snapshot",
            "online_user_ids": connection_manager.online_user_ids(),
        },
    )
    await connection_manager.broadcast_presence(user.id, is_online=True)

    try:
        while True:
            raw = await ws.receive_json()
            if not isinstance(raw, dict):
                await connection_manager.send_json(
                    user.id,
                    {"type": "error", "message": "Invalid signaling message."},
                )
                continue

            msg_type = raw.get("type")
            try:
                if msg_type == "call.invite":
                    await _handle_invite(user, raw)
                elif msg_type in (
                    "call.accept",
                    "call.reject",
                    "call.cancel",
                    "call.end",
                ):
                    await _handle_call_action(user, raw)
                elif msg_type == "call.translation.configure":
                    await _handle_translation_configure(user, raw)
                elif msg_type in ("webrtc.offer", "webrtc.answer", "webrtc.ice"):
                    await _handle_webrtc_signal(user, raw)
                else:
                    await connection_manager.send_json(
                        user.id,
                        {"type": "error", "message": "Unknown message type."},
                    )
            except ValidationError:
                await connection_manager.send_json(
                    user.id,
                    {"type": "error", "message": "Malformed signaling payload."},
                )
    except WebSocketDisconnect:
        pass
    finally:
        went_offline = connection_manager.disconnect(user.id, ws)
        if went_offline:
            active_call = call_manager.get_user_call(user.id)
            if active_call is not None:
                other_id = active_call.other_participant(user.id)
                call_manager.remove_call(active_call.call_id)
                await translation_registry.close_session(active_call.call_id)
                if other_id is not None:
                    await connection_manager.send_json(
                        other_id,
                        {
                            "type": "call.ended",
                            "call_id": str(active_call.call_id),
                            "reason": "disconnected",
                        },
                    )
            await connection_manager.broadcast_presence(user.id, is_online=False)


async def handle_call_media_websocket(ws: WebSocket, call_id_raw: str) -> None:
    """Authenticated media WebSocket for live two-way call translation.

    Strictly verifies:
    1. Valid HttpOnly ``access_token`` cookie (derives ``user.id`` from token).
    2. Valid ``call_id`` UUID referring to an active call.
    3. Authenticated user is either ``caller_id`` or ``callee_id`` of that call.
    """
    user = await _authenticate_ws_user(ws)
    if user is None:
        await ws.close(code=1008, reason="Authentication required")
        return

    try:
        call_id = uuid.UUID(call_id_raw)
    except ValueError:
        await ws.close(code=1008, reason="Invalid call ID")
        return

    call = call_manager.get_call(call_id)
    if call is None or call.status != "active":
        await ws.close(code=1008, reason="Call is not active")
        return

    if call.other_participant(user.id) is None:
        await ws.close(code=1008, reason="Not a participant in this call")
        return

    await ws.accept()
    session = translation_registry.get_or_create(call)
    await session.attach_socket(user.id, ws)

    try:
        while True:
            message = await ws.receive()
            if message["type"] == "websocket.disconnect":
                break
            pcm_chunk = message.get("bytes")
            if pcm_chunk is not None:
                session.push_audio(user.id, pcm_chunk)
    except WebSocketDisconnect:
        pass
    finally:
        await session.detach_socket(user.id, ws)
