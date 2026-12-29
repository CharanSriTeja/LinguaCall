
export interface MicrophoneController {
  stop: () => void;
}

export async function startMicrophone(
  onAudioChunk: (chunk: Int16Array) => void
): Promise<MicrophoneController> {

  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      channelCount: 1,
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true
    }
  });

  const audioContext = new AudioContext();

  await audioContext.audioWorklet.addModule("/pcm-processor.js");

  const microphone = audioContext.createMediaStreamSource(stream);

  const processor = new AudioWorkletNode(
    audioContext,
    "pcm-processor"
  );

  processor.port.onmessage = (event: MessageEvent<Int16Array>) => {
    onAudioChunk(event.data);
  };

  microphone.connect(processor);

  return {
    stop: () => {
      microphone.disconnect();
      processor.disconnect();

      stream.getTracks().forEach(track => track.stop());

      void audioContext.close();
    }
  };
}
