import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  startMicrophone,
  type MicrophoneController,
} from "../audio/microphone";
import {
  SUPPORTED_LANGUAGES,
  getLanguageLabel,
} from "../config/languages";
import { useAuth } from "../context/AuthContext";
import { connectVoiceSocket } from "../services/voiceSocket";

type VoiceState =
  | "ready"
  | "connecting"
  | "recording"
  | "processing"
  | "playing"
  | "error";

interface HistoryItem {
  id: number;
  sourceCode: string;
  targetCode: string;
  sourceText: string;
  translatedText: string;
  audioBlob: Blob | null;
  createdAt: string;
}

const STATE_LABELS: Record<VoiceState, string> = {
  ready: "Ready — tap to speak",
  connecting: "Connecting to translator…",
  recording: "Listening — tap to stop",
  processing: "Translating your speech…",
  playing: "Playing translation…",
  error: "Something went wrong — tap to try again",
};

function getFriendlyMicError(error: unknown): string {
  if (error instanceof DOMException) {
    if (
      error.name === "NotAllowedError" ||
      error.name === "PermissionDeniedError"
    ) {
      return "Microphone access was denied. Please allow microphone permission in your browser settings and try again.";
    }
    if (error.name === "NotFoundError") {
      return "No microphone was found on this device. Connect a microphone and try again.";
    }
  }
  return "Could not access your microphone. Please check your device settings and try again.";
}

function TranslatorPage() {
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const [sourceCode, setSourceCode] = useState("te-IN");
  const [targetCode, setTargetCode] = useState("hi-IN");
  const [voiceState, setVoiceState] = useState<VoiceState>("ready");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [partialText, setPartialText] = useState("");
  const [sourceText, setSourceText] = useState("");
  const [translatedText, setTranslatedText] = useState("");
  const [latestAudio, setLatestAudio] = useState<Blob | null>(null);
  const [history, setHistory] = useState<HistoryItem[]>([]);

  const wsRef = useRef<WebSocket | null>(null);
  const micRef = useRef<MicrophoneController | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioUrlRef = useRef<string | null>(null);
  const connectedPairRef = useRef<string | null>(null);
  const sessionReadyRef = useRef(false);
  const startPendingRef = useRef(false);
  const manualCloseRef = useRef(false);
  const activeEntryRef = useRef<{
    sourceText: string;
    translatedText: string;
  } | null>(null);
  const nextIdRef = useRef(1);
  const voiceStateRef = useRef<VoiceState>("ready");

  useEffect(() => {
    voiceStateRef.current = voiceState;
  }, [voiceState]);

  const stopAudioPlayback = () => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.src = "";
      audioRef.current = null;
    }
    if (audioUrlRef.current) {
      URL.revokeObjectURL(audioUrlRef.current);
      audioUrlRef.current = null;
    }
  };

  const stopMicrophoneOnly = () => {
    micRef.current?.stop();
    micRef.current = null;
  };

  const closeSocket = () => {
    manualCloseRef.current = true;
    sessionReadyRef.current = false;
    startPendingRef.current = false;
    connectedPairRef.current = null;
    if (wsRef.current) {
      wsRef.current.close();
      wsRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      stopMicrophoneOnly();
      stopAudioPlayback();
      closeSocket();
    };
  }, []);

  const playAudioBlob = (blob: Blob, returnToReady = true) => {
    stopAudioPlayback();

    const url = URL.createObjectURL(blob);
    const audio = new Audio(url);
    audioUrlRef.current = url;
    audioRef.current = audio;

    setVoiceState("playing");

    audio.onended = () => {
      stopAudioPlayback();
      if (returnToReady && voiceStateRef.current === "playing") {
        setVoiceState("ready");
      }
    };

    audio.onerror = () => {
      stopAudioPlayback();
      setErrorMessage("Could not play the translated audio. Use Replay to try again.");
      setVoiceState("error");
    };

    void audio.play().catch(() => {
      stopAudioPlayback();
      setErrorMessage(
        "Audio playback was blocked by the browser. Click Replay to listen."
      );
      setVoiceState("ready");
    });
  };

  const beginUtterance = async (ws: WebSocket) => {
    setErrorMessage(null);
    setPartialText("");
    setSourceText("");
    setTranslatedText("");
    setLatestAudio(null);
    activeEntryRef.current = null;

    ws.send(JSON.stringify({ type: "utterance_start" }));

    try {
      micRef.current = await startMicrophone((chunk) => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(chunk.buffer as ArrayBuffer);
        }
      });
      setVoiceState("recording");
    } catch (error) {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: "utterance_end" }));
      }
      setErrorMessage(getFriendlyMicError(error));
      setVoiceState("error");
    }
  };

  const handleStartRecording = () => {
    if (voiceState === "processing" || voiceState === "connecting") {
      return;
    }

    stopAudioPlayback();
    setErrorMessage(null);

    const pairKey = `${sourceCode}->${targetCode}`;
    const existingWs = wsRef.current;

    if (
      existingWs &&
      existingWs.readyState === WebSocket.OPEN &&
      sessionReadyRef.current &&
      connectedPairRef.current === pairKey
    ) {
      void beginUtterance(existingWs);
      return;
    }

    closeSocket();
    manualCloseRef.current = false;
    startPendingRef.current = true;
    connectedPairRef.current = pairKey;
    setVoiceState("connecting");

    const ws = connectVoiceSocket(
      (message) => {
        if (message.type === "session.ready") {
          sessionReadyRef.current = true;
          if (startPendingRef.current) {
            startPendingRef.current = false;
            void beginUtterance(ws);
          } else if (voiceStateRef.current === "connecting") {
            setVoiceState("ready");
          }
          return;
        }

        if (message.type === "transcript.partial") {
          if (typeof message.text === "string") {
            setPartialText(message.text);
          }
          return;
        }

        if (message.type === "transcript.final") {
          if (typeof message.text === "string") {
            setPartialText("");
            setSourceText(message.text);
          }
          return;
        }

        if (message.type === "translation.final") {
          const finalSource =
            typeof message.source_text === "string" ? message.source_text : "";
          const finalTranslation =
            typeof message.translated_text === "string"
              ? message.translated_text
              : "";
          setSourceText(finalSource);
          setTranslatedText(finalTranslation);
          activeEntryRef.current = {
            sourceText: finalSource,
            translatedText: finalTranslation,
          };
          return;
        }

        if (message.type === "utterance.complete") {
          if (
            voiceStateRef.current !== "playing" &&
            voiceStateRef.current !== "error"
          ) {
            setVoiceState("ready");
          }
          return;
        }

        if (message.type === "error") {
          stopMicrophoneOnly();
          startPendingRef.current = false;
          setErrorMessage(
            typeof message.message === "string"
              ? message.message
              : "Translation failed. Please try again."
          );
          setVoiceState("error");
        }
      },
      (audioBlob) => {
        setLatestAudio(audioBlob);

        const entry = activeEntryRef.current;
        if (entry) {
          const newItem: HistoryItem = {
            id: nextIdRef.current++,
            sourceCode,
            targetCode,
            sourceText: entry.sourceText,
            translatedText: entry.translatedText,
            audioBlob,
            createdAt: new Date().toLocaleTimeString([], {
              hour: "2-digit",
              minute: "2-digit",
            }),
          };
          setHistory((prev) => [newItem, ...prev]);
          activeEntryRef.current = null;
        }

        playAudioBlob(audioBlob);
      },
      {
        sourceLanguageCode: sourceCode,
        targetLanguageCode: targetCode,
        onError: () => {
          stopMicrophoneOnly();
          startPendingRef.current = false;
          sessionReadyRef.current = false;
          setErrorMessage(
            "Unable to reach the translation server. Make sure the backend is running on http://127.0.0.1:8000."
          );
          setVoiceState("error");
        },
        onClose: () => {
          sessionReadyRef.current = false;
          wsRef.current = null;
          if (!manualCloseRef.current) {
            stopMicrophoneOnly();
            startPendingRef.current = false;
            setErrorMessage(
              "Connection lost. Check that the backend is running, then tap the microphone to reconnect."
            );
            setVoiceState("error");
          }
        },
      }
    );

    wsRef.current = ws;
  };

  const handleStopRecording = () => {
    stopMicrophoneOnly();
    const ws = wsRef.current;

    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: "utterance_end" }));
      setVoiceState("processing");
    } else {
      setErrorMessage(
        "Connection was lost before your speech could be sent. Tap the microphone to try again."
      );
      setVoiceState("error");
    }
  };

  const handleMicToggle = () => {
    if (voiceState === "recording") {
      handleStopRecording();
    } else if (voiceState !== "processing" && voiceState !== "connecting") {
      handleStartRecording();
    }
  };

  const isBusy =
    voiceState === "recording" ||
    voiceState === "processing" ||
    voiceState === "connecting";

  const handleSourceChange = (nextSource: string) => {
    if (isBusy) return;
    closeSocket();
    if (nextSource === targetCode) {
      setTargetCode(sourceCode);
    }
    setSourceCode(nextSource);
    setErrorMessage(null);
    setVoiceState("ready");
  };

  const handleTargetChange = (nextTarget: string) => {
    if (isBusy) return;
    closeSocket();
    if (nextTarget === sourceCode) {
      setSourceCode(targetCode);
    }
    setTargetCode(nextTarget);
    setErrorMessage(null);
    setVoiceState("ready");
  };

  const handleSwapLanguages = () => {
    if (isBusy) return;
    closeSocket();
    setSourceCode(targetCode);
    setTargetCode(sourceCode);
    setErrorMessage(null);
    setVoiceState("ready");
  };

  const sourceLabel = getLanguageLabel(sourceCode);
  const targetLabel = getLanguageLabel(targetCode);

  const micButtonStyles: Record<VoiceState, string> = {
    ready:
      "bg-teal-700 text-white hover:bg-teal-800 shadow-lg shadow-teal-900/15",
    connecting: "bg-teal-600 text-white opacity-90 cursor-wait",
    recording:
      "bg-teal-800 text-white ring-8 ring-teal-700/25 shadow-lg shadow-teal-900/20",
    processing: "bg-slate-200 text-slate-600 cursor-not-allowed",
    playing: "bg-teal-700 text-white ring-8 ring-teal-700/15",
    error:
      "bg-white text-red-700 border-2 border-red-300 hover:bg-red-50 shadow-sm",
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
            {user && (
              <span className="hidden text-sm text-slate-600 sm:inline">
                {user.name}
              </span>
            )}
            <Link
              to="/profile"
              className="text-sm font-medium text-slate-600 hover:text-slate-900"
            >
              Profile
            </Link>
            <Link
              to="/calls"
              className="text-sm font-medium text-teal-700 hover:text-teal-800"
            >
              Calls
            </Link>
            <Link
              to="/"
              className="text-sm font-medium text-slate-600 hover:text-slate-900"
            >
              Home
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

      <main className="mx-auto max-w-4xl px-4 py-8 sm:px-6 sm:py-10">
        {/* Language Pickers */}
        <section
          aria-label="Language selection"
          className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm sm:p-5"
        >
          <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-[1fr_auto_1fr]">
            <div>
              <label
                htmlFor="source-language"
                className="mb-1.5 block text-xs font-medium uppercase tracking-wide text-slate-500"
              >
                Speak in
              </label>
              <select
                id="source-language"
                value={sourceCode}
                onChange={(e) => handleSourceChange(e.target.value)}
                disabled={isBusy}
                className="w-full rounded-xl border border-stone-300 bg-stone-50 px-3.5 py-2.5 text-sm font-medium text-slate-900 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {SUPPORTED_LANGUAGES.map((lang) => (
                  <option key={lang.code} value={lang.code}>
                    {lang.label} ({lang.nativeLabel})
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={handleSwapLanguages}
              disabled={isBusy}
              aria-label={`Swap languages (${sourceLabel} and ${targetLabel})`}
              className="mx-auto flex h-10 w-10 items-center justify-center rounded-full border border-stone-300 bg-white text-slate-700 transition hover:border-teal-700 hover:text-teal-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <svg
                className="h-4 w-4"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M7 16V4m0 0L3 8m4-4l4 4" />
                <path d="M17 8v12m0 0l4-4m-4 4l-4-4" />
              </svg>
            </button>

            <div>
              <label
                htmlFor="target-language"
                className="mb-1.5 block text-xs font-medium uppercase tracking-wide text-slate-500"
              >
                Translate to
              </label>
              <select
                id="target-language"
                value={targetCode}
                onChange={(e) => handleTargetChange(e.target.value)}
                disabled={isBusy}
                className="w-full rounded-xl border border-stone-300 bg-stone-50 px-3.5 py-2.5 text-sm font-medium text-slate-900 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {SUPPORTED_LANGUAGES.map((lang) => (
                  <option key={lang.code} value={lang.code}>
                    {lang.label} ({lang.nativeLabel})
                  </option>
                ))}
              </select>
            </div>
          </div>
        </section>

        {/* Microphone Control */}
        <section className="my-10 flex flex-col items-center text-center">
          <button
            type="button"
            onClick={handleMicToggle}
            disabled={voiceState === "processing" || voiceState === "connecting"}
            aria-label={
              voiceState === "recording"
                ? "Stop recording and translate"
                : STATE_LABELS[voiceState]
            }
            aria-pressed={voiceState === "recording"}
            className={`flex h-28 w-28 items-center justify-center rounded-full transition sm:h-32 sm:w-32 ${micButtonStyles[voiceState]}`}
          >
            {voiceState === "processing" || voiceState === "connecting" ? (
              <svg
                className="h-10 w-10 animate-spin"
                viewBox="0 0 24 24"
                fill="none"
                aria-hidden="true"
              >
                <circle
                  className="opacity-25"
                  cx="12"
                  cy="12"
                  r="10"
                  stroke="currentColor"
                  strokeWidth="3"
                />
                <path
                  className="opacity-85"
                  fill="currentColor"
                  d="M4 12a8 8 0 018-8v3a5 5 0 00-5 5H4z"
                />
              </svg>
            ) : voiceState === "recording" ? (
              <svg
                className="h-9 w-9"
                viewBox="0 0 24 24"
                fill="currentColor"
                aria-hidden="true"
              >
                <rect x="6" y="6" width="12" height="12" rx="2" />
              </svg>
            ) : voiceState === "playing" ? (
              <svg
                className="h-10 w-10"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
                <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
                <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
              </svg>
            ) : (
              <svg
                className="h-10 w-10"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" />
                <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
                <line x1="12" y1="19" x2="12" y2="22" />
              </svg>
            )}
          </button>

          <p
            aria-live="polite"
            className="mt-5 text-sm font-medium text-slate-700"
          >
            {STATE_LABELS[voiceState]}
          </p>

          {errorMessage && (
            <div
              role="alert"
              className="mt-4 w-full max-w-md rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
            >
              {errorMessage}
            </div>
          )}
        </section>

        {/* Transcript & Translation Cards */}
        <section className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <article className="flex min-h-36 flex-col rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Original · {sourceLabel}
              </h2>
              {partialText && !sourceText && (
                <span className="text-xs font-medium text-teal-700">Live</span>
              )}
            </div>
            <p className="text-base leading-relaxed text-slate-900">
              {sourceText || partialText || (
                <span className="text-slate-400">
                  Your spoken text will appear here.
                </span>
              )}
            </p>
          </article>

          <article className="flex min-h-36 flex-col rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Translation · {targetLabel}
              </h2>
              {latestAudio && (
                <button
                  type="button"
                  onClick={() => playAudioBlob(latestAudio)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 bg-stone-50 px-2.5 py-1 text-xs font-medium text-slate-700 hover:border-teal-700 hover:text-teal-700"
                >
                  <svg
                    className="h-3.5 w-3.5"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                    aria-hidden="true"
                  >
                    <polygon points="5 3 19 12 5 21 5 3" />
                  </svg>
                  Replay
                </button>
              )}
            </div>
            <p className="text-base leading-relaxed text-slate-900">
              {translatedText || (
                <span className="text-slate-400">
                  Your translation will appear here.
                </span>
              )}
            </p>
          </article>
        </section>

        {/* Session History */}
        <section className="mt-10">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">
              Session history
            </h2>
            {history.length > 0 && (
              <button
                type="button"
                onClick={() => setHistory([])}
                className="text-xs font-medium text-slate-500 hover:text-slate-800"
              >
                Clear
              </button>
            )}
          </div>

          {history.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-stone-300 px-5 py-6 text-center text-sm text-slate-500">
              Completed translations from this session will be listed here.
              History clears when you refresh or leave the page.
            </p>
          ) : (
            <ul className="space-y-3">
              {history.map((item) => {
                const fromLabel = getLanguageLabel(item.sourceCode);
                const toLabel = getLanguageLabel(item.targetCode);
                return (
                  <li
                    key={item.id}
                    className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm"
                  >
                    <div className="mb-2 flex items-center justify-between gap-2 text-xs text-slate-500">
                      <span>
                        {fromLabel} → {toLabel} · {item.createdAt}
                      </span>
                      {item.audioBlob && (
                        <button
                          type="button"
                          onClick={() => playAudioBlob(item.audioBlob!)}
                          className="font-medium text-teal-700 hover:underline"
                        >
                          Replay
                        </button>
                      )}
                    </div>
                    <p className="text-sm text-slate-600">{item.sourceText}</p>
                    <p className="mt-1 text-sm font-medium text-slate-900">
                      {item.translatedText}
                    </p>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </main>
    </div>
  );
}

export default TranslatorPage;
