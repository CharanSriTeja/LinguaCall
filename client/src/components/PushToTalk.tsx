
import { useRef, useState } from "react";

import {
  startMicrophone,
  type MicrophoneController
} from "../audio/microphone";

import { connectVoiceSocket } from "../services/voiceSocket";

function PushToTalk() {
  const wsRef = useRef<WebSocket | null>(null);
  const micRef = useRef<MicrophoneController | null>(null);

  const [connected, setConnected] = useState(false);
  const [recording, setRecording] = useState(false);

  // Connect to FastAPI
  const handleConnect = () => {
    const ws = connectVoiceSocket(
      (message) => {
        if (message.type === "session.ready") {
          setConnected(true);
        }

        if (message.type === "transcript.final") {
          console.log("Transcript:", message);
        }

        if (message.type === "translation.final") {
          console.log("Translation:", message);
        }
      },

      (audioBlob) => {
        const audioUrl = URL.createObjectURL(audioBlob);
        const audio = new Audio(audioUrl);

        audio.onended = () => URL.revokeObjectURL(audioUrl);

        void audio.play().catch(console.error);
      }
    );

    wsRef.current = ws;
  };

  // Start push-to-talk
  const handleStart = async () => {
    const ws = wsRef.current;

    if (!ws || ws.readyState !== WebSocket.OPEN || !connected) {
      console.error("WebSocket session is not ready");
      return;
    }

    ws.send(JSON.stringify({
      type: "utterance_start"
    }));

    try {
      micRef.current = await startMicrophone((chunk) => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(chunk.buffer as ArrayBuffer);
        }
      });

      setRecording(true);
    } catch (error) {
      console.error("Microphone error:", error);
      ws.send(JSON.stringify({ type: "utterance_end" }));
    }
  };

  // Stop push-to-talk
  const handleStop = () => {
    micRef.current?.stop();
    micRef.current = null;

    const ws = wsRef.current;

    if (ws?.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({
        type: "utterance_end"
      }));
    }

    setRecording(false);
  };

  // Disconnect
  const handleDisconnect = () => {
    if (recording) {
      handleStop();
    }

    wsRef.current?.close();
    wsRef.current = null;

    setConnected(false);
  };

  return (
    <div>
      <h2>LinguaCall - Push to Talk</h2>

      <button
        onClick={handleConnect}
        disabled={connected}
      >
        Connect
      </button>

      <button
        onClick={handleStart}
        disabled={!connected || recording}
      >
        Start Recording
      </button>

      <button
        onClick={handleStop}
        disabled={!recording}
      >
        Stop Recording
      </button>

      <button onClick={handleDisconnect}>
        Disconnect
      </button>

      <p>Connection: {connected ? "Connected" : "Disconnected"}</p>
      <p>Recording: {recording ? "Recording" : "Stopped"}</p>
    </div>
  );
}

export default PushToTalk;
