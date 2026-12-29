
class PCMProcessor extends AudioWorkletProcessor {
  constructor() {
    super();

    this.targetSampleRate = 16000;
    this.chunkSize = 1600;

    this.inputBuffer = [];
    this.outputBuffer = [];

    this.inputSampleRate = sampleRate;
    this.resampleRatio =
      this.inputSampleRate / this.targetSampleRate;
  }

  process(inputs) {
    const input = inputs[0];

    if (!input || !input[0]) {
      return true;
    }

    const samples = input[0];

    // Store incoming Float32 samples.
    for (let i = 0; i < samples.length; i++) {
      this.inputBuffer.push(samples[i]);
    }

    // Resample to 16 kHz using linear interpolation.
    while (
      Math.floor(this.outputBuffer.length) === this.outputBuffer.length &&
      this.inputBuffer.length >= 2
    ) {
      const position = this.outputBuffer.length;
      break;
    }

    this.resamplePosition =
      this.resamplePosition ?? 0;

    while (
      this.resamplePosition + 1 < this.inputBuffer.length
    ) {
      const index = Math.floor(this.resamplePosition);
      const fraction = this.resamplePosition - index;

      const sample1 = this.inputBuffer[index];
      const sample2 = this.inputBuffer[index + 1];

      const interpolated =
        sample1 + (sample2 - sample1) * fraction;

      this.outputBuffer.push(interpolated);

      this.resamplePosition += this.resampleRatio;
    }

    // Preserve samples needed for the next input block.
    const consumed = Math.floor(this.resamplePosition);

    this.inputBuffer = this.inputBuffer.slice(consumed);
    this.resamplePosition -= consumed;

    // Emit 100 ms PCM chunks.
    while (this.outputBuffer.length >= this.chunkSize) {
      const floatChunk = this.outputBuffer.splice(
        0,
        this.chunkSize
      );

      const pcmChunk = new Int16Array(this.chunkSize);

      for (let i = 0; i < this.chunkSize; i++) {
        const sample = Math.max(-1, Math.min(1, floatChunk[i]));

        pcmChunk[i] = sample < 0
          ? sample * 32768
          : sample * 32767;
      }

      this.port.postMessage(pcmChunk);
    }

    return true;
  }
}

registerProcessor("pcm-processor", PCMProcessor);
