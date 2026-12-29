import asyncio
import json
import os
import wave
from urllib.parse import urlencode

from dotenv import load_dotenv
from websockets.asyncio.client import connect
from translate_test import translate_text
from tts_test import text_to_speech

load_dotenv()
API_KEY = os.environ["SARVAM_API_KEY"]

params = {
    "language_code": "te-IN",
    "model": "saaras:v4",
    "stream_type": "balanced",  # default; "fast" for lower latency
    "mode": "transcribe",
    "endpointing": "manual",   # default: "vad"
    "encoding": "linear16",
    "sample_rate": 16000,
    "threshold": 0.3,
    "silence_duration_ms": 1000,
    "prefix_padding_ms": 300,
    "min_speech_duration_ms": 250,
    "return_timestamps": False,
    # No timestamp_granularity by default; use "word" to enable.
    # No prompt or keyterms by default; omit unless needed.
}

async def main():
    url = (
        "wss://api.sarvam.ai/speech-to-text-realtime/ws?"
        + urlencode(params)
    )

    with wave.open("scripts/telugu.wav", "rb") as audio:
        if (audio.getnchannels(), audio.getsampwidth(),
            audio.getframerate()) != (1, 2, 16000):
            raise ValueError("Use mono, 16-bit, 16000 Hz WAV.")

        async with connect(
            url, additional_headers={"Api-Subscription-Key": API_KEY}
        ) as ws:
            await ws.send(json.dumps({"event": "speech_start"}))

            while chunk := audio.readframes(1600):
                await ws.send(chunk)  # raw PCM, no WAV header
                await asyncio.sleep(0.1)

            await ws.send(json.dumps({"event": "speech_end"}))

            try:
                async with asyncio.timeout(30):
                    async for raw in ws:
                        msg = json.loads(raw)

                        print("Received event:", msg)

                        event = msg.get("event")

                        if event == "session.begin":
                            print("Session started successfully")

                        elif event == "transcript.partial":
                            print("Partial:", msg.get("text"))

                        elif event == "transcript.final":
                            final_text = msg.get("text", "").strip()
                            print("Final:", final_text)
                            if final_text:
                                translated = translate_text(final_text)
                                print("Translated:", translated)
                                saved_path = await text_to_speech(translated)
                                print("Audio saved to:", saved_path)
                            break
                        elif event == "error":
                            raise RuntimeError(msg)

                        elif event == "session.end":
                            print("Session ended")
                            break

            except TimeoutError:
                print("No final transcript received within 30 seconds.")
asyncio.run(main())