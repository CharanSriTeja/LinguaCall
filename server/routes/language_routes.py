"""Public API route exposing the shared Sarvam AI language catalog."""

from typing import Any

from fastapi import APIRouter

from core.languages import serialize_language_catalog

router = APIRouter(prefix="/api/languages", tags=["languages"])


@router.get("")
async def get_languages() -> dict[str, Any]:
    """Return all 23 supported languages and their STT/Translation/TTS capabilities."""
    return serialize_language_catalog()
