import asyncio
import base64
import json
import os

from dotenv import load_dotenv
from websockets.asyncio.client import connect

load_dotenv()


async def text_to_speech(
    text: str,
    output_path: str = "scripts/hindi.mp3",
    language_code: str = "hi-IN",
    speaker: str = "simran_en_customer",
) -> str:
    url = (
        "wss://api.sarvam.ai/text-to-speech/ws"
        "?model=bulbul:v4-flash&send_completion_event=true"
    )
    config = {
        "language_code": language_code,
        "speaker": speaker,
        "pace": 1.0,
        "pitch": 0.0,
        "loudness": 1.0,
        "temperature": 0.6,
        "speech_sample_rate": 22050,
        "output_audio_codec": "mp3",
        "output_audio_bitrate": "128k",
        "enable_preprocessing": False,
        "min_buffer_size": 50,
        "max_chunk_length": 150,
        # dict_id: omitted by default; set to a real ID if needed.
    }

    async with connect(
        url,
        additional_headers={
            "Api-Subscription-Key": os.environ["SARVAM_API_KEY"]
        },
    ) as ws:
        await ws.send(json.dumps({"type": "config", "data": config}))
        await ws.send(json.dumps({
            "type": "text",
            "data": {"text": text},
        }))
        await ws.send(json.dumps({"type": "flush"}))

        with open(output_path, "wb") as out:
            async with asyncio.timeout(30):
                async for raw in ws:
                    msg = json.loads(raw)
                    if msg["type"] == "audio":
                        out.write(base64.b64decode(msg["data"]["audio"]))
                    elif msg["type"] == "event":
                        if msg["data"].get("event_type") == "final":
                            break
                    elif msg["type"] == "error":
                        raise RuntimeError(msg["data"])

    return output_path


if __name__ == "__main__":
    asyncio.run(text_to_speech("आप कैसे हैं?"))