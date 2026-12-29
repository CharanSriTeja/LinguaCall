import os
import httpx
from dotenv import load_dotenv

load_dotenv()


def translate_text(
    text: str,
    source_language_code: str = "te-IN",
    target_language_code: str = "hi-IN",
) -> str:
    payload = {
        "input": text,
        "source_language_code": source_language_code,
        "target_language_code": target_language_code,
        "model": "sarvam-translate:v1",  # default: mayura:v1
        "mode": "formal",
        "speaker_gender": "Male",      # or "Female"; optional
        "output_script": None,         # no transliteration
        "numerals_format": "international",
    }

    response = httpx.post(
        "https://api.sarvam.ai/translate",
        headers={"api-subscription-key": os.environ["SARVAM_API_KEY"]},
        json=payload,
        timeout=20.0,
    )
    response.raise_for_status()
    return response.json()["translated_text"]


if __name__ == "__main__":
    print(translate_text("మీరు ఎలా ఉన్నారు?"))