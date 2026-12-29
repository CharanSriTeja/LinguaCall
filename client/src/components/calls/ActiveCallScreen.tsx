import LanguageSearchSelect from "../LanguageSearchSelect";
import {
  getLanguageLabel,
  type CatalogLanguage,
} from "../../config/languages";
import type {
  CallTranslationState,
  CaptionEntry,
} from "../../types/call";

interface ActiveCallScreenProps {
  currentUserId: string;
  peerId: string;
  peerName: string;
  connectionStatus: string;
  durationSeconds: number;
  isMuted: boolean;
  onToggleMute: () => void;
  onEndCall: () => void;
  languages: CatalogLanguage[];
  translationState: CallTranslationState | null;
  translationError: string | null;
  mediaConnected: boolean;
  partialCaption: { speakerName: string; text: string } | null;
  captions: CaptionEntry[];
  onToggleTranslation: (enabled: boolean) => void;
  onChangeMyLanguages: (spoken: string, listening: string) => void;
  onDismissTranslationError: () => void;
}

function formatDuration(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

function ActiveCallScreen({
  currentUserId,
  peerId,
  peerName,
  connectionStatus,
  durationSeconds,
  isMuted,
  onToggleMute,
  onEndCall,
  languages,
  translationState,
  translationError,
  mediaConnected,
  partialCaption,
  captions,
  onToggleTranslation,
  onChangeMyLanguages,
  onDismissTranslationError,
}: ActiveCallScreenProps) {
  const translationEnabled = Boolean(translationState?.enabled);
  const myState = translationState?.participants?.[currentUserId];
  const peerState = translationState?.participants?.[peerId];

  const mySpoken = myState?.spoken_language ?? "en-IN";
  const myListening = myState?.listening_language ?? "en-IN";
  const myTtsAvailable = myState?.tts_available ?? true;
  const peerTtsAvailable = peerState?.tts_available ?? true;

  return (
    <section
      aria-live="polite"
      className="rounded-2xl border border-teal-200 bg-white p-6 shadow-sm sm:p-8"
    >
      <div className="text-center">
        <p className="text-xs font-semibold uppercase tracking-wider text-teal-700">
          {connectionStatus}
          {translationEnabled ? " · Translated Call" : " · Normal Voice"}
        </p>
        <h2 className="mt-2 text-2xl font-semibold text-slate-900">
          {peerName}
        </h2>
        <p className="mt-1 font-mono text-lg text-slate-700">
          {formatDuration(durationSeconds)}
        </p>

        {/* Call Mode Switch */}
        <div className="mt-5 inline-flex rounded-xl border border-stone-200 bg-stone-50 p-1">
          <button
            type="button"
            onClick={() => onToggleTranslation(false)}
            aria-pressed={!translationEnabled}
            className={`rounded-lg px-3.5 py-1.5 text-xs font-medium transition ${
              !translationEnabled
                ? "bg-white text-slate-900 shadow-sm"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            Normal audio
          </button>
          <button
            type="button"
            onClick={() => onToggleTranslation(true)}
            aria-pressed={translationEnabled}
            className={`rounded-lg px-3.5 py-1.5 text-xs font-medium transition ${
              translationEnabled
                ? "bg-teal-700 text-white shadow-sm"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            Live translation
          </button>
        </div>

        {/* Core Controls */}
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={onToggleMute}
            aria-pressed={isMuted}
            className={`rounded-xl border px-5 py-2.5 text-sm font-medium ${
              isMuted
                ? "border-slate-300 bg-slate-200 text-slate-900"
                : "border-stone-300 bg-white text-slate-700 hover:border-teal-700 hover:text-teal-700"
            }`}
          >
            {isMuted ? "Unmute mic" : "Mute mic"}
          </button>

          <button
            type="button"
            onClick={onEndCall}
            className="rounded-xl bg-red-600 px-6 py-2.5 text-sm font-medium text-white hover:bg-red-700"
          >
            End call
          </button>
        </div>
      </div>

      {/* Translated Call Panel */}
      {translationEnabled && (
        <div className="mt-7 space-y-5 border-t border-stone-200 pt-6">
          <div className="rounded-xl border border-teal-200 bg-teal-50/70 px-4 py-3 text-xs text-teal-900">
            <strong>Live translation is active.</strong> Microphone audio is
            streamed to Sarvam AI for transcription, translation, and voice
            synthesis. Audio and transcripts are not stored by default. Original
            remote voice is muted so it does not overlap translated playback.
            {!mediaConnected && " Connecting media channel…"}
          </div>

          {translationError && (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800"
            >
              <span>{translationError}</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onToggleTranslation(false)}
                  className="rounded-lg bg-red-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-red-800"
                >
                  Switch to normal audio
                </button>
                <button
                  type="button"
                  onClick={onDismissTranslationError}
                  className="text-xs font-medium text-red-700 hover:underline"
                >
                  Dismiss
                </button>
              </div>
            </div>
          )}

          {/* Participant Language Summary */}
          <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
            <div className="rounded-xl border border-stone-200 bg-stone-50 p-3">
              <p className="font-semibold text-slate-900">You</p>
              <p className="mt-1 text-slate-600">
                Speaking: {getLanguageLabel(mySpoken, languages)} · Hearing:{" "}
                {getLanguageLabel(myListening, languages)}
              </p>
              {!myTtsAvailable && (
                <p className="mt-1 font-medium text-amber-800">
                  Captions only — voice synthesis is unavailable for{" "}
                  {getLanguageLabel(myListening, languages)}.
                </p>
              )}
            </div>
            <div className="rounded-xl border border-stone-200 bg-stone-50 p-3">
              <p className="font-semibold text-slate-900">{peerName}</p>
              <p className="mt-1 text-slate-600">
                Speaking:{" "}
                {getLanguageLabel(
                  peerState?.spoken_language ?? "en-IN",
                  languages
                )}{" "}
                · Hearing:{" "}
                {getLanguageLabel(
                  peerState?.listening_language ?? "en-IN",
                  languages
                )}
              </p>
              {!peerTtsAvailable && (
                <p className="mt-1 font-medium text-amber-800">
                  {peerName} will see translated captions only (no TTS voice).
                </p>
              )}
            </div>
          </div>

          {/* Per-call Language Overrides (does not modify saved profile) */}
          <details className="rounded-xl border border-stone-200 bg-white p-4">
            <summary className="cursor-pointer text-sm font-medium text-slate-800">
              Per-call language settings (does not change saved profile)
            </summary>
            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
              <LanguageSearchSelect
                id="call-my-spoken"
                label="I am speaking"
                value={mySpoken}
                languages={languages}
                includeAutoDetect
                showCapabilityBadge={false}
                onChange={(nextSpoken) =>
                  onChangeMyLanguages(nextSpoken, myListening)
                }
              />
              <LanguageSearchSelect
                id="call-my-listening"
                label="I want to hear / read"
                value={myListening}
                languages={languages}
                onChange={(nextListening) =>
                  onChangeMyLanguages(mySpoken, nextListening)
                }
              />
            </div>
          </details>

          {/* Live Captions */}
          <div>
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
              Live captions
            </h3>
            <div className="max-h-60 space-y-2.5 overflow-y-auto rounded-xl border border-stone-200 bg-stone-50 p-4">
              {partialCaption && (
                <div className="rounded-lg border border-teal-200 bg-white px-3 py-2 text-xs text-slate-700">
                  <span className="font-semibold text-teal-700">
                    {partialCaption.speakerName} (live):
                  </span>{" "}
                  {partialCaption.text}
                </div>
              )}

              {captions.length === 0 && !partialCaption && (
                <p className="text-center text-xs text-slate-500">
                  Speak naturally — live captions and translated speech will
                  appear here.
                </p>
              )}

              {captions.map((entry) => (
                <div
                  key={entry.id}
                  className="rounded-lg border border-stone-200 bg-white px-3 py-2 text-xs"
                >
                  <p className="text-slate-500">
                    <span className="font-semibold text-slate-800">
                      {entry.speakerName}
                    </span>{" "}
                    · {getLanguageLabel(entry.sourceLanguage, languages)} →{" "}
                    {getLanguageLabel(entry.targetLanguage, languages)}
                    {!entry.ttsAvailable && " (captions only)"}
                  </p>
                  <p className="mt-1 text-slate-600">{entry.sourceText}</p>
                  <p className="mt-0.5 font-medium text-slate-900">
                    {entry.translatedText}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

export default ActiveCallScreen;
