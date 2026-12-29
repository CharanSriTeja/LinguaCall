"""Shared configuration helpers for Sarvam AI service modules."""

import os

from dotenv import load_dotenv

load_dotenv()


def get_sarvam_api_key() -> str:
    """Return the configured Sarvam API key from the environment.

    Raises:
        RuntimeError: If SARVAM_API_KEY is missing or empty.
    """
    api_key = os.getenv("SARVAM_API_KEY", "").strip()
    if not api_key:
        raise RuntimeError(
            "SARVAM_API_KEY is not set. Add it to server/.env or the environment."
        )
    return api_key
