
import { useRef, useState } from "react";
import {
  startMicrophone,
  type MicrophoneController
} from "../audio/microphone";

function MicrophoneTest() {
  const [isRecording, setIsRecording] = useState(false);

  const micRef = useRef<MicrophoneController | null>(null);

  const handleStart = async () => {
    try {
        micRef.current = await startMicrophone((chunk) => {
            console.log({
                samples: chunk.length,
                bytes: chunk.byteLength,
                sampleRate: 16000
            });
        });
      setIsRecording(true);
    } catch (error) {
      console.error("Microphone error:", error);
    }
  };
  

  const handleStop = () => {
    micRef.current?.stop();
    micRef.current = null;

    setIsRecording(false);
  };

  return (
    <div>
      <h2>Microphone Test</h2>

      <button
        onClick={handleStart}
        disabled={isRecording}
      >
        Start Microphone
      </button>

      <button
        onClick={handleStop}
        disabled={!isRecording}
      >
        Stop Microphone
      </button>

      <p>
        Status: {isRecording ? "Recording" : "Stopped"}
      </p>
    </div>
  );
}

export default MicrophoneTest;
