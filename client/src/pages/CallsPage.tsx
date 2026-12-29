import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  startMicrophone,
  type MicrophoneController,
} from "../audio/microphone";
import ActiveCallScreen from "../components/calls/ActiveCallScreen";
import IncomingCallModal from "../components/calls/IncomingCallModal";
import OutgoingCallScreen from "../components/calls/OutgoingCallScreen";
import UserList from "../components/calls/UserList";
import UserSearch from "../components/calls/UserSearch";
import { useLanguageCatalog } from "../config/languages";
import { useAuth } from "../context/AuthContext";
import { StreamingAudioPlayer } from "../services/audioStreamPlayer";
import { fetchIceServers, searchUsers } from "../services/callApi";
import {
  connectCallMediaSocket,
  type CallMediaSocketClient,
} from "../services/callMediaSocket";
import {
  connectCallSocket,
  type CallSocketClient,
} from "../services/callSocket";
import { WebRTCManager } from "../services/webrtc";
import type {
  CallPeer,
  CallPhase,
  CallTranslationState,
  CaptionEntry,
  DirectoryUser,
  ServerSignalEvent,
} from "../types/call";

function getFriendlyCallMicError(error: unknown): string {
  if (error instanceof DOMException) {
    if (
      error.name === "NotAllowedError" ||
      error.name === "PermissionDeniedError"
    ) {
      return "Microphone permission was denied. Enable microphone access in your browser to place or accept calls.";
    }
    if (error.name === "NotFoundError") {
      return "No microphone was found on this device.";
    }
    return `Call setup failed (${error.name}): ${error.message}`;
  }
  if (error instanceof Error) {
    return `Could not start call: ${error.message}`;
  }
  return "Could not start your microphone or call connection.";
}

function CallsPage() {
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const languages = useLanguageCatalog();

  const [query, setQuery] = useState("");
  const [directory, setDirectory] = useState<DirectoryUser[]>([]);
  const [isSearching, setIsSearching] = useState(false);

  const [socketStatus, setSocketStatus] = useState<
    "connecting" | "online" | "offline"
  >("connecting");
  const [callPhase, setCallPhase] = useState<CallPhase>("idle");
  const [peer, setPeer] = useState<CallPeer | null>(null);
  const [connectionLabel, setConnectionLabel] = useState("Connecting…");
  const [isMuted, setIsMuted] = useState(false);
  const [durationSeconds, setDurationSeconds] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);

  // Live translation state
  const [translationState, setTranslationState] =
    useState<CallTranslationState | null>(null);
  const [translationError, setTranslationError] = useState<string | null>(null);
  const [mediaConnected, setMediaConnected] = useState(false);
  const [partialCaption, setPartialCaption] = useState<{
    speakerName: string;
    text: string;
  } | null>(null);
  const [captions, setCaptions] = useState<CaptionEntry[]>([]);
  const [startInTranslatedMode, setStartInTranslatedMode] = useState(true);

  const socketRef = useRef<CallSocketClient | null>(null);
  const mediaSocketRef = useRef<CallMediaSocketClient | null>(null);
  const translationMicRef = useRef<MicrophoneController | null>(null);
  const webrtcRef = useRef<WebRTCManager>(new WebRTCManager());
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const activeCallIdRef = useRef<string | null>(null);
  const roleRef = useRef<"caller" | "callee" | null>(null);
  const onlineIdsRef = useRef<Set<string>>(new Set());
  const isMutedRef = useRef(false);
  const captionCounterRef = useRef(1);

  // Low-latency ordered streaming TTS playback player
  const streamPlayerRef = useRef<StreamingAudioPlayer | null>(null);

  useEffect(() => {
    isMutedRef.current = isMuted;
  }, [isMuted]);

  const stopTtsPlayback = useCallback(() => {
    streamPlayerRef.current?.stop();
  }, []);

  const getStreamPlayer = useCallback(() => {
    if (!streamPlayerRef.current) {
      streamPlayerRef.current = new StreamingAudioPlayer((timing) => {
        console.debug("[LinguaCall latency][playback]", timing);
      });
    }
    return streamPlayerRef.current;
  }, []);

  const stopMediaTranslation = useCallback(() => {
    translationMicRef.current?.stop();
    translationMicRef.current = null;
    mediaSocketRef.current?.close();
    mediaSocketRef.current = null;
    stopTtsPlayback();
    setMediaConnected(false);
    setPartialCaption(null);
  }, [stopTtsPlayback]);

  const startMediaTranslation = useCallback(
    async (callId: string) => {
      if (mediaSocketRef.current) return;
      setTranslationError(null);

      const mediaClient = connectCallMediaSocket(callId, {
        onOpen: async () => {
          setMediaConnected(true);
          try {
            translationMicRef.current = await startMicrophone((chunk) => {
              if (!isMutedRef.current) {
                mediaClient.sendPcmChunk(chunk.buffer as ArrayBuffer);
              }
            });
          } catch (error) {
            setTranslationError(getFriendlyCallMicError(error));
          }
        },
        onClose: () => {
          setMediaConnected(false);
          translationMicRef.current?.stop();
          translationMicRef.current = null;
          if (mediaSocketRef.current === mediaClient) {
            mediaSocketRef.current = null;
          }
        },
        onError: () => {
          setTranslationError(
            "Translation media connection lost. You can switch back to normal audio."
          );
        },
        onEvent: (event) => {
          if (event.type === "caption.partial") {
            setPartialCaption({
              speakerName: event.speaker_name,
              text: event.text,
            });
          } else if (event.type === "caption.final") {
            setPartialCaption(null);
            const entry: CaptionEntry = {
              id: event.utterance_id ?? `${captionCounterRef.current++}`,
              speakerId: event.speaker_id,
              speakerName: event.speaker_name,
              sourceLanguage: event.source_language,
              targetLanguage: event.target_language,
              sourceText: event.source_text,
              translatedText: event.translated_text,
              ttsAvailable: event.tts_available,
            };
            setCaptions((prev) => [...prev.slice(-29), entry]);
          } else if (event.type === "audio.start") {
            getStreamPlayer().startUtterance(
              event.utterance_id ?? `${Date.now()}`
            );
          } else if (event.type === "audio.end") {
            getStreamPlayer().endUtterance();
            if (event.metrics) {
              console.debug("[LinguaCall latency][server]", {
                utterance_id: event.utterance_id,
                ...event.metrics,
              });
            }
          } else if (event.type === "translation.error") {
            setTranslationError(event.message);
          }
        },
        onAudioChunk: (chunk) => {
          getStreamPlayer().pushChunk(chunk);
        },
      });

      mediaSocketRef.current = mediaClient;
    },
    [getStreamPlayer]
  );

  // Mute raw remote WebRTC audio while translated mode is active so voices don't overlap.
  useEffect(() => {
    const isTranslatedActive =
      callPhase === "active" && Boolean(translationState?.enabled);
    if (remoteAudioRef.current) {
      remoteAudioRef.current.muted = isTranslatedActive;
    }

    if (isTranslatedActive && activeCallIdRef.current) {
      void startMediaTranslation(activeCallIdRef.current);
    } else if (!translationState?.enabled) {
      stopMediaTranslation();
    }
  }, [
    callPhase,
    translationState?.enabled,
    startMediaTranslation,
    stopMediaTranslation,
  ]);

  const resetCallState = useCallback(
    (message?: string) => {
      stopMediaTranslation();
      webrtcRef.current.cleanup();
      if (remoteAudioRef.current) {
        remoteAudioRef.current.muted = false;
        remoteAudioRef.current.srcObject = null;
      }
      activeCallIdRef.current = null;
      roleRef.current = null;
      setCallPhase("idle");
      setPeer(null);
      setIsMuted(false);
      setDurationSeconds(0);
      setConnectionLabel("Connecting…");
      setTranslationState(null);
      setTranslationError(null);
      setCaptions([]);
      if (message) {
        setNotice(message);
      }
    },
    [stopMediaTranslation]
  );

  const setupWebRTC = useCallback(
    async (callId: string) => {
      const iceServers = await fetchIceServers();
      await webrtcRef.current.initialize(iceServers, {
        onIceCandidate: (candidate) => {
          socketRef.current?.send({
            type: "webrtc.ice",
            call_id: callId,
            data: candidate,
          });
        },
        onConnectionStateChange: (state) => {
          if (state === "connected") {
            setCallPhase("active");
            setConnectionLabel("Connected");
          } else if (state === "connecting") {
            setConnectionLabel("Connecting audio…");
          } else if (state === "disconnected") {
            setConnectionLabel("Reconnecting…");
          } else if (state === "failed") {
            resetCallState(
              "Audio connection failed. Check your network (TURN may be required across strict firewalls)."
            );
          } else if (state === "closed") {
            setConnectionLabel("Ended");
          }
        },
        onRemoteStream: (stream) => {
          if (remoteAudioRef.current) {
            remoteAudioRef.current.srcObject = stream;
            void remoteAudioRef.current.play().catch(() => {
              setNotice("Tap the page or audio controls to enable sound.");
            });
          }
        },
      });
    },
    [resetCallState]
  );

  useEffect(() => {
    if (callPhase !== "active") return;
    const interval = window.setInterval(() => {
      setDurationSeconds((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(interval);
  }, [callPhase]);

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setIsSearching(true);
      try {
        const results = await searchUsers(query);
        if (!cancelled) {
          setDirectory(
            results.map((item) => ({
              ...item,
              is_online: onlineIdsRef.current.has(item.id) || item.is_online,
            }))
          );
        }
      } catch (err) {
        if (!cancelled) {
          setNotice(
            err instanceof Error ? err.message : "Could not search users."
          );
        }
      } finally {
        if (!cancelled) setIsSearching(false);
      }
    }, 200);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query]);

  useEffect(() => {
    const handleEvent = async (event: ServerSignalEvent) => {
      if (event.type === "presence.snapshot") {
        onlineIdsRef.current = new Set(event.online_user_ids);
        setDirectory((prev) =>
          prev.map((item) => ({
            ...item,
            is_online: onlineIdsRef.current.has(item.id),
          }))
        );
        return;
      }

      if (event.type === "presence.update") {
        if (event.is_online) {
          onlineIdsRef.current.add(event.user_id);
        } else {
          onlineIdsRef.current.delete(event.user_id);
        }
        setDirectory((prev) =>
          prev.map((item) =>
            item.id === event.user_id
              ? { ...item, is_online: event.is_online }
              : item
          )
        );
        return;
      }

      if (event.type === "call.outgoing") {
        activeCallIdRef.current = event.call_id;
        roleRef.current = "caller";
        setPeer({ id: event.callee_id, name: event.callee_name });
        setTranslationState(event.translation ?? null);
        setCallPhase("outgoing");
        setNotice(null);
        return;
      }

      if (event.type === "call.incoming") {
        activeCallIdRef.current = event.call_id;
        roleRef.current = "callee";
        setPeer({ id: event.caller_id, name: event.caller_name });
        setTranslationState(event.translation ?? null);
        setCallPhase("incoming");
        setNotice(null);
        return;
      }

      if (event.type === "call.accepted") {
        if (activeCallIdRef.current !== event.call_id) return;
        if (event.translation) {
          setTranslationState(event.translation);
        }
        setCallPhase("connecting");
        setConnectionLabel("Connecting audio…");

        if (roleRef.current === "caller") {
          try {
            await setupWebRTC(event.call_id);
            const offer = await webrtcRef.current.createOffer();
            socketRef.current?.send({
              type: "webrtc.offer",
              call_id: event.call_id,
              data: offer,
            });
          } catch (error) {
            socketRef.current?.send({
              type: "call.end",
              call_id: event.call_id,
            });
            resetCallState(getFriendlyCallMicError(error));
          }
        }
        return;
      }

      if (event.type === "call.translation.state") {
        if (activeCallIdRef.current !== event.call_id) return;
        setTranslationState(event.translation);
        if (!event.translation.enabled) {
          setTranslationError(null);
        }
        return;
      }

      if (event.type === "webrtc.offer") {
        if (activeCallIdRef.current !== event.call_id) return;
        try {
          if (roleRef.current === "callee") {
            await setupWebRTC(event.call_id);
          }
          const answer = await webrtcRef.current.handleOfferAndCreateAnswer(
            event.data
          );
          socketRef.current?.send({
            type: "webrtc.answer",
            call_id: event.call_id,
            data: answer,
          });
        } catch (error) {
          socketRef.current?.send({
            type: "call.end",
            call_id: event.call_id,
          });
          resetCallState(getFriendlyCallMicError(error));
        }
        return;
      }

      if (event.type === "webrtc.answer") {
        if (activeCallIdRef.current !== event.call_id) return;
        await webrtcRef.current.handleAnswer(event.data);
        return;
      }

      if (event.type === "webrtc.ice") {
        if (activeCallIdRef.current !== event.call_id) return;
        try {
          await webrtcRef.current.addIceCandidate(event.data);
        } catch {
          // Ignore late candidates after close.
        }
        return;
      }

      if (event.type === "call.rejected") {
        resetCallState("Call was declined.");
        return;
      }

      if (event.type === "call.cancelled") {
        resetCallState("Caller cancelled the call (missed call).");
        return;
      }

      if (event.type === "call.timeout") {
        resetCallState("No answer — the call timed out.");
        return;
      }

      if (event.type === "call.busy") {
        resetCallState(event.message);
        return;
      }

      if (event.type === "call.unavailable") {
        resetCallState(event.message);
        return;
      }

      if (event.type === "call.ended") {
        resetCallState(
          event.reason === "disconnected"
            ? "The other user disconnected."
            : "Call ended."
        );
        return;
      }

      if (event.type === "error") {
        setNotice(event.message);
      }
    };

    let disposed = false;

    const client = connectCallSocket({
      onOpen: () => {
        if (!disposed) setSocketStatus("online");
      },
      onClose: () => {
        if (disposed) return;
        setSocketStatus("offline");
        if (activeCallIdRef.current) {
          resetCallState("Lost connection to the calling server.");
        }
      },
      onError: () => {
        if (!disposed) setSocketStatus("offline");
      },
      onEvent: (event) => {
        if (!disposed) void handleEvent(event);
      },
    });
    socketRef.current = client;

    return () => {
      disposed = true;
      client.close();
      socketRef.current = null;
      stopMediaTranslation();
      webrtcRef.current.cleanup();
    };
  }, [resetCallState, setupWebRTC, stopMediaTranslation]);

  const handleCallUser = (target: DirectoryUser) => {
    setNotice(null);
    const sent = socketRef.current?.send({
      type: "call.invite",
      callee_id: target.id,
      translation_enabled: startInTranslatedMode,
    });
    if (!sent) {
      setNotice("Calling server is offline. Refresh the page and try again.");
    }
  };

  const handleAcceptCall = () => {
    if (!activeCallIdRef.current) return;
    socketRef.current?.send({
      type: "call.accept",
      call_id: activeCallIdRef.current,
    });
    setCallPhase("connecting");
    setConnectionLabel("Connecting audio…");
  };

  const handleRejectCall = () => {
    if (!activeCallIdRef.current) return;
    socketRef.current?.send({
      type: "call.reject",
      call_id: activeCallIdRef.current,
    });
    resetCallState("Call declined.");
  };

  const handleCancelCall = () => {
    if (!activeCallIdRef.current) return;
    socketRef.current?.send({
      type: "call.cancel",
      call_id: activeCallIdRef.current,
    });
    resetCallState("Call cancelled.");
  };

  const handleEndCall = () => {
    if (!activeCallIdRef.current) return;
    socketRef.current?.send({
      type: "call.end",
      call_id: activeCallIdRef.current,
    });
    resetCallState("Call ended.");
  };

  const handleToggleMute = () => {
    setIsMuted((prev) => {
      const next = !prev;
      webrtcRef.current.setMuted(next);
      return next;
    });
  };

  const handleToggleTranslation = (enabled: boolean) => {
    if (!activeCallIdRef.current) return;
    socketRef.current?.send({
      type: "call.translation.configure",
      call_id: activeCallIdRef.current,
      enabled,
    });
  };

  const handleChangeMyLanguages = (spoken: string, listening: string) => {
    if (!activeCallIdRef.current) return;
    socketRef.current?.send({
      type: "call.translation.configure",
      call_id: activeCallIdRef.current,
      spoken_language: spoken,
      listening_language: listening,
    });
  };

  return (
    <div className="min-h-screen bg-stone-50 text-slate-900">
      <audio ref={remoteAudioRef} autoPlay playsInline className="hidden" />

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
              <Link
                to="/profile"
                className="text-sm font-medium text-slate-600 hover:text-teal-700"
              >
                {user.name}
              </Link>
            )}
            <Link
              to="/profile"
              className="text-sm font-medium text-slate-600 hover:text-slate-900"
            >
              Profile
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

      <main className="mx-auto max-w-4xl px-4 py-8 sm:px-6 sm:py-10">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
              Voice Calls
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              Place a normal voice call or enable live two-way translation.
            </p>
          </div>
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium ${
              socketStatus === "online"
                ? "border-teal-200 bg-teal-50 text-teal-800"
                : "border-stone-300 bg-white text-slate-600"
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full ${
                socketStatus === "online" ? "bg-teal-600" : "bg-stone-400"
              }`}
            />
            {socketStatus === "online"
              ? "Ready for calls"
              : socketStatus === "connecting"
                ? "Connecting…"
                : "Offline"}
          </span>
        </div>

        {notice && (
          <div
            role="status"
            className="mb-6 flex items-center justify-between gap-3 rounded-xl border border-stone-300 bg-white px-4 py-3 text-sm text-slate-800"
          >
            <span>{notice}</span>
            <button
              type="button"
              onClick={() => setNotice(null)}
              className="text-xs font-medium text-slate-500 hover:text-slate-800"
            >
              Dismiss
            </button>
          </div>
        )}

        {callPhase === "outgoing" && peer && (
          <div className="mb-6">
            <OutgoingCallScreen
              calleeName={peer.name}
              statusText={
                translationState?.enabled
                  ? "Calling with live translation…"
                  : "Calling…"
              }
              onCancel={handleCancelCall}
            />
          </div>
        )}

        {(callPhase === "connecting" || callPhase === "active") &&
          peer &&
          user && (
            <div className="mb-6">
              <ActiveCallScreen
                currentUserId={user.id}
                peerId={peer.id}
                peerName={peer.name}
                connectionStatus={connectionLabel}
                durationSeconds={durationSeconds}
                isMuted={isMuted}
                onToggleMute={handleToggleMute}
                onEndCall={handleEndCall}
                languages={languages}
                translationState={translationState}
                translationError={translationError}
                mediaConnected={mediaConnected}
                partialCaption={partialCaption}
                captions={captions}
                onToggleTranslation={handleToggleTranslation}
                onChangeMyLanguages={handleChangeMyLanguages}
                onDismissTranslationError={() => setTranslationError(null)}
              />
            </div>
          )}

        <section className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm sm:p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0 flex-1">
              <UserSearch
                query={query}
                onChange={setQuery}
                isLoading={isSearching}
              />
            </div>

            <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-stone-200 bg-stone-50 px-3 py-2 text-xs font-medium text-slate-700">
              <input
                type="checkbox"
                checked={startInTranslatedMode}
                onChange={(e) => setStartInTranslatedMode(e.target.checked)}
                className="h-3.5 w-3.5 accent-teal-700"
              />
              Start with live translation
            </label>
          </div>

          <UserList
            users={directory}
            isLoading={isSearching}
            callDisabled={callPhase !== "idle" || socketStatus !== "online"}
            onCall={handleCallUser}
          />
        </section>
      </main>

      {callPhase === "incoming" && peer && (
        <IncomingCallModal
          callerName={peer.name}
          onAccept={handleAcceptCall}
          onReject={handleRejectCall}
        />
      )}
    </div>
  );
}

export default CallsPage;
