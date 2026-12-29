import type { ClientSignalEvent, ServerSignalEvent } from "../types/call";

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? "").trim();

function buildCallWebSocketUrl(): string {
  if (!API_BASE_URL) {
    const wsProtocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    return `${wsProtocol}//${window.location.host}/ws/calls`;
  }
  const url = new URL(API_BASE_URL);
  const wsProtocol = url.protocol === "https:" ? "wss:" : "ws:";
  return `${wsProtocol}//${url.host}/ws/calls`;
}

export interface CallSocketHandlers {
  onOpen?: () => void;
  onClose?: (event: CloseEvent) => void;
  onError?: (event: Event) => void;
  onEvent: (event: ServerSignalEvent) => void;
}

export interface CallSocketClient {
  send: (event: ClientSignalEvent) => boolean;
  close: () => void;
}

/**
 * Connect to the authenticated signaling WebSocket (/ws/calls).
 * Authentication uses the HttpOnly access_token cookie — no JWT in the URL.
 */
export function connectCallSocket(
  handlers: CallSocketHandlers
): CallSocketClient {
  const ws = new WebSocket(buildCallWebSocketUrl());

  ws.onopen = () => handlers.onOpen?.();

  ws.onmessage = (messageEvent: MessageEvent<string>) => {
    try {
      const parsed = JSON.parse(messageEvent.data) as ServerSignalEvent;
      handlers.onEvent(parsed);
    } catch {
      console.error("Invalid signaling message received.");
    }
  };

  ws.onerror = (errorEvent) => handlers.onError?.(errorEvent);
  ws.onclose = (closeEvent) => handlers.onClose?.(closeEvent);

  return {
    send: (event: ClientSignalEvent) => {
      if (ws.readyState !== WebSocket.OPEN) {
        return false;
      }
      ws.send(JSON.stringify(event));
      return true;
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
