"use client";

export interface RecordedPronunciationAudio {
  blob: Blob;
  objectUrl: string;
  durationMs: number;
  mimeType: "audio/wav";
  sampleRate: number;
}

export interface RecorderStartCallbacks {
  maxDurationMs?: number;
  onTick?: (elapsedMs: number) => void;
  onAutoStop?: (recording: RecordedPronunciationAudio) => void;
  onError?: (message: string) => void;
}

function downsampleLinear(
  samples: Float32Array,
  inputSampleRate: number,
  targetSampleRate: number
): Float32Array {
  if (inputSampleRate === targetSampleRate || samples.length === 0) {
    return samples;
  }
  const ratio = inputSampleRate / targetSampleRate;
  const outputLength = Math.max(1, Math.round(samples.length / ratio));
  const result = new Float32Array(outputLength);

  for (let i = 0; i < outputLength; i++) {
    const position = i * ratio;
    const low = Math.floor(position);
    const high = Math.min(samples.length - 1, low + 1);
    const weight = position - low;
    result[i] = samples[low] * (1 - weight) + samples[high] * weight;
  }
  return result;
}

export function mergeFloat32Chunks(chunks: Float32Array[]): Float32Array {
  const totalLength = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const merged = new Float32Array(totalLength);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.length;
  }
  return merged;
}

/**
 * Encodes raw mono Float32 PCM audio into a 16-bit mono RIFF/WAVE Blob
 * (default 16kHz), directly compatible with server-side speech assessment APIs
 * without server transcoding dependencies.
 */
export function encodePcmSamplesToWav(
  samples: Float32Array,
  inputSampleRate: number,
  targetSampleRate = 16000
): Blob {
  const resampled = downsampleLinear(samples, inputSampleRate, targetSampleRate);
  const bytesPerSample = 2;
  const dataByteLength = resampled.length * bytesPerSample;
  const buffer = new ArrayBuffer(44 + dataByteLength);
  const view = new DataView(buffer);

  const writeAscii = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) {
      view.setUint8(offset + i, text.charCodeAt(i));
    }
  };

  writeAscii(0, "RIFF");
  view.setUint32(4, 36 + dataByteLength, true);
  writeAscii(8, "WAVE");
  writeAscii(12, "fmt ");
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // AudioFormat = PCM
  view.setUint16(22, 1, true); // NumChannels = 1 (mono)
  view.setUint32(24, targetSampleRate, true);
  view.setUint32(28, targetSampleRate * bytesPerSample, true); // ByteRate
  view.setUint16(32, bytesPerSample, true); // BlockAlign
  view.setUint16(34, 16, true); // BitsPerSample
  writeAscii(36, "data");
  view.setUint32(40, dataByteLength, true);

  let offset = 44;
  for (let i = 0; i < resampled.length; i++) {
    const clamped = Math.max(-1, Math.min(1, resampled[i]));
    const int16 = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
    view.setInt16(offset, Math.round(int16), true);
    offset += 2;
  }

  return new Blob([buffer], { type: "audio/wav" });
}

export function mapRecorderErrorToVietnamese(error: unknown): string {
  const name = error instanceof Error ? error.name : "";
  switch (name) {
    case "NotAllowedError":
    case "PermissionDeniedError":
      return "Bạn chưa cấp quyền sử dụng micro. Vui lòng bật quyền Microphone trong cài đặt trình duyệt rồi thử lại.";
    case "NotFoundError":
    case "DevicesNotFoundError":
      return "Không tìm thấy thiết bị micro. Vui lòng kiểm tra kết nối micro và thử lại.";
    case "NotReadableError":
    case "TrackStartError":
      return "Micro đang được ứng dụng khác sử dụng hoặc không đọc được tín hiệu.";
    case "SecurityError":
      return "Trình duyệt chặn truy cập micro do kết nối không an toàn (cần HTTPS hoặc localhost).";
    default:
      return error instanceof Error && error.message
        ? error.message
        : "Không thể khởi động ghi âm từ micro.";
  }
}

export class PronunciationAudioRecorder {
  private stream: MediaStream | null = null;
  private audioContext: AudioContext | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private processorNode: ScriptProcessorNode | null = null;
  private muteGainNode: GainNode | null = null;
  private chunks: Float32Array[] = [];
  private tickTimer: ReturnType<typeof setInterval> | null = null;
  private maxTimer: ReturnType<typeof setTimeout> | null = null;
  private startedAt = 0;
  private recording = false;
  private activeObjectUrl: string | null = null;
  private onErrorCallback: ((msg: string) => void) | null = null;

  static isSupported(): boolean {
    if (typeof window === "undefined") return false;
    const hasMedia = Boolean(
      typeof navigator !== "undefined" &&
        navigator.mediaDevices &&
        typeof navigator.mediaDevices.getUserMedia === "function"
    );
    const hasAudioCtx = Boolean(
      window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext
    );
    return hasMedia && hasAudioCtx;
  }

  get isRecording(): boolean {
    return this.recording;
  }

  async start(callbacks: RecorderStartCallbacks = {}): Promise<void> {
    if (this.recording) return;
    if (!PronunciationAudioRecorder.isSupported()) {
      throw new Error(
        "Trình duyệt hiện tại không hỗ trợ ghi âm trực tiếp qua Web Audio."
      );
    }

    this.releaseStreamAndContext();
    this.chunks = [];
    this.onErrorCallback = callbacks.onError || null;

    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });
    this.stream = stream;

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext })
        .webkitAudioContext;
    const ctx = new AudioCtx();
    if (ctx.state === "suspended") {
      await ctx.resume();
    }
    this.audioContext = ctx;

    const source = ctx.createMediaStreamSource(stream);
    const processor = ctx.createScriptProcessor(4096, 1, 1);
    const muteGain = ctx.createGain();
    muteGain.gain.value = 0;

    processor.onaudioprocess = (event: AudioProcessingEvent) => {
      if (!this.recording) return;
      const inputData = event.inputBuffer.getChannelData(0);
      this.chunks.push(new Float32Array(inputData));
    };

    source.connect(processor);
    processor.connect(muteGain);
    muteGain.connect(ctx.destination);

    this.sourceNode = source;
    this.processorNode = processor;
    this.muteGainNode = muteGain;

    for (const track of stream.getAudioTracks()) {
      track.onended = () => {
        if (this.recording) {
          this.recording = false;
          this.releaseTimers();
          this.releaseStreamAndContext();
          this.onErrorCallback?.(
            "Kết nối micro bị gián đoạn giữa chừng. Vui lòng thử ghi âm lại."
          );
        }
      };
    }

    this.startedAt = Date.now();
    this.recording = true;

    const maxDurationMs = Math.max(
      1000,
      Math.min(10000, callbacks.maxDurationMs ?? 8000)
    );

    this.tickTimer = setInterval(() => {
      if (!this.recording) return;
      callbacks.onTick?.(Date.now() - this.startedAt);
    }, 100);

    this.maxTimer = setTimeout(() => {
      if (!this.recording) return;
      try {
        const result = this.stop();
        callbacks.onAutoStop?.(result);
      } catch (err: unknown) {
        callbacks.onError?.(mapRecorderErrorToVietnamese(err));
      }
    }, maxDurationMs);
  }

  stop(): RecordedPronunciationAudio {
    const elapsedMs = Math.max(0, Date.now() - this.startedAt);
    const inputSampleRate = this.audioContext?.sampleRate || 44100;
    this.recording = false;
    this.releaseTimers();
    this.releaseStreamAndContext();

    const merged = mergeFloat32Chunks(this.chunks);
    this.chunks = [];

    const wavBlob = encodePcmSamplesToWav(merged, inputSampleRate, 16000);
    this.revokeActiveObjectUrl();
    const objectUrl = URL.createObjectURL(wavBlob);
    this.activeObjectUrl = objectUrl;

    return {
      blob: wavBlob,
      objectUrl,
      durationMs: elapsedMs,
      mimeType: "audio/wav",
      sampleRate: 16000,
    };
  }

  cancel(): void {
    this.recording = false;
    this.chunks = [];
    this.releaseTimers();
    this.releaseStreamAndContext();
    this.revokeActiveObjectUrl();
  }

  dispose(): void {
    this.cancel();
    this.onErrorCallback = null;
  }

  revokeActiveObjectUrl(): void {
    if (this.activeObjectUrl) {
      try {
        URL.revokeObjectURL(this.activeObjectUrl);
      } catch {
        // Ignore
      }
      this.activeObjectUrl = null;
    }
  }

  private releaseTimers(): void {
    if (this.tickTimer) {
      clearInterval(this.tickTimer);
      this.tickTimer = null;
    }
    if (this.maxTimer) {
      clearTimeout(this.maxTimer);
      this.maxTimer = null;
    }
  }

  private releaseStreamAndContext(): void {
    if (this.processorNode) {
      try {
        this.processorNode.onaudioprocess = null;
        this.processorNode.disconnect();
      } catch {
        // Ignore
      }
      this.processorNode = null;
    }
    if (this.sourceNode) {
      try {
        this.sourceNode.disconnect();
      } catch {
        // Ignore
      }
      this.sourceNode = null;
    }
    if (this.muteGainNode) {
      try {
        this.muteGainNode.disconnect();
      } catch {
        // Ignore
      }
      this.muteGainNode = null;
    }
    if (this.stream) {
      try {
        this.stream.getTracks().forEach((track) => {
          track.onended = null;
          track.stop();
        });
      } catch {
        // Ignore
      }
      this.stream = null;
    }
    if (this.audioContext) {
      try {
        if (this.audioContext.state !== "closed") {
          void this.audioContext.close();
        }
      } catch {
        // Ignore
      }
      this.audioContext = null;
    }
  }
}
