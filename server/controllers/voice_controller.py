
"""Orchestrates one live voice-translation utterance."""

import asyncio
from typing import Any

from fastapi import WebSocket, WebSocketDisconnect

from services.sarvam_stt import (
    connect_stt,
    receive_transcript_events,
    send_audio_chunk,
    send_speech_end,
    send_speech_start,
)
from services.sarvam_translate import translate_text
from services.sarvam_tts import text_to_speech


def extract_transcript(event: dict[str, Any]) -> str | None:
    """Extract transcript text from a Sarvam transcription event."""
    data = event.get("data")

    if isinstance(data, dict):
        transcript = data.get("transcript") or data.get("text")
        if isinstance(transcript, str):
            return transcript

    transcript = event.get("transcript") or event.get("text")
    return transcript if isinstance(transcript, str) else None


async def process_utterance(
    websocket: WebSocket,
    source_language_code: str,
    target_language_code: str,
    send_lock: asyncio.Lock,
) -> None:
    """Receive PCM from the client, transcribe, translate, and synthesize."""

    final_transcript: str | None = None
    receiver_error: Exception | None = None

    async def send_event(event: dict[str, Any]) -> None:
        async with send_lock:
            await websocket.send_json(event)

    async with connect_stt(language_code=source_language_code) as stt_ws:
        await send_speech_start(stt_ws)

        async def receive_stt_events() -> None:
            nonlocal final_transcript, receiver_error

            try:
                async for event in receive_transcript_events(stt_ws):
                    event_type = event.get("event")

                    if event_type == "transcript.partial":
                        partial = extract_transcript(event)
                        if partial:
                            await send_event({
                                "type": "transcript.partial",
                                "text": partial,
                            })

                    elif event_type == "transcript.final":
                        final_transcript = extract_transcript(event)
                        if final_transcript:
                            await send_event({
                                "type": "transcript.final",
                                "text": final_transcript,
                            })
                        break

            except Exception as exc:
                receiver_error = exc

        receiver_task = asyncio.create_task(receive_stt_events())

        try:
            # Receive binary PCM chunks until the client ends this utterance.
            while True:
                message = await websocket.receive()

                if message["type"] == "websocket.disconnect":
                    raise WebSocketDisconnect()

                pcm_chunk = message.get("bytes")

                if pcm_chunk is not None:
                    await send_audio_chunk(stt_ws, pcm_chunk)
                    continue

                text_message = message.get("text")

                if text_message:
                    import json

                    try:
                        control = json.loads(text_message)
                    except json.JSONDecodeError:
                        await send_event({
                            "type": "error",
                            "message": "Invalid JSON control message.",
                        })
                        continue

                    if control.get("type") == "utterance_end":
                        break

                    if control.get("type") == "cancel":
                        receiver_task.cancel()
                        return

            await send_speech_end(stt_ws)

            # Wait for the final transcription.
            await receiver_task

            if receiver_error:
                raise receiver_error

            if not final_transcript:
                raise RuntimeError(
                    "Sarvam STT did not return a final transcript."
                )

        except BaseException:
            if not receiver_task.done():
                receiver_task.cancel()
            await asyncio.gather(receiver_task, return_exceptions=True)
            raise

    # Translation
    translated_text = await translate_text(
        text=final_transcript,
        source_language_code=source_language_code,
        target_language_code=target_language_code,
    )

    await send_event({
        "type": "translation.final",
        "source_text": final_transcript,
        "translated_text": translated_text,
        "source_language_code": source_language_code,
        "target_language_code": target_language_code,
    })

    # Text-to-speech
    audio_bytes = await text_to_speech(
        text=translated_text,
        target_language_code=target_language_code,
    )

    # Send audio metadata, followed by the binary audio payload.
    await send_event({
        "type": "audio.start",
        "codec": "mp3",
        "sample_rate": 22050,
        "size_bytes": len(audio_bytes),
    })

    await websocket.send_bytes(audio_bytes)

    await send_event({
        "type": "audio.end",
    })
