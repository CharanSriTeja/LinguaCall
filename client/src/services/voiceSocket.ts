export interface VoiceSocketOptions {
  sourceLanguageCode?: string;
  targetLanguageCode?: string;
  onError?: (error: Event) => void;
  onClose?: (event: CloseEvent) => void;
}

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? "").trim();

function buildVoiceWebSocketUrl(): string {
  if (!API_BASE_URL) {
    const wsProtocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    return `${wsProtocol}//${window.location.host}/ws/voice/translate`;
  }
  const url = new URL(API_BASE_URL);
  const wsProtocol = url.protocol === "https:" ? "wss:" : "ws:";
  return `${wsProtocol}//${url.host}/ws/voice/translate`;
}

export function connectVoiceSocket(
  onMessage: (message: any) => void,
  onAudio: (audio: Blob) => void,
  options: VoiceSocketOptions = {}
): WebSocket {
  const {
    sourceLanguageCode = "te-IN",
    targetLanguageCode = "hi-IN",
    onError,
    onClose,
  } = options;

  const ws = new WebSocket(buildVoiceWebSocketUrl());

  ws.binaryType = "arraybuffer";

  ws.onopen = () => {
    console.log("Connected to FastAPI");

    ws.send(
      JSON.stringify({
        type: "start",
        source_language_code: sourceLanguageCode,
        target_language_code: targetLanguageCode,
      })
    );
  };

  ws.onmessage = (event) => {
    if (typeof event.data === "string") {
      const message = JSON.parse(event.data);

      console.log("Backend:", message);

      onMessage(message);
    } else {
      const audioBlob = new Blob([event.data], { type: "audio/mpeg" });

      onAudio(audioBlob);
    }
  };

  ws.onerror = (error) => {
    console.error("WebSocket error:", error);
    onError?.(error);
  };

  ws.onclose = (event) => {
    console.log("WebSocket disconnected");
    onClose?.(event);
  };

  return ws;
}
