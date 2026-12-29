"""WebSocket signaling and ICE configuration routes for voice calling."""

from fastapi import APIRouter, Depends, WebSocket, WebSocketDisconnect

from controllers.auth_controller import get_current_user
from controllers.call_controller import (
    get_ice_servers,
    handle_call_media_websocket,
    handle_call_websocket,
)
from models.user import User
from schemas.call_schema import IceServersResponse

router = APIRouter()
users: dict[str, WebSocket] = {}


@router.get("/api/calls/ice-servers", response_model=IceServersResponse)
async def ice_servers(
    _current_user: User = Depends(get_current_user),
) -> IceServersResponse:
    return get_ice_servers()


@router.websocket("/ws/calls")
async def authenticated_call_socket(ws: WebSocket) -> None:
    await handle_call_websocket(ws)


@router.websocket("/ws/calls/{call_id}/media")
async def call_media_socket(ws: WebSocket, call_id: str) -> None:
    await handle_call_media_websocket(ws, call_id)


# Legacy prototype endpoint kept so /call-test continues working unchanged.
@router.websocket("/ws/call/{user_id}")
async def call_socket(ws: WebSocket, user_id: str):
    await ws.accept()
    if user_id in users:
        await ws.close(code=1008)
        return

    users[user_id] = ws
    try:
        while True:
            msg = await ws.receive_json()
            target = users.get(msg.get("to", ""))
            if target is None:
                await ws.send_json({"type": "unavailable"})
                continue

            # The server supplies the sender's ID.
            await target.send_json({
                "type": msg["type"],
                "from": user_id,
                "data": msg.get("data"),
            })
    except WebSocketDisconnect:
        pass
    finally:
        users.pop(user_id, None)
