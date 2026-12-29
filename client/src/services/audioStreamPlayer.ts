/**
 * Low-latency ordered MP3 chunk playback for live translated calls.
 *
 * Uses MediaSource Extensions (MSE) when available so audio begins playing on
 * the very first arriving chunk instead of waiting for the complete MP3.
 * Falls back cleanly to ordered Blob playback on browsers without MP3 MSE.
 */

export interface PlaybackTiming {
  utteranceId: string;
  mode: "mse-streaming" | "blob-fallback";
  firstChunkToPlayMs: number;
}

interface QueuedUtterance {
  utteranceId: string;
  chunks: ArrayBuffer[];
  ended: boolean;
  firstChunkAt: number;
}

const MAX_QUEUED_UTTERANCES = 4;

export class StreamingAudioPlayer {
  private readonly onPlaybackTiming?: (timing: PlaybackTiming) => void;
  private readonly mseSupported: boolean;

  private queue: QueuedUtterance[] = [];
  private current: QueuedUtterance | null = null;
  private audio: HTMLAudioElement | null = null;
  private objectUrl: string | null = null;
  private mediaSource: MediaSource | null = null;
  private sourceBuffer: SourceBuffer | null = null;
  private appendQueue: ArrayBuffer[] = [];
  private playedLoggedForId: string | null = null;
  private activeUtteranceForIncoming: QueuedUtterance | null = null;

  constructor(onPlaybackTiming?: (timing: PlaybackTiming) => void) {
    this.onPlaybackTiming = onPlaybackTiming;
    this.mseSupported =
      typeof window !== "undefined" &&
      "MediaSource" in window &&
      typeof MediaSource.isTypeSupported === "function" &&
      MediaSource.isTypeSupported("audio/mpeg");
  }

  startUtterance(utteranceId: string): void {
    const entry: QueuedUtterance = {
      utteranceId,
      chunks: [],
      ended: false,
      firstChunkAt: performance.now(),
    };
    this.activeUtteranceForIncoming = entry;

    // If nothing is playing right now and MSE is available, start immediately.
    if (!this.current) {
      this.current = entry;
      this.beginPlayback(entry);
      return;
    }

    // Bound queue to avoid stale audio pileup during rapid speech.
    if (this.queue.length >= MAX_QUEUED_UTTERANCES) {
      this.queue.shift();
    }
    this.queue.push(entry);
  }

  pushChunk(chunk: ArrayBuffer): void {
    if (chunk.byteLength === 0) return;

    const target = this.activeUtteranceForIncoming ?? this.current;
    if (!target) {
      // Single-chunk fallback if server sent bytes without audio.start.
      this.startUtterance(`anon-${Date.now()}`);
      this.pushChunk(chunk);
      this.endUtterance();
      return;
    }

    if (target === this.current && this.mediaSource && this.sourceBuffer) {
      this.appendQueue.push(chunk);
      this.flushAppendQueue();
    } else {
      target.chunks.push(chunk);
    }
  }

  endUtterance(): void {
    const target = this.activeUtteranceForIncoming;
    this.activeUtteranceForIncoming = null;
    if (!target) return;
    target.ended = true;

    if (target === this.current) {
      if (this.mediaSource && this.sourceBuffer) {
        this.flushAppendQueue();
      } else if (!this.audio) {
        // Blob fallback waits for full utterance bytes before starting.
        this.playWithBlob(target);
      }
    }
  }

  private beginPlayback(entry: QueuedUtterance): void {
    this.cleanupCurrentAudioOnly();
    this.playedLoggedForId = null;

    if (this.mseSupported) {
      this.playWithMse(entry);
    } else if (entry.ended) {
      this.playWithBlob(entry);
    }
  }

  private playWithMse(entry: QueuedUtterance): void {
    const mediaSource = new MediaSource();
    const objectUrl = URL.createObjectURL(mediaSource);
    const audio = new Audio(objectUrl);

    this.mediaSource = mediaSource;
    this.objectUrl = objectUrl;
    this.audio = audio;
    this.appendQueue = entry.chunks.splice(0);

    audio.onplaying = () => {
      if (this.playedLoggedForId !== entry.utteranceId) {
        this.playedLoggedForId = entry.utteranceId;
        this.onPlaybackTiming?.({
          utteranceId: entry.utteranceId,
          mode: "mse-streaming",
          firstChunkToPlayMs: Math.round(
            performance.now() - entry.firstChunkAt
          ),
        });
      }
    };

    const advance = () => this.finishCurrentAndAdvance();
    audio.onended = advance;
    audio.onerror = advance;

    mediaSource.addEventListener("sourceopen", () => {
      if (this.mediaSource !== mediaSource) return;
      try {
        const sb = mediaSource.addSourceBuffer("audio/mpeg");
        this.sourceBuffer = sb;
        sb.addEventListener("updateend", () => this.flushAppendQueue());
        this.flushAppendQueue();
      } catch {
        // Fallback to blob playback if SourceBuffer setup fails.
        this.cleanupCurrentAudioOnly();
        if (entry.ended) {
          this.playWithBlob(entry);
        }
      }
    });

    void audio.play().catch(() => {
      // Autoplay may wait until buffer has data; safe to ignore initial reject.
    });
  }

  private flushAppendQueue(): void {
    const sb = this.sourceBuffer;
    const ms = this.mediaSource;
    const entry = this.current;
    if (!sb || !ms || !entry || sb.updating || ms.readyState !== "open") {
      return;
    }

    const nextChunk = this.appendQueue.shift();
    if (nextChunk) {
      try {
        sb.appendBuffer(nextChunk);
        if (this.audio && this.audio.paused) {
          void this.audio.play().catch(() => {});
        }
      } catch {
        this.finishCurrentAndAdvance();
      }
      return;
    }

    if (entry.ended && this.appendQueue.length === 0) {
      try {
        ms.endOfStream();
      } catch {
        // Ignore if already ended.
      }
    }
  }

  private playWithBlob(entry: QueuedUtterance): void {
    if (entry.chunks.length === 0) {
      this.finishCurrentAndAdvance();
      return;
    }
    const blob = new Blob(entry.chunks, { type: "audio/mpeg" });
    const objectUrl = URL.createObjectURL(blob);
    const audio = new Audio(objectUrl);

    this.objectUrl = objectUrl;
    this.audio = audio;

    audio.onplaying = () => {
      if (this.playedLoggedForId !== entry.utteranceId) {
        this.playedLoggedForId = entry.utteranceId;
        this.onPlaybackTiming?.({
          utteranceId: entry.utteranceId,
          mode: "blob-fallback",
          firstChunkToPlayMs: Math.round(
            performance.now() - entry.firstChunkAt
          ),
        });
      }
    };

    const advance = () => this.finishCurrentAndAdvance();
    audio.onended = advance;
    audio.onerror = advance;
    void audio.play().catch(advance);
  }

  private finishCurrentAndAdvance(): void {
    this.cleanupCurrentAudioOnly();
    this.current = this.queue.shift() ?? null;
    if (this.current) {
      this.beginPlayback(this.current);
    }
  }

  private cleanupCurrentAudioOnly(): void {
    if (this.audio) {
      this.audio.onplaying = null;
      this.audio.onended = null;
      this.audio.onerror = null;
      this.audio.pause();
      this.audio.src = "";
      this.audio = null;
    }
    this.sourceBuffer = null;
    this.mediaSource = null;
    this.appendQueue = [];
    if (this.objectUrl) {
      URL.revokeObjectURL(this.objectUrl);
      this.objectUrl = null;
    }
  }

  stop(): void {
    this.queue = [];
    this.current = null;
    this.activeUtteranceForIncoming = null;
    this.playedLoggedForId = null;
    this.cleanupCurrentAudioOnly();
  }
}
