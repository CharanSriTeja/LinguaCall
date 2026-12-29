
import { useRef, useState } from "react";
import { startMicrophone, type MicrophoneController } from "../audio/microphone";
import { connectVoiceSocket } from "../services/voiceSocket";

function LiveVoiceTest() {
  const wsRef = useRef<WebSocket | null>(null);
  const micRef = useRef<MicrophoneController | null>(null);

  const [connected, setConnected] = useState(false);
  const [recording, setRecording] = useState(false);

  const start = () => {
    const ws = connectVoiceSocket(
      async (message) => {
        if (message.type === "session.ready") {
          setConnected(true);
          console.log("Voice session ready");
        }

        if (message.type === "transcript.final") {
          console.log("Transcript:", message);
        }

        if (message.type === "translation.final") {
          console.log("Translation:", message);
        }

        if (message.type === "audio.end") {
          console.log("Translated audio received");
        }
      },
      (audioBlob) => {
        const audioUrl = URL.createObjectURL(audioBlob);
        const audio = new Audio(audioUrl);

        audio.onended = () => URL.revokeObjectURL(audioUrl);

        void audio.play();
      }
    );

    wsRef.current = ws;
  };

  const startRecording = async () => {
    const ws = wsRef.current;

    if (!ws || ws.readyState !== WebSocket.OPEN || !connected) {
      console.error("WebSocket session is not ready");
      return;
    }

    ws.send(JSON.stringify({
      type: "utterance_start"
    }));

    const mic = await startMicrophone((pcmChunk) => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(pcmChunk.buffer as ArrayBuffer);
      }
    });

    micRef.current = mic;
    setRecording(true);
  };

  const stopRecording = () => {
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

  const disconnect = () => {
    if (recording) {
      stopRecording();
    }

    wsRef.current?.close();
    wsRef.current = null;

    setConnected(false);
  };

  return (
    <div>
      <h2>LinguaCall - Live Voice Test</h2>

      <button onClick={start} disabled={connected}>
        Connect
      </button>

      <button
        onClick={startRecording}
        disabled={!connected || recording}
      >
        Start Recording
      </button>

      <button onClick={stopRecording} disabled={!recording}>
        Stop Recording
      </button>

      <button onClick={disconnect}>
        Disconnect
      </button>

      <p>Connection: {connected ? "Connected" : "Disconnected"}</p>
      <p>Recording: {recording ? "Yes" : "No"}</p>
    </div>
  );
}

export default LiveVoiceTest;
