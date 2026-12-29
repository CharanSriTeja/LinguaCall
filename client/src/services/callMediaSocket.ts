import type { MediaServerEvent } from "../types/call";

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? "").trim();

function buildMediaWebSocketUrl(callId: string): string {
  if (!API_BASE_URL) {
    const wsProtocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    return `${wsProtocol}//${window.location.host}/ws/calls/${callId}/media`;
  }
  const url = new URL(API_BASE_URL);
  const wsProtocol = url.protocol === "https:" ? "wss:" : "ws:";
  return `${wsProtocol}//${url.host}/ws/calls/${callId}/media`;
}

export interface CallMediaSocketHandlers {
  onOpen?: () => void;
  onClose?: () => void;
  onError?: () => void;
  onEvent: (event: MediaServerEvent) => void;
  onAudioChunk: (chunk: ArrayBuffer) => void;
}

export interface CallMediaSocketClient {
  sendPcmChunk: (chunk: ArrayBuffer) => void;
  close: () => void;
}

export function connectCallMediaSocket(
  callId: string,
  handlers: CallMediaSocketHandlers
): CallMediaSocketClient {
  const ws = new WebSocket(buildMediaWebSocketUrl(callId));
  ws.binaryType = "arraybuffer";

  ws.onopen = () => handlers.onOpen?.();

  ws.onmessage = (event) => {
    if (typeof event.data === "string") {
      try {
        const parsed = JSON.parse(event.data) as MediaServerEvent;
        handlers.onEvent(parsed);
      } catch {
        console.error("Invalid media event received.");
      }
    } else if (event.data instanceof ArrayBuffer) {
      handlers.onAudioChunk(event.data);
    }
  };

  ws.onerror = () => handlers.onError?.();
  ws.onclose = () => handlers.onClose?.();

  return {
    sendPcmChunk: (chunk: ArrayBuffer) => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(chunk);
      }
    },
    close: () => {
      if (
        ws.readyState === WebSocket.OPEN ||
        ws.readyState === WebSocket.CONNECTING
      ) {
        ws.close();
      }
    },
  };
}
