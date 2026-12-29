import { useEffect, useState } from "react";

export interface CatalogLanguage {
  code: string;
  name: string;
  native_name: string;
  supports_stt: boolean;
  supports_translation: boolean;
  supports_tts: boolean;
  stt_realtime_code: string;
  translate_code: string;
  tts_code: string | null;
}

export interface LanguageCatalogResponse {
  models: {
    stt: string;
    translate: string;
    translate_mode: string;
    tts: string;
  };
  auto_detect_code: string;
  languages: CatalogLanguage[];
}

export const AUTO_DETECT_CODE = "auto";

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? "").trim();

// Typed fallback matching server/core/languages.py while /api/languages loads.
export const FALLBACK_LANGUAGES: CatalogLanguage[] = [
  // 11 languages supported by STT + Translation + Bulbul TTS
  { code: "en-IN", name: "English", native_name: "English", supports_stt: true, supports_translation: true, supports_tts: true, stt_realtime_code: "en-IN", translate_code: "en-IN", tts_code: "en-IN" },
  { code: "hi-IN", name: "Hindi", native_name: "हिन्दी", supports_stt: true, supports_translation: true, supports_tts: true, stt_realtime_code: "hi-IN", translate_code: "hi-IN", tts_code: "hi-IN" },
  { code: "bn-IN", name: "Bengali", native_name: "বাংলা", supports_stt: true, supports_translation: true, supports_tts: true, stt_realtime_code: "bn-IN", translate_code: "bn-IN", tts_code: "bn-IN" },
  { code: "gu-IN", name: "Gujarati", native_name: "ગુજરાતી", supports_stt: true, supports_translation: true, supports_tts: true, stt_realtime_code: "gu-IN", translate_code: "gu-IN", tts_code: "gu-IN" },
  { code: "kn-IN", name: "Kannada", native_name: "ಕನ್ನಡ", supports_stt: true, supports_translation: true, supports_tts: true, stt_realtime_code: "kn-IN", translate_code: "kn-IN", tts_code: "kn-IN" },
  { code: "ml-IN", name: "Malayalam", native_name: "മലയാളം", supports_stt: true, supports_translation: true, supports_tts: true, stt_realtime_code: "ml-IN", translate_code: "ml-IN", tts_code: "ml-IN" },
  { code: "mr-IN", name: "Marathi", native_name: "मराठी", supports_stt: true, supports_translation: true, supports_tts: true, stt_realtime_code: "mr-IN", translate_code: "mr-IN", tts_code: "mr-IN" },
  { code: "od-IN", name: "Odia", native_name: "ଓଡ଼ିଆ", supports_stt: true, supports_translation: true, supports_tts: true, stt_realtime_code: "or-IN", translate_code: "od-IN", tts_code: "od-IN" },
  { code: "pa-IN", name: "Punjabi", native_name: "ਪੰਜਾਬੀ", supports_stt: true, supports_translation: true, supports_tts: true, stt_realtime_code: "pa-IN", translate_code: "pa-IN", tts_code: "pa-IN" },
  { code: "ta-IN", name: "Tamil", native_name: "தமிழ்", supports_stt: true, supports_translation: true, supports_tts: true, stt_realtime_code: "ta-IN", translate_code: "ta-IN", tts_code: "ta-IN" },
  { code: "te-IN", name: "Telugu", native_name: "తెలుగు", supports_stt: true, supports_translation: true, supports_tts: true, stt_realtime_code: "te-IN", translate_code: "te-IN", tts_code: "te-IN" },
  // 12 captions-only languages (STT + Translation; no Bulbul TTS)
  { code: "as-IN", name: "Assamese", native_name: "অসমীয়া", supports_stt: true, supports_translation: true, supports_tts: false, stt_realtime_code: "as-IN", translate_code: "as-IN", tts_code: null },
  { code: "ur-IN", name: "Urdu", native_name: "اردو", supports_stt: true, supports_translation: true, supports_tts: false, stt_realtime_code: "ur-IN", translate_code: "ur-IN", tts_code: null },
  { code: "ne-IN", name: "Nepali", native_name: "नेपाली", supports_stt: true, supports_translation: true, supports_tts: false, stt_realtime_code: "ne-IN", translate_code: "ne-IN", tts_code: null },
  { code: "kok-IN", name: "Konkani", native_name: "कोंकणी", supports_stt: true, supports_translation: true, supports_tts: false, stt_realtime_code: "kok-IN", translate_code: "kok-IN", tts_code: null },
  { code: "ks-IN", name: "Kashmiri", native_name: "کٲشُر", supports_stt: true, supports_translation: true, supports_tts: false, stt_realtime_code: "ks-IN", translate_code: "ks-IN", tts_code: null },
  { code: "sd-IN", name: "Sindhi", native_name: "سنڌي", supports_stt: true, supports_translation: true, supports_tts: false, stt_realtime_code: "sd-IN", translate_code: "sd-IN", tts_code: null },
  { code: "sa-IN", name: "Sanskrit", native_name: "संस्कृतम्", supports_stt: true, supports_translation: true, supports_tts: false, stt_realtime_code: "sa-IN", translate_code: "sa-IN", tts_code: null },
  { code: "sat-IN", name: "Santali", native_name: "ᱥᱟᱱᱛᱟᱲᱤ", supports_stt: true, supports_translation: true, supports_tts: false, stt_realtime_code: "sat-IN", translate_code: "sat-IN", tts_code: null },
  { code: "mni-IN", name: "Manipuri", native_name: "মৈতৈলোন্", supports_stt: true, supports_translation: true, supports_tts: false, stt_realtime_code: "mni-IN", translate_code: "mni-IN", tts_code: null },
  { code: "brx-IN", name: "Bodo", native_name: "बड़ो", supports_stt: true, supports_translation: true, supports_tts: false, stt_realtime_code: "brx-IN", translate_code: "brx-IN", tts_code: null },
  { code: "mai-IN", name: "Maithili", native_name: "मैथिली", supports_stt: true, supports_translation: true, supports_tts: false, stt_realtime_code: "mai-IN", translate_code: "mai-IN", tts_code: null },
  { code: "doi-IN", name: "Dogri", native_name: "डोगरी", supports_stt: true, supports_translation: true, supports_tts: false, stt_realtime_code: "doi-IN", translate_code: "doi-IN", tts_code: null },
];

export const TTS_SUPPORTED_LANGUAGES = FALLBACK_LANGUAGES.filter(
  (lang) => lang.supports_tts
);

let cachedCatalog: CatalogLanguage[] | null = null;

export async function fetchLanguageCatalog(): Promise<CatalogLanguage[]> {
  if (cachedCatalog) {
    return cachedCatalog;
  }
  const response = await fetch(`${API_BASE_URL}/api/languages`, {
    method: "GET",
  });
  if (!response.ok) {
    throw new Error("Could not load language catalog.");
  }
  const data = (await response.json()) as LanguageCatalogResponse;
  cachedCatalog = data.languages;
  return data.languages;
}

export function useLanguageCatalog(): CatalogLanguage[] {
  const [languages, setLanguages] = useState<CatalogLanguage[]>(
    cachedCatalog ?? FALLBACK_LANGUAGES
  );

  useEffect(() => {
    let cancelled = false;
    void fetchLanguageCatalog()
      .then((list) => {
        if (!cancelled) setLanguages(list);
      })
      .catch(() => {
        // Keep typed fallback if backend is briefly unreachable.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return languages;
}

export function getCatalogLanguage(
  code: string,
  catalog: CatalogLanguage[] = FALLBACK_LANGUAGES
): CatalogLanguage | undefined {
  if (code === AUTO_DETECT_CODE) return undefined;
  return catalog.find((lang) => lang.code === code);
}

export function getLanguageLabel(
  code: string,
  catalog: CatalogLanguage[] = FALLBACK_LANGUAGES
): string {
  if (code === AUTO_DETECT_CODE) return "Auto-detect";
  const found = catalog.find((lang) => lang.code === code);
  return found ? found.name : code;
}

// Legacy aliases kept for LandingPage compatibility.
export interface SupportedLanguage {
  code: string;
  label: string;
  nativeLabel: string;
}

export const SUPPORTED_LANGUAGES: SupportedLanguage[] = TTS_SUPPORTED_LANGUAGES.map(
  (lang) => ({
    code: lang.code,
    label: lang.name,
    nativeLabel: lang.native_name,
  })
);
