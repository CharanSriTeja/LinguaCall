"""Two-way live voice translation media session manager for active calls.

Low-latency pipeline per direction (A->B and B->A independently):
- Streams 16 kHz / 16-bit mono PCM (~100 ms chunks) to Sarvam Saaras v4
  Realtime STT with ``stream_type=fast`` and tuned VAD endpointing.
- Emits partial transcripts strictly as live captions (never translated/spoken).
- Deduplicates identical back-to-back final segments to avoid redundant API calls.
- Translates meaningful finalized segments using ``sarvam-translate:v1``
  (``formal`` mode), reusing one persistent ``httpx.AsyncClient`` per direction.
- Streams Bulbul v4 Flash TTS audio chunks directly to the listener over a
  persistent WebSocket (``min_buffer_size=30``) instead of buffering the full MP3.
- Logs structured stage latencies (without logging secrets or raw transcripts).
"""

import asyncio
from dataclasses import dataclass, field
import json
import logging
import os
import time
from typing import Any
import uuid

from fastapi import WebSocket
import httpx

from core.languages import (
    AUTO_DETECT_CODE,
    get_stt_realtime_code,
    get_translate_code,
    get_tts_code,
    supports_tts,
)
from services.call_manager import ActiveCall
from services.sarvam_stt import (
    connect_stt,
    receive_transcript_events,
    send_audio_chunk,
)
from services.sarvam_translate import translate_text
from services.sarvam_tts import PersistentTTSClient

logger = logging.getLogger("linguacall.latency")

MAX_AUDIO_QUEUE_SIZE = 60
MAX_SEGMENT_QUEUE_SIZE = 16
DUPLICATE_SEGMENT_WINDOW_SECONDS = 1.5

# Tunable VAD settings (defaults reduce silence wait from 700 ms -> 500 ms).
STT_SILENCE_DURATION_MS = int(os.getenv("STT_SILENCE_DURATION_MS", "500"))
STT_MIN_SPEECH_DURATION_MS = int(os.getenv("STT_MIN_SPEECH_DURATION_MS", "200"))
STT_PREFIX_PADDING_MS = int(os.getenv("STT_PREFIX_PADDING_MS", "250"))
TTS_MIN_BUFFER_SIZE = int(os.getenv("TTS_MIN_BUFFER_SIZE", "30"))


def extract_transcript_text(event: dict[str, Any]) -> str | None:
    """Extract transcript string from a Sarvam STT event payload."""
    data = event.get("data")
    if isinstance(data, dict):
        text = data.get("transcript") or data.get("text")
        if isinstance(text, str):
            return text.strip() or None
    text = event.get("transcript") or event.get("text")
    if isinstance(text, str):
        return text.strip() or None
    return None


def extract_detected_language(event: dict[str, Any]) -> str | None:
    """Extract optional detected language code from an auto-detect STT event."""
    data = event.get("data")
    if isinstance(data, dict):
        code = data.get("language_code")
        if isinstance(code, str) and code:
            return code
    code = event.get("language_code")
    return code if isinstance(code, str) and code else None


@dataclass
class _SegmentItem:
    utterance_id: str
    text: str
    detected_lang: str | None
    audio_start_mono: float | None
    first_partial_mono: float | None
    stt_final_mono: float


@dataclass
class _MediaSocket:
    ws: WebSocket
    send_lock: asyncio.Lock = field(default_factory=asyncio.Lock)

    async def send_json(self, payload: dict[str, Any]) -> bool:
        async with self.send_lock:
            try:
                await self.ws.send_json(payload)
                return True
            except Exception:
                return False

    async def send_bytes(self, data: bytes) -> bool:
        async with self.send_lock:
            try:
                await self.ws.send_bytes(data)
                return True
            except Exception:
                return False


class _DirectionPipeline:
    """Independent one-way STT -> Translate -> streaming TTS pipeline."""

    def __init__(
        self,
        session: "CallTranslationSession",
        speaker_id: uuid.UUID,
        speaker_name: str,
        target_id: uuid.UUID,
        spoken_language: str,
    ) -> None:
        self.session = session
        self.speaker_id = speaker_id
        self.speaker_name = speaker_name
        self.target_id = target_id
        self.spoken_language = spoken_language

        self.audio_queue: asyncio.Queue[bytes] = asyncio.Queue(
            maxsize=MAX_AUDIO_QUEUE_SIZE
        )
        self.segment_queue: asyncio.Queue[_SegmentItem] = asyncio.Queue(
            maxsize=MAX_SEGMENT_QUEUE_SIZE
        )
        self._tts_client = PersistentTTSClient(
            model="bulbul:v4-flash",
            min_buffer_size=TTS_MIN_BUFFER_SIZE,
        )
        self._tasks: list[asyncio.Task[None]] = []
        self._stopped = False

        # Per-utterance timing trackers (monotonic seconds).
        self._current_audio_start: float | None = None
        self._current_first_partial: float | None = None

        # Duplicate final suppression.
        self._last_final_text: str | None = None
        self._last_final_at: float = 0.0

    def start(self) -> None:
        self._tasks = [
            asyncio.create_task(self._run_stt_loop()),
            asyncio.create_task(self._run_translate_tts_loop()),
        ]

    def enqueue_audio(self, pcm_chunk: bytes) -> None:
        if self._stopped or not pcm_chunk:
            return
        if self._current_audio_start is None:
            self._current_audio_start = time.monotonic()
        if self.audio_queue.full():
            try:
                self.audio_queue.get_nowait()
            except asyncio.QueueEmpty:
                pass
        try:
            self.audio_queue.put_nowait(pcm_chunk)
        except asyncio.QueueFull:
            pass

    def _enqueue_segment(self, item: _SegmentItem) -> None:
        if self._stopped or not item.text:
            return
        if self.segment_queue.full():
            try:
                self.segment_queue.get_nowait()
            except asyncio.QueueEmpty:
                pass
        try:
            self.segment_queue.put_nowait(item)
        except asyncio.QueueFull:
            pass

    def _is_duplicate_final(self, text: str, now: float) -> bool:
        normalized = " ".join(text.lower().split())
        if (
            self._last_final_text == normalized
            and (now - self._last_final_at) < DUPLICATE_SEGMENT_WINDOW_SECONDS
        ):
            return True
        self._last_final_text = normalized
        self._last_final_at = now
        return False

    async def stop(self) -> None:
        self._stopped = True
        for task in self._tasks:
            task.cancel()
        if self._tasks:
            await asyncio.gather(*self._tasks, return_exceptions=True)
        self._tasks = []
        await self._tts_client.close()

    async def _run_stt_loop(self) -> None:
        stt_code = get_stt_realtime_code(self.spoken_language)
        try:
            async with connect_stt(
                language_code=stt_code,
                model="saaras:v4",
                endpointing="vad",
                stream_type="fast",
                encoding="linear16",
                sample_rate=16000,
                silence_duration_ms=STT_SILENCE_DURATION_MS,
                min_speech_duration_ms=STT_MIN_SPEECH_DURATION_MS,
                prefix_padding_ms=STT_PREFIX_PADDING_MS,
            ) as stt_ws:
                async def sender() -> None:
                    while not self._stopped:
                        chunk = await self.audio_queue.get()
                        await send_audio_chunk(stt_ws, chunk)

                async def receiver() -> None:
                    async for event in receive_transcript_events(
                        stt_ws, timeout_seconds=3600.0
                    ):
                        event_type = event.get("event")
                        now = time.monotonic()

                        if event_type == "transcript.partial":
                            text = extract_transcript_text(event)
                            if text:
                                if self._current_first_partial is None:
                                    self._current_first_partial = now
                                await self.session.broadcast_json(
                                    {
                                        "type": "caption.partial",
                                        "speaker_id": str(self.speaker_id),
                                        "speaker_name": self.speaker_name,
                                        "target_id": str(self.target_id),
                                        "text": text,
                                    }
                                )
                        elif event_type == "transcript.final":
                            text = extract_transcript_text(event)
                            audio_start = self._current_audio_start
                            first_partial = self._current_first_partial
                            self._current_audio_start = None
                            self._current_first_partial = None

                            if text and not self._is_duplicate_final(text, now):
                                detected = extract_detected_language(event)
                                self._enqueue_segment(
                                    _SegmentItem(
                                        utterance_id=uuid.uuid4().hex[:12],
                                        text=text,
                                        detected_lang=detected,
                                        audio_start_mono=audio_start,
                                        first_partial_mono=first_partial,
                                        stt_final_mono=now,
                                    )
                                )

                await asyncio.gather(sender(), receiver())
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            message = str(exc)
            if "429" in message or "rate limit" in message.lower():
                friendly = (
                    "Speech recognition rate limit reached. "
                    "You can switch back to normal audio or wait a moment."
                )
            else:
                friendly = (
                    "Live speech recognition stopped due to a provider error. "
                    "You can switch back to normal audio."
                )
            await self.session.broadcast_json(
                {
                    "type": "translation.error",
                    "speaker_id": str(self.speaker_id),
                    "message": friendly,
                }
            )

    async def _run_translate_tts_loop(self) -> None:
        async with httpx.AsyncClient(timeout=20.0) as http_client:
            while not self._stopped:
                try:
                    item = await self.segment_queue.get()
                except asyncio.CancelledError:
                    raise

                _, target_listening = self.session.call.get_languages_for_user(
                    self.target_id
                )

                # Resolve effective source code for translation.
                if self.spoken_language == AUTO_DETECT_CODE:
                    if item.detected_lang == "or-IN":
                        effective_source = "od-IN"
                    elif item.detected_lang:
                        effective_source = item.detected_lang
                    else:
                        effective_source = AUTO_DETECT_CODE
                else:
                    effective_source = self.spoken_language

                same_language = (
                    effective_source != AUTO_DETECT_CODE
                    and effective_source == target_listening
                )

                t_translate_start = time.monotonic()
                if same_language:
                    translated_text = item.text
                    translate_ms = 0
                else:
                    try:
                        source_translate_code = (
                            "auto"
                            if effective_source == AUTO_DETECT_CODE
                            else get_translate_code(effective_source)
                        )
                        target_translate_code = get_translate_code(target_listening)
                        translated_text = await translate_text(
                            text=item.text,
                            source_language_code=source_translate_code,
                            target_language_code=target_translate_code,
                            model="sarvam-translate:v1",
                            mode="formal",
                            client=http_client,
                        )
                        translate_ms = round(
                            (time.monotonic() - t_translate_start) * 1000
                        )
                    except Exception as exc:
                        err = str(exc)
                        friendly = (
                            "Translation rate limit reached."
                            if "429" in err
                            else "Translation service failed for this phrase."
                        )
                        await self.session.broadcast_json(
                            {
                                "type": "translation.error",
                                "speaker_id": str(self.speaker_id),
                                "message": friendly,
                            }
                        )
                        continue

                tts_available = supports_tts(target_listening)

                stt_first_partial_ms = (
                    round((item.first_partial_mono - item.audio_start_mono) * 1000)
                    if item.first_partial_mono is not None
                    and item.audio_start_mono is not None
                    else None
                )
                stt_final_ms = (
                    round((item.stt_final_mono - item.audio_start_mono) * 1000)
                    if item.audio_start_mono is not None
                    else None
                )

                await self.session.broadcast_json(
                    {
                        "type": "caption.final",
                        "utterance_id": item.utterance_id,
                        "speaker_id": str(self.speaker_id),
                        "speaker_name": self.speaker_name,
                        "target_id": str(self.target_id),
                        "source_language": effective_source,
                        "target_language": target_listening,
                        "source_text": item.text,
                        "translated_text": translated_text,
                        "tts_available": tts_available,
                        "metrics": {
                            "stt_first_partial_ms": stt_first_partial_ms,
                            "stt_final_ms": stt_final_ms,
                            "translate_ms": translate_ms,
                        },
                    }
                )

                if not tts_available:
                    # Do NOT call Bulbul TTS for unsupported captions-only languages.
                    logger.info(
                        json.dumps(
                            {
                                "event": "utterance_latency",
                                "call_id": str(self.session.call.call_id),
                                "utterance_id": item.utterance_id,
                                "source_language": effective_source,
                                "target_language": target_listening,
                                "stt_first_partial_ms": stt_first_partial_ms,
                                "stt_final_ms": stt_final_ms,
                                "translate_ms": translate_ms,
                                "tts_available": False,
                            }
                        )
                    )
                    continue

                t_tts_start = time.monotonic()
                t_first_chunk: float | None = None
                chunk_count = 0
                total_bytes = 0

                try:
                    tts_lang_code = get_tts_code(target_listening)
                    async for chunk in self._tts_client.stream_synthesize(
                        text=translated_text,
                        target_language_code=tts_lang_code,
                    ):
                        if chunk_count == 0:
                            t_first_chunk = time.monotonic()
                            await self.session.send_json_to(
                                self.target_id,
                                {
                                    "type": "audio.start",
                                    "utterance_id": item.utterance_id,
                                    "codec": "mp3",
                                    "sample_rate": 22050,
                                    "streaming": True,
                                },
                            )
                        chunk_count += 1
                        total_bytes += len(chunk)
                        await self.session.send_bytes_to(self.target_id, chunk)

                    t_tts_end = time.monotonic()
                    tts_first_chunk_ms = (
                        round((t_first_chunk - t_tts_start) * 1000)
                        if t_first_chunk is not None
                        else None
                    )
                    tts_total_ms = round((t_tts_end - t_tts_start) * 1000)
                    pipeline_to_first_audio_ms = (
                        round((t_first_chunk - item.stt_final_mono) * 1000)
                        if t_first_chunk is not None
                        else None
                    )

                    await self.session.send_json_to(
                        self.target_id,
                        {
                            "type": "audio.end",
                            "utterance_id": item.utterance_id,
                            "chunk_count": chunk_count,
                            "size_bytes": total_bytes,
                            "metrics": {
                                "stt_first_partial_ms": stt_first_partial_ms,
                                "stt_final_ms": stt_final_ms,
                                "translate_ms": translate_ms,
                                "tts_first_chunk_ms": tts_first_chunk_ms,
                                "tts_total_ms": tts_total_ms,
                                "pipeline_to_first_audio_ms": pipeline_to_first_audio_ms,
                                "tts_reused_connection": self._tts_client.last_reused_connection,
                            },
                        },
                    )

                    logger.info(
                        json.dumps(
                            {
                                "event": "utterance_latency",
                                "call_id": str(self.session.call.call_id),
                                "utterance_id": item.utterance_id,
                                "source_language": effective_source,
                                "target_language": target_listening,
                                "stt_first_partial_ms": stt_first_partial_ms,
                                "stt_final_ms": stt_final_ms,
                                "translate_ms": translate_ms,
                                "tts_first_chunk_ms": tts_first_chunk_ms,
                                "tts_total_ms": tts_total_ms,
                                "pipeline_to_first_audio_ms": pipeline_to_first_audio_ms,
                                "tts_reused_connection": self._tts_client.last_reused_connection,
                                "chunk_count": chunk_count,
                                "size_bytes": total_bytes,
                            }
                        )
                    )
                except Exception as exc:
                    err = str(exc)
                    friendly = (
                        "Voice synthesis rate limit reached. Showing captions only."
                        if "429" in err
                        else "Voice synthesis failed for this phrase. Showing captions."
                    )
                    await self.session.send_json_to(
                        self.target_id,
                        {
                            "type": "translation.error",
                            "speaker_id": str(self.speaker_id),
                            "message": friendly,
                        },
                    )


class CallTranslationSession:
    """Manages media WebSockets and two-way translation pipelines for one call."""

    def __init__(self, call: ActiveCall) -> None:
        self.call = call
        self._sockets: dict[uuid.UUID, _MediaSocket] = {}
        self._pipelines: dict[uuid.UUID, _DirectionPipeline] = {}

    async def attach_socket(self, user_id: uuid.UUID, ws: WebSocket) -> None:
        previous = self._sockets.get(user_id)
        if previous is not None and previous.ws is not ws:
            try:
                await previous.ws.close(code=1000, reason="Replaced by new media socket")
            except Exception:
                pass
        self._sockets[user_id] = _MediaSocket(ws=ws)
        await self.restart_pipeline_for(user_id)

    async def detach_socket(self, user_id: uuid.UUID, ws: WebSocket) -> None:
        current = self._sockets.get(user_id)
        if current is not None and current.ws is ws:
            del self._sockets[user_id]
            await self.stop_pipeline_for(user_id)

    async def restart_pipeline_for(self, speaker_id: uuid.UUID) -> None:
        await self.stop_pipeline_for(speaker_id)
        if speaker_id not in self._sockets:
            return
        if not self.call.translation_enabled:
            return

        target_id = self.call.other_participant(speaker_id)
        if target_id is None:
            return

        speaker_name = (
            self.call.caller_name
            if speaker_id == self.call.caller_id
            else self.call.callee_name
        )
        spoken_language, _ = self.call.get_languages_for_user(speaker_id)

        pipeline = _DirectionPipeline(
            session=self,
            speaker_id=speaker_id,
            speaker_name=speaker_name,
            target_id=target_id,
            spoken_language=spoken_language,
        )
        self._pipelines[speaker_id] = pipeline
        pipeline.start()

    async def stop_pipeline_for(self, speaker_id: uuid.UUID) -> None:
        pipeline = self._pipelines.pop(speaker_id, None)
        if pipeline is not None:
            await pipeline.stop()

    def push_audio(self, speaker_id: uuid.UUID, pcm_chunk: bytes) -> None:
        pipeline = self._pipelines.get(speaker_id)
        if pipeline is not None:
            pipeline.enqueue_audio(pcm_chunk)

    async def send_json_to(self, user_id: uuid.UUID, payload: dict[str, Any]) -> bool:
        sock = self._sockets.get(user_id)
        if sock is None:
            return False
        return await sock.send_json(payload)

    async def send_bytes_to(self, user_id: uuid.UUID, data: bytes) -> bool:
        sock = self._sockets.get(user_id)
        if sock is None:
            return False
        return await sock.send_bytes(data)

    async def broadcast_json(self, payload: dict[str, Any]) -> None:
        for sock in list(self._sockets.values()):
            await sock.send_json(payload)

    async def close_all(self) -> None:
        for speaker_id in list(self._pipelines.keys()):
            await self.stop_pipeline_for(speaker_id)
        for sock in list(self._sockets.values()):
            try:
                await sock.ws.close(code=1000, reason="Call ended")
            except Exception:
                pass
        self._sockets.clear()


class CallTranslationRegistry:
    """Tracks active ``CallTranslationSession`` objects keyed by ``call_id``."""

    def __init__(self) -> None:
        self._sessions: dict[uuid.UUID, CallTranslationSession] = {}

    def get_or_create(self, call: ActiveCall) -> CallTranslationSession:
        session = self._sessions.get(call.call_id)
        if session is None:
            session = CallTranslationSession(call)
            self._sessions[call.call_id] = session
        return session

    def get(self, call_id: uuid.UUID) -> CallTranslationSession | None:
        return self._sessions.get(call_id)

    async def close_session(self, call_id: uuid.UUID) -> None:
        session = self._sessions.pop(call_id, None)
        if session is not None:
            await session.close_all()


translation_registry = CallTranslationRegistry()
