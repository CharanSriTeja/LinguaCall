"""Sarvam Bulbul Text-to-Speech (WebSocket) service.

Supports both:
- ``text_to_speech(...)`` for simple single-utterance synthesis returning ``bytes``.
- ``PersistentTTSClient`` for low-latency live call streaming that keeps one
  WebSocket connection open and yields MP3 chunks as soon as they arrive.
"""

import asyncio
import base64
import binascii
from collections.abc import AsyncIterator
import json
from urllib.parse import urlencode

from websockets.asyncio.client import ClientConnection, connect
from websockets.exceptions import ConnectionClosed

from services import get_sarvam_api_key

SARVAM_TTS_WS_URL = "wss://api.sarvam.ai/text-to-speech/ws"

DEFAULT_TTS_MODEL = "bulbul:v4-flash"
DEFAULT_TTS_SPEAKER = "simran_en_customer"
DEFAULT_PACE = 1.0
DEFAULT_PITCH = 0.0
DEFAULT_LOUDNESS = 1.0
DEFAULT_TEMPERATURE = 0.6
DEFAULT_SPEECH_SAMPLE_RATE = 22050
DEFAULT_OUTPUT_AUDIO_CODEC = "mp3"
DEFAULT_OUTPUT_AUDIO_BITRATE = "128k"
DEFAULT_ENABLE_PREPROCESSING = False
# Sarvam documents min_buffer_size range 30..200 characters (default 50).
# Lower value minimizes time-to-first-audio for short live call utterances.
DEFAULT_MIN_BUFFER_SIZE = 30
DEFAULT_MAX_CHUNK_LENGTH = 150
DEFAULT_TTS_TIMEOUT = 30.0


def build_tts_url(model: str = DEFAULT_TTS_MODEL) -> str:
    """Build the Sarvam Bulbul TTS WebSocket URL with query parameters."""
    params = {
        "model": model,
        "send_completion_event": "true",
    }
    return f"{SARVAM_TTS_WS_URL}?{urlencode(params)}"


def _build_tts_config(
    target_language_code: str,
    speaker: str,
    *,
    pace: float,
    pitch: float,
    loudness: float,
    temperature: float,
    speech_sample_rate: int,
    output_audio_codec: str,
    output_audio_bitrate: str,
    enable_preprocessing: bool,
    min_buffer_size: int,
    max_chunk_length: int,
) -> dict[str, object]:
    clamped_min_buffer = max(30, min(200, min_buffer_size))
    return {
        "language_code": target_language_code,
        "speaker": speaker,
        "pace": pace,
        "pitch": pitch,
        "loudness": loudness,
        "temperature": temperature,
        "speech_sample_rate": speech_sample_rate,
        "output_audio_codec": output_audio_codec,
        "output_audio_bitrate": output_audio_bitrate,
        "enable_preprocessing": enable_preprocessing,
        "min_buffer_size": clamped_min_buffer,
        "max_chunk_length": max_chunk_length,
    }


def _decode_tts_message(raw: str | bytes) -> tuple[str | None, bytes | None, bool]:
    """Parse one Sarvam TTS JSON frame.

    Returns ``(error_message, audio_chunk, is_final)``.
    """
    try:
        msg = json.loads(raw)
    except json.JSONDecodeError as exc:
        raise RuntimeError(f"Invalid JSON received from Sarvam TTS: {raw!r}") from exc

    if not isinstance(msg, dict):
        raise RuntimeError(f"Unexpected payload type from Sarvam TTS: {msg!r}")

    msg_type = msg.get("type")
    data = msg.get("data")

    if msg_type == "audio":
        encoded_audio = data.get("audio") if isinstance(data, dict) else None
        if not isinstance(encoded_audio, str):
            raise RuntimeError(
                f"Sarvam TTS audio event missing base64 data: {msg!r}"
            )
        try:
            return None, base64.b64decode(encoded_audio), False
        except (binascii.Error, ValueError) as exc:
            raise RuntimeError(
                "Sarvam TTS returned invalid base64 audio data."
            ) from exc

    if msg_type == "event":
        if isinstance(data, dict) and data.get("event_type") == "final":
            return None, None, True
        return None, None, False

    if msg_type == "error":
        return f"Sarvam TTS error: {data}", None, False

    return None, None, False


class PersistentTTSClient:
    """Reusable WebSocket client for low-latency streaming Bulbul v4 Flash TTS.

    Keeps a single WebSocket connection alive across multiple utterances for one
    call direction so subsequent sentences avoid TLS/WebSocket handshake delay.
    Automatically reconnects once if the server closes an idle connection.
    """

    def __init__(
        self,
        *,
        model: str = DEFAULT_TTS_MODEL,
        speaker: str = DEFAULT_TTS_SPEAKER,
        pace: float = DEFAULT_PACE,
        pitch: float = DEFAULT_PITCH,
        loudness: float = DEFAULT_LOUDNESS,
        temperature: float = DEFAULT_TEMPERATURE,
        speech_sample_rate: int = DEFAULT_SPEECH_SAMPLE_RATE,
        output_audio_codec: str = DEFAULT_OUTPUT_AUDIO_CODEC,
        output_audio_bitrate: str = DEFAULT_OUTPUT_AUDIO_BITRATE,
        enable_preprocessing: bool = DEFAULT_ENABLE_PREPROCESSING,
        min_buffer_size: int = DEFAULT_MIN_BUFFER_SIZE,
        max_chunk_length: int = DEFAULT_MAX_CHUNK_LENGTH,
        timeout_seconds: float = DEFAULT_TTS_TIMEOUT,
    ) -> None:
        self.model = model
        self.speaker = speaker
        self.pace = pace
        self.pitch = pitch
        self.loudness = loudness
        self.temperature = temperature
        self.speech_sample_rate = speech_sample_rate
        self.output_audio_codec = output_audio_codec
        self.output_audio_bitrate = output_audio_bitrate
        self.enable_preprocessing = enable_preprocessing
        self.min_buffer_size = min_buffer_size
        self.max_chunk_length = max_chunk_length
        self.timeout_seconds = timeout_seconds

        self._ws: ClientConnection | None = None
        self._active_config_key: tuple[str, str] | None = None
        self.last_reused_connection = False

    async def _ensure_connected(
        self,
        target_language_code: str,
        speaker: str,
    ) -> ClientConnection:
        config_key = (target_language_code, speaker)

        if self._ws is not None:
            self.last_reused_connection = True
            if self._active_config_key != config_key:
                config = _build_tts_config(
                    target_language_code,
                    speaker,
                    pace=self.pace,
                    pitch=self.pitch,
                    loudness=self.loudness,
                    temperature=self.temperature,
                    speech_sample_rate=self.speech_sample_rate,
                    output_audio_codec=self.output_audio_codec,
                    output_audio_bitrate=self.output_audio_bitrate,
                    enable_preprocessing=self.enable_preprocessing,
                    min_buffer_size=self.min_buffer_size,
                    max_chunk_length=self.max_chunk_length,
                )
                await self._ws.send(json.dumps({"type": "config", "data": config}))
                self._active_config_key = config_key
            return self._ws

        self.last_reused_connection = False
        api_key = get_sarvam_api_key()
        url = build_tts_url(model=self.model)
        ws = await connect(
            url,
            additional_headers={"Api-Subscription-Key": api_key},
        )
        config = _build_tts_config(
            target_language_code,
            speaker,
            pace=self.pace,
            pitch=self.pitch,
            loudness=self.loudness,
            temperature=self.temperature,
            speech_sample_rate=self.speech_sample_rate,
            output_audio_codec=self.output_audio_codec,
            output_audio_bitrate=self.output_audio_bitrate,
            enable_preprocessing=self.enable_preprocessing,
            min_buffer_size=self.min_buffer_size,
            max_chunk_length=self.max_chunk_length,
        )
        await ws.send(json.dumps({"type": "config", "data": config}))
        self._ws = ws
        self._active_config_key = config_key
        return ws

    async def stream_synthesize(
        self,
        text: str,
        target_language_code: str,
        speaker: str | None = None,
    ) -> AsyncIterator[bytes]:
        """Yield raw MP3 chunks as soon as Sarvam Bulbul emits them."""
        if not text or not text.strip():
            raise ValueError("Input text for TTS must not be empty.")

        chosen_speaker = speaker or self.speaker

        for attempt in range(2):
            emitted_any = False
            try:
                ws = await self._ensure_connected(
                    target_language_code, chosen_speaker
                )
                await ws.send(json.dumps({"type": "text", "data": {"text": text}}))
                await ws.send(json.dumps({"type": "flush"}))

                async with asyncio.timeout(self.timeout_seconds):
                    async for raw in ws:
                        error_msg, chunk, is_final = _decode_tts_message(raw)
                        if error_msg is not None:
                            raise RuntimeError(error_msg)
                        if chunk is not None:
                            emitted_any = True
                            yield chunk
                        if is_final:
                            break
                if not emitted_any:
                    raise RuntimeError(
                        "Sarvam TTS completed without returning any audio data."
                    )
                return
            except ConnectionClosed as exc:
                await self.close()
                # Retry once on a dropped idle persistent connection if no audio left yet.
                if attempt == 0 and not emitted_any:
                    continue
                raise RuntimeError(
                    f"Sarvam TTS WebSocket closed (code={exc.code}, reason={exc.reason!r})."
                ) from exc
            except TimeoutError as exc:
                await self.close()
                raise TimeoutError(
                    f"Sarvam TTS timed out after {self.timeout_seconds} seconds."
                ) from exc

    async def close(self) -> None:
        ws = self._ws
        self._ws = None
        self._active_config_key = None
        if ws is not None:
            try:
                await ws.close()
            except Exception:
                pass


async def text_to_speech(
    text: str,
    target_language_code: str,
    speaker: str = DEFAULT_TTS_SPEAKER,
    *,
    model: str = DEFAULT_TTS_MODEL,
    pace: float = DEFAULT_PACE,
    pitch: float = DEFAULT_PITCH,
    loudness: float = DEFAULT_LOUDNESS,
    temperature: float = DEFAULT_TEMPERATURE,
    speech_sample_rate: int = DEFAULT_SPEECH_SAMPLE_RATE,
    output_audio_codec: str = DEFAULT_OUTPUT_AUDIO_CODEC,
    output_audio_bitrate: str = DEFAULT_OUTPUT_AUDIO_BITRATE,
    enable_preprocessing: bool = DEFAULT_ENABLE_PREPROCESSING,
    min_buffer_size: int = DEFAULT_MIN_BUFFER_SIZE,
    max_chunk_length: int = DEFAULT_MAX_CHUNK_LENGTH,
    timeout_seconds: float = DEFAULT_TTS_TIMEOUT,
) -> bytes:
    """Synthesize a complete utterance and return raw encoded audio bytes."""
    client = PersistentTTSClient(
        model=model,
        speaker=speaker,
        pace=pace,
        pitch=pitch,
        loudness=loudness,
        temperature=temperature,
        speech_sample_rate=speech_sample_rate,
        output_audio_codec=output_audio_codec,
        output_audio_bitrate=output_audio_bitrate,
        enable_preprocessing=enable_preprocessing,
        min_buffer_size=min_buffer_size,
        max_chunk_length=max_chunk_length,
        timeout_seconds=timeout_seconds,
    )
    audio_buffer = bytearray()
    try:
        async for chunk in client.stream_synthesize(text, target_language_code, speaker):
            audio_buffer.extend(chunk)
    finally:
        await client.close()

    return bytes(audio_buffer)
