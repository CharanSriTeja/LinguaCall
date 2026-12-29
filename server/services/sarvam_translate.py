"""Sarvam text translation HTTP service."""

import httpx

from services import get_sarvam_api_key

SARVAM_TRANSLATE_URL = "https://api.sarvam.ai/translate"

DEFAULT_TRANSLATE_MODEL = "sarvam-translate:v1"
DEFAULT_TRANSLATE_MODE = "formal"
DEFAULT_SPEAKER_GENDER = "Male"
DEFAULT_OUTPUT_SCRIPT: str | None = None
DEFAULT_NUMERALS_FORMAT = "international"
DEFAULT_TRANSLATE_TIMEOUT = 20.0


async def translate_text(
    text: str,
    source_language_code: str,
    target_language_code: str,
    *,
    model: str = DEFAULT_TRANSLATE_MODEL,
    mode: str = DEFAULT_TRANSLATE_MODE,
    speaker_gender: str | None = DEFAULT_SPEAKER_GENDER,
    output_script: str | None = DEFAULT_OUTPUT_SCRIPT,
    numerals_format: str = DEFAULT_NUMERALS_FORMAT,
    timeout_seconds: float = DEFAULT_TRANSLATE_TIMEOUT,
    client: httpx.AsyncClient | None = None,
) -> str:
    """Translate text between languages using Sarvam AI's Translate API.

    Args:
        text: Input text to translate.
        source_language_code: BCP-47 source language code (e.g., ``"te-IN"``).
        target_language_code: BCP-47 target language code (e.g., ``"hi-IN"``).
        model: Sarvam translation model (default preserves the tested
            ``"sarvam-translate:v1"`` model).
        mode: Translation style (e.g., ``"formal"``).
        speaker_gender: Optional speaker gender hint (e.g., ``"Male"`` or ``"Female"``).
        output_script: Optional transliteration script; ``None`` disables transliteration.
        numerals_format: Numeral formatting option (e.g., ``"international"``).
        timeout_seconds: HTTP request timeout in seconds.
        client: Optional reusable ``httpx.AsyncClient``.

    Returns:
        The translated text string.

    Raises:
        ValueError: If ``text`` is empty.
        RuntimeError: On HTTP errors, network failures, or invalid API responses.
    """
    if not text or not text.strip():
        raise ValueError("Input text for translation must not be empty.")

    api_key = get_sarvam_api_key()
    payload = {
        "input": text,
        "source_language_code": source_language_code,
        "target_language_code": target_language_code,
        "model": model,
        "mode": mode,
        "speaker_gender": speaker_gender,
        "output_script": output_script,
        "numerals_format": numerals_format,
    }
    headers = {"api-subscription-key": api_key}

    try:
        if client is not None:
            response = await client.post(
                SARVAM_TRANSLATE_URL,
                headers=headers,
                json=payload,
                timeout=timeout_seconds,
            )
        else:
            async with httpx.AsyncClient(timeout=timeout_seconds) as async_client:
                response = await async_client.post(
                    SARVAM_TRANSLATE_URL,
                    headers=headers,
                    json=payload,
                )
        response.raise_for_status()
    except httpx.HTTPStatusError as exc:
        raise RuntimeError(
            f"Sarvam Translate HTTP error {exc.response.status_code}: {exc.response.text}"
        ) from exc
    except httpx.RequestError as exc:
        raise RuntimeError(f"Sarvam Translate request failed: {exc}") from exc

    try:
        data = response.json()
    except ValueError as exc:
        raise RuntimeError(
            "Sarvam Translate returned invalid JSON."
        ) from exc

    translated_text = data.get("translated_text") if isinstance(data, dict) else None
    if not isinstance(translated_text, str):
        raise RuntimeError(
            f"Sarvam Translate response missing 'translated_text': {data!r}"
        )

    return translated_text
