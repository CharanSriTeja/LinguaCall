
"""WebSocket routes for live voice translation."""

import asyncio
import json

from fastapi import APIRouter, WebSocket, WebSocketDisconnect

from controllers.voice_controller import process_utterance

router = APIRouter()


@router.websocket("/ws/voice/translate")
async def voice_translation(websocket: WebSocket):
    await websocket.accept()

    send_lock = asyncio.Lock()

    try:
        # First message must contain language configuration.
        initial_message = await websocket.receive_text()
        config = json.loads(initial_message)

        if config.get("type") != "start":
            await websocket.send_json({
                "type": "error",
                "message": "First message must be a start event.",
            })
            await websocket.close(code=1008)
            return

        source_language_code = config.get("source_language_code")
        target_language_code = config.get("target_language_code")

        if not source_language_code or not target_language_code:
            await websocket.send_json({
                "type": "error",
                "message": "Source and target language codes are required.",
            })
            await websocket.close(code=1008)
            return

        await websocket.send_json({
            "type": "session.ready",
            "source_language_code": source_language_code,
            "target_language_code": target_language_code,
        })

        # Handle multiple utterances in the same client connection.
        while True:
            message = await websocket.receive()

            if message["type"] == "websocket.disconnect":
                break

            text_message = message.get("text")

            if not text_message:
                await websocket.send_json({
                    "type": "error",
                    "message": "Expected an utterance_start event.",
                })
                continue

            try:
                control = json.loads(text_message)
            except json.JSONDecodeError:
                await websocket.send_json({
                    "type": "error",
                    "message": "Invalid JSON control message.",
                })
                continue

            if control.get("type") == "session.end":
                break

            if control.get("type") != "utterance_start":
                await websocket.send_json({
                    "type": "error",
                    "message": "Expected utterance_start.",
                })
                continue

            try:
                await process_utterance(
                    websocket=websocket,
                    source_language_code=source_language_code,
                    target_language_code=target_language_code,
                    send_lock=send_lock,
                )

                await websocket.send_json({
                    "type": "utterance.complete",
                })

            except WebSocketDisconnect:
                raise

            except Exception as exc:
                await websocket.send_json({
                    "type": "error",
                    "message": str(exc),
                })

    except WebSocketDisconnect:
        print("Voice client disconnected.")

    except Exception as exc:
        print(f"Voice WebSocket error: {exc}")

        try:
            await websocket.send_json({
                "type": "error",
                "message": "Voice translation session failed.",
            })
        except Exception:
            pass

    finally:
        try:
            await websocket.close()
        except Exception:
            pass
