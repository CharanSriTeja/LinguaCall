import { useMemo, useState } from "react";
import { AUTO_DETECT_CODE, type CatalogLanguage } from "../config/languages";

interface LanguageSearchSelectProps {
  id: string;
  label: string;
  value: string;
  languages: CatalogLanguage[];
  onChange: (code: string) => void;
  includeAutoDetect?: boolean;
  disabled?: boolean;
  showCapabilityBadge?: boolean;
}

function LanguageSearchSelect({
  id,
  label,
  value,
  languages,
  onChange,
  includeAutoDetect = false,
  disabled = false,
  showCapabilityBadge = true,
}: LanguageSearchSelectProps) {
  const [search, setSearch] = useState("");

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return languages;
    return languages.filter(
      (lang) =>
        lang.name.toLowerCase().includes(q) ||
        lang.native_name.toLowerCase().includes(q) ||
        lang.code.toLowerCase().includes(q)
    );
  }, [languages, search]);

  const selected = languages.find((lang) => lang.code === value);

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <label
          htmlFor={id}
          className="block text-sm font-medium text-slate-700"
        >
          {label}
        </label>
        {showCapabilityBadge && selected && (
          <span
            className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
              selected.supports_tts
                ? "bg-teal-50 text-teal-800 border border-teal-200"
                : "bg-amber-50 text-amber-800 border border-amber-200"
            }`}
          >
            {selected.supports_tts ? "Voice + Captions" : "Captions only"}
          </span>
        )}
      </div>

      <input
        type="search"
        value={search}
        disabled={disabled}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="Search language…"
        aria-label={`Search ${label}`}
        className="w-full rounded-xl border border-stone-300 bg-white px-3 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 disabled:opacity-60"
      />

      <select
        id={id}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        className="w-full rounded-xl border border-stone-300 bg-stone-50 px-3.5 py-2.5 text-sm font-medium text-slate-900 disabled:cursor-not-allowed disabled:opacity-60"
      >
        {includeAutoDetect && (
          <option value={AUTO_DETECT_CODE}>Auto-detect spoken language</option>
        )}
        {filtered.map((lang) => (
          <option key={lang.code} value={lang.code}>
            {lang.name} ({lang.native_name})
            {lang.supports_tts ? "" : " — Captions only"}
          </option>
        ))}
        {filtered.length === 0 && (
          <option value={value} disabled>
            No languages match "{search}"
          </option>
        )}
      </select>
    </div>
  );
}

export default LanguageSearchSelect;
