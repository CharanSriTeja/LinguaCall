import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import LanguageSearchSelect from "../components/LanguageSearchSelect";
import {
  getCatalogLanguage,
  useLanguageCatalog,
} from "../config/languages";
import { useAuth } from "../context/AuthContext";
import { updateUserProfile } from "../services/authService";

function ProfilePage() {
  const navigate = useNavigate();
  const { user, logout, refreshUser } = useAuth();
  const languages = useLanguageCatalog();

  const [name, setName] = useState(user?.name ?? "");
  const [preferredLanguage, setPreferredLanguage] = useState(
    user?.preferred_language ?? "en-IN"
  );
  const [isSaving, setIsSaving] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const selectedSpec = getCatalogLanguage(preferredLanguage, languages);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isSaving) return;

    setStatusMessage(null);
    setErrorMessage(null);

    const trimmedName = name.trim();
    if (trimmedName.length < 2) {
      setErrorMessage("Name must be at least 2 characters.");
      return;
    }

    setIsSaving(true);
    try {
      await updateUserProfile({
        name: trimmedName,
        preferred_language: preferredLanguage,
      });
      await refreshUser();
      setStatusMessage("Profile saved. Your language preference is updated.");
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : "Could not save profile changes."
      );
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="min-h-screen bg-stone-50 text-slate-900">
      <header className="border-b border-stone-200 bg-white">
        <div className="mx-auto flex max-w-4xl items-center justify-between px-4 py-4 sm:px-6">
          <Link
            to="/"
            className="text-lg font-semibold tracking-tight text-slate-900"
          >
            Lingua<span className="text-teal-700">Call</span>
          </Link>

          <div className="flex items-center gap-4">
            <Link
              to="/calls"
              className="text-sm font-medium text-slate-600 hover:text-slate-900"
            >
              Calls
            </Link>
            <Link
              to="/app"
              className="text-sm font-medium text-slate-600 hover:text-slate-900"
            >
              Translator
            </Link>
            <button
              type="button"
              onClick={() => {
                void logout().then(() => navigate("/login", { replace: true }));
              }}
              className="rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:border-teal-700 hover:text-teal-700"
            >
              Sign out
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-xl px-4 py-10 sm:px-6">
        <div className="rounded-2xl border border-stone-200 bg-white p-6 shadow-sm sm:p-8">
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Profile &amp; Language
          </h1>
          <p className="mt-1.5 text-sm text-slate-600">
            Your preferred language is used as your default spoken and listening
            language on calls. You can override it per call anytime.
          </p>

          {statusMessage && (
            <div
              role="status"
              className="mt-4 rounded-xl border border-teal-200 bg-teal-50 px-3.5 py-2.5 text-sm text-teal-900"
            >
              {statusMessage}
            </div>
          )}

          {errorMessage && (
            <div
              role="alert"
              className="mt-4 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800"
            >
              {errorMessage}
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-6 space-y-5">
            <div>
              <label
                htmlFor="profile-name"
                className="mb-1.5 block text-sm font-medium text-slate-700"
              >
                Full name
              </label>
              <input
                id="profile-name"
                type="text"
                value={name}
                disabled={isSaving}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-xl border border-stone-300 bg-stone-50 px-3.5 py-2.5 text-sm text-slate-900 disabled:opacity-60"
              />
            </div>

            <div>
              <p className="mb-1 text-xs font-medium uppercase tracking-wide text-slate-500">
                Mobile number
              </p>
              <p className="rounded-xl border border-stone-200 bg-stone-100 px-3.5 py-2.5 text-sm text-slate-600">
                {user?.mobile_number ?? "—"}
              </p>
            </div>

            <LanguageSearchSelect
              id="profile-language"
              label="Preferred language"
              value={preferredLanguage}
              languages={languages}
              disabled={isSaving}
              onChange={setPreferredLanguage}
            />

            {selectedSpec && !selectedSpec.supports_tts && (
              <p className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
                <strong>{selectedSpec.name}</strong> supports speech recognition
                and translated captions, but spoken voice output (TTS) is not
                currently available for this language.
              </p>
            )}

            <button
              type="submit"
              disabled={isSaving}
              className="w-full rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-medium text-white hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isSaving ? "Saving…" : "Save changes"}
            </button>
          </form>
        </div>
      </main>
    </div>
  );
}

export default ProfilePage;
