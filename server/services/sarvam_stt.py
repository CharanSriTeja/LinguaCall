"""Sarvam Saaras Realtime Speech-to-Text (WebSocket) service."""

import asyncio
import json
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Any
from urllib.parse import urlencode

from websockets.asyncio.client import ClientConnection, connect
from websockets.exceptions import ConnectionClosed

from services import get_sarvam_api_key

SARVAM_STT_WS_URL = "wss://api.sarvam.ai/speech-to-text-realtime/ws"

DEFAULT_STT_MODEL = "saaras:v4"
DEFAULT_STREAM_TYPE = "balanced"
DEFAULT_STT_MODE = "transcribe"
DEFAULT_ENDPOINTING = "manual"
DEFAULT_ENCODING = "linear16"
DEFAULT_SAMPLE_RATE = 16000
DEFAULT_THRESHOLD = 0.3
DEFAULT_SILENCE_DURATION_MS = 1000
DEFAULT_PREFIX_PADDING_MS = 300
DEFAULT_MIN_SPEECH_DURATION_MS = 250
DEFAULT_RETURN_TIMESTAMPS = False
DEFAULT_STT_TIMEOUT = 30.0


def build_stt_url(
    language_code: str,
    *,
    model: str = DEFAULT_STT_MODEL,
    stream_type: str = DEFAULT_STREAM_TYPE,
    mode: str = DEFAULT_STT_MODE,
    endpointing: str = DEFAULT_ENDPOINTING,
    encoding: str = DEFAULT_ENCODING,
    sample_rate: int = DEFAULT_SAMPLE_RATE,
    threshold: float = DEFAULT_THRESHOLD,
    silence_duration_ms: int = DEFAULT_SILENCE_DURATION_MS,
    prefix_padding_ms: int = DEFAULT_PREFIX_PADDING_MS,
    min_speech_duration_ms: int = DEFAULT_MIN_SPEECH_DURATION_MS,
    return_timestamps: bool = DEFAULT_RETURN_TIMESTAMPS,
) -> str:
    """Build the Sarvam Realtime STT WebSocket URL with query parameters."""
    params: dict[str, str | int | float | bool] = {
        "language_code": language_code,
        "model": model,
        "stream_type": stream_type,
        "mode": mode,
        "endpointing": endpointing,
        "encoding": encoding,
        "sample_rate": sample_rate,
        "threshold": threshold,
        "silence_duration_ms": silence_duration_ms,
        "prefix_padding_ms": prefix_padding_ms,
        "min_speech_duration_ms": min_speech_duration_ms,
        "return_timestamps": return_timestamps,
    }
    return f"{SARVAM_STT_WS_URL}?{urlencode(params)}"


@asynccontextmanager
async def connect_stt(
    language_code: str,
    *,
    model: str = DEFAULT_STT_MODEL,
    stream_type: str = DEFAULT_STREAM_TYPE,
    mode: str = DEFAULT_STT_MODE,
    endpointing: str = DEFAULT_ENDPOINTING,
    encoding: str = DEFAULT_ENCODING,
    sample_rate: int = DEFAULT_SAMPLE_RATE,
    threshold: float = DEFAULT_THRESHOLD,
    silence_duration_ms: int = DEFAULT_SILENCE_DURATION_MS,
    prefix_padding_ms: int = DEFAULT_PREFIX_PADDING_MS,
    min_speech_duration_ms: int = DEFAULT_MIN_SPEECH_DURATION_MS,
    return_timestamps: bool = DEFAULT_RETURN_TIMESTAMPS,
) -> AsyncIterator[ClientConnection]:
    """Open an authenticated WebSocket connection to Sarvam Saaras STT."""
    api_key = get_sarvam_api_key()
    url = build_stt_url(
        language_code=language_code,
        model=model,
        stream_type=stream_type,
        mode=mode,
        endpointing=endpointing,
        encoding=encoding,
        sample_rate=sample_rate,
        threshold=threshold,
        silence_duration_ms=silence_duration_ms,
        prefix_padding_ms=prefix_padding_ms,
        min_speech_duration_ms=min_speech_duration_ms,
        return_timestamps=return_timestamps,
    )
    async with connect(
        url,
        additional_headers={"Api-Subscription-Key": api_key},
    ) as ws:
        yield ws


async def send_speech_start(ws: ClientConnection) -> None:
    """Signal the start of an utterance when using manual endpointing."""
    await ws.send(json.dumps({"event": "speech_start"}))


async def send_audio_chunk(ws: ClientConnection, pcm_chunk: bytes) -> None:
    """Send a raw binary PCM audio chunk (no WAV header) to Sarvam STT.

    Args:
        ws: Active Sarvam STT WebSocket connection.
        pcm_chunk: Raw PCM audio bytes matching the configured encoding and sample rate.
    """
    if not isinstance(pcm_chunk, (bytes, bytearray)):
        raise TypeError("pcm_chunk must be bytes or bytearray.")
    if not pcm_chunk:
        return
    await ws.send(bytes(pcm_chunk))


async def send_speech_end(ws: ClientConnection) -> None:
    """Signal the end of an utterance so Sarvam emits the final transcript."""
    await ws.send(json.dumps({"event": "speech_end"}))


async def receive_transcript_events(
    ws: ClientConnection,
    timeout_seconds: float = DEFAULT_STT_TIMEOUT,
) -> AsyncIterator[dict[str, Any]]:
    """Yield transcription events from an active Sarvam STT connection.

    Yields parsed event dictionaries including ``session.begin``,
    ``transcript.partial``, ``transcript.final``, and ``session.end``.

    Raises:
        RuntimeError: On invalid JSON, Sarvam ``error`` events, or unexpected
            connection closure.
        TimeoutError: If ``timeout_seconds`` elapses before the stream completes.
    """
    try:
        async with asyncio.timeout(timeout_seconds):
            async for raw in ws:
                try:
                    msg = json.loads(raw)
                except json.JSONDecodeError as exc:
                    raise RuntimeError(
                        f"Invalid JSON received from Sarvam STT: {raw!r}"
                    ) from exc

                if not isinstance(msg, dict):
                    raise RuntimeError(
                        f"Unexpected payload type from Sarvam STT: {msg!r}"
                    )

                event = msg.get("event")
                if event == "error":
                    raise RuntimeError(f"Sarvam STT error: {msg}")

                yield msg

                if event == "session.end":
                    break
    except ConnectionClosed as exc:
        raise RuntimeError(
            f"Sarvam STT WebSocket closed (code={exc.code}, reason={exc.reason!r})."
        ) from exc
    except TimeoutError as exc:
        raise TimeoutError(
            f"Sarvam STT timed out after {timeout_seconds} seconds."
        ) from exc
