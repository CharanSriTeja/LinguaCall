"""Shared Sarvam AI language catalog and endpoint-specific code mapping.

Source of truth verified against https://docs.sarvam.ai/api/getting-started/supported-languages:
- Speech Recognition (saaras:v4): all 23 languages.
  Realtime STT WebSocket expects ``or-IN`` for Odia (legacy/REST uses ``od-IN``).
- Text Translation (sarvam-translate:v1, formal mode): all 23 languages.
  Uses ``od-IN`` for Odia.
- Text-to-Speech (bulbul:v4-flash): 11 languages only.
  Uses ``od-IN`` for Odia.
"""

from dataclasses import dataclass
from typing import Any

AUTO_DETECT_CODE = "auto"
SARVAM_AUTO_DETECT_STT_CODE = "unknown"


@dataclass(frozen=True)
class LanguageSpec:
    code: str
    name: str
    native_name: str
    supports_stt: bool
    supports_translation: bool
    supports_tts: bool
    stt_realtime_code: str
    translate_code: str
    tts_code: str | None


LANGUAGE_CATALOG: tuple[LanguageSpec, ...] = (
    # --- 11 languages supported by STT + Translation + TTS (Bulbul) ---
    LanguageSpec("en-IN", "English", "English", True, True, True, "en-IN", "en-IN", "en-IN"),
    LanguageSpec("hi-IN", "Hindi", "हिन्दी", True, True, True, "hi-IN", "hi-IN", "hi-IN"),
    LanguageSpec("bn-IN", "Bengali", "বাংলা", True, True, True, "bn-IN", "bn-IN", "bn-IN"),
    LanguageSpec("gu-IN", "Gujarati", "ગુજરાતી", True, True, True, "gu-IN", "gu-IN", "gu-IN"),
    LanguageSpec("kn-IN", "Kannada", "ಕನ್ನಡ", True, True, True, "kn-IN", "kn-IN", "kn-IN"),
    LanguageSpec("ml-IN", "Malayalam", "മലയാളം", True, True, True, "ml-IN", "ml-IN", "ml-IN"),
    LanguageSpec("mr-IN", "Marathi", "मराठी", True, True, True, "mr-IN", "mr-IN", "mr-IN"),
    # Odia uses or-IN for realtime STT and od-IN for translation & TTS.
    LanguageSpec("od-IN", "Odia", "ଓଡ଼ିଆ", True, True, True, "or-IN", "od-IN", "od-IN"),
    LanguageSpec("pa-IN", "Punjabi", "ਪੰਜਾਬੀ", True, True, True, "pa-IN", "pa-IN", "pa-IN"),
    LanguageSpec("ta-IN", "Tamil", "தமிழ்", True, True, True, "ta-IN", "ta-IN", "ta-IN"),
    LanguageSpec("te-IN", "Telugu", "తెలుగు", True, True, True, "te-IN", "te-IN", "te-IN"),
    # --- 12 languages supported by STT + Translation (captions only; no Bulbul TTS) ---
    LanguageSpec("as-IN", "Assamese", "অসমীয়া", True, True, False, "as-IN", "as-IN", None),
    LanguageSpec("ur-IN", "Urdu", "اردو", True, True, False, "ur-IN", "ur-IN", None),
    LanguageSpec("ne-IN", "Nepali", "नेपाली", True, True, False, "ne-IN", "ne-IN", None),
    LanguageSpec("kok-IN", "Konkani", "कोंकणी", True, True, False, "kok-IN", "kok-IN", None),
    LanguageSpec("ks-IN", "Kashmiri", "کٲشُر", True, True, False, "ks-IN", "ks-IN", None),
    LanguageSpec("sd-IN", "Sindhi", "سنڌي", True, True, False, "sd-IN", "sd-IN", None),
    LanguageSpec("sa-IN", "Sanskrit", "संस्कृतम्", True, True, False, "sa-IN", "sa-IN", None),
    LanguageSpec("sat-IN", "Santali", "ᱥᱟᱱᱛᱟᱲᱤ", True, True, False, "sat-IN", "sat-IN", None),
    LanguageSpec("mni-IN", "Manipuri", "মৈতৈলোন্", True, True, False, "mni-IN", "mni-IN", None),
    LanguageSpec("brx-IN", "Bodo", "बड़ो", True, True, False, "brx-IN", "brx-IN", None),
    LanguageSpec("mai-IN", "Maithili", "मैथिली", True, True, False, "mai-IN", "mai-IN", None),
    LanguageSpec("doi-IN", "Dogri", "डोगरी", True, True, False, "doi-IN", "doi-IN", None),
)

_BY_CODE: dict[str, LanguageSpec] = {lang.code: lang for lang in LANGUAGE_CATALOG}
SUPPORTED_LANGUAGE_CODES: frozenset[str] = frozenset(_BY_CODE.keys())
TTS_SUPPORTED_CODES: frozenset[str] = frozenset(
    lang.code for lang in LANGUAGE_CATALOG if lang.supports_tts
)


def is_supported_language(code: str) -> bool:
    """Return True if ``code`` is one of the 23 catalog language codes."""
    return code in _BY_CODE


def get_language(code: str) -> LanguageSpec:
    """Return the ``LanguageSpec`` for ``code``, raising ``ValueError`` if unknown."""
    spec = _BY_CODE.get(code)
    if spec is None:
        raise ValueError(f"Unsupported language code: {code!r}")
    return spec


def supports_tts(code: str) -> bool:
    """Return True only if Sarvam Bulbul supports spoken output for ``code``."""
    spec = _BY_CODE.get(code)
    return spec is not None and spec.supports_tts


def get_stt_realtime_code(code: str) -> str:
    """Map internal language code to Sarvam Realtime STT code.

    ``auto`` maps to ``unknown`` for explicit auto-detection.
    ``od-IN`` maps to ``or-IN`` per Sarvam Realtime STT documentation.
    """
    if code == AUTO_DETECT_CODE:
        return SARVAM_AUTO_DETECT_STT_CODE
    return get_language(code).stt_realtime_code


def get_translate_code(code: str) -> str:
    """Map internal language code to Sarvam Text Translation code."""
    return get_language(code).translate_code


def get_tts_code(code: str) -> str:
    """Map internal language code to Sarvam Bulbul TTS code.

    Raises:
        ValueError: If the language is unknown or does not support TTS.
    """
    spec = get_language(code)
    if not spec.supports_tts or spec.tts_code is None:
        raise ValueError(
            f"Text-to-speech is not available for {spec.name} ({spec.code})."
        )
    return spec.tts_code


def serialize_language_catalog() -> dict[str, Any]:
    """Return a JSON-serializable catalog payload for the frontend."""
    return {
        "models": {
            "stt": "saaras:v4",
            "translate": "sarvam-translate:v1",
            "translate_mode": "formal",
            "tts": "bulbul:v4-flash",
        },
        "auto_detect_code": AUTO_DETECT_CODE,
        "languages": [
            {
                "code": lang.code,
                "name": lang.name,
                "native_name": lang.native_name,
                "supports_stt": lang.supports_stt,
                "supports_translation": lang.supports_translation,
                "supports_tts": lang.supports_tts,
                "stt_realtime_code": lang.stt_realtime_code,
                "translate_code": lang.translate_code,
                "tts_code": lang.tts_code,
            }
            for lang in LANGUAGE_CATALOG
        ],
    }
