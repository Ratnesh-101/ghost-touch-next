/**
 * 16 kHz mono 16-bit PCM WAV encoder for voice fallback recording.
 *
 * Lives in drivers/ so core/ stays free of browser AudioBuffer/Blob APIs.
 */

export const WAV_TARGET_SAMPLE_RATE = 16_000;

export interface AudioBufferLike {
  readonly sampleRate: number;
  readonly numberOfChannels: number;
  readonly length: number;
  getChannelData(channel: number): Float32Array;
}

/** Mixes multi-channel PCM samples down to a single mono channel. */
export function mixToMono(channels: readonly Float32Array[]): Float32Array {
  if (channels.length === 0) return new Float32Array(0);
  if (channels.length === 1) return channels[0]!;
  const len = channels[0]!.length;
  const out = new Float32Array(len);
  const scale = 1 / channels.length;
  for (let i = 0; i < len; i++) {
    let sum = 0;
    for (let c = 0; c < channels.length; c++) {
      sum += channels[c]![i] ?? 0;
    }
    out[i] = sum * scale;
  }
  return out;
}

/** Linearly resamples mono PCM samples from `sourceRate` to `targetRate`. */
export function resampleLinear(
  samples: Float32Array,
  sourceRate: number,
  targetRate: number = WAV_TARGET_SAMPLE_RATE,
): Float32Array {
  if (samples.length === 0 || sourceRate <= 0 || sourceRate === targetRate) {
    return samples;
  }
  const outLength = Math.max(1, Math.round((samples.length * targetRate) / sourceRate));
  const out = new Float32Array(outLength);
  const ratio = sourceRate / targetRate;
  for (let i = 0; i < outLength; i++) {
    const srcPos = i * ratio;
    const idx = Math.floor(srcPos);
    const frac = srcPos - idx;
    const s0 = samples[idx] ?? 0;
    const s1 = samples[Math.min(idx + 1, samples.length - 1)] ?? s0;
    out[i] = s0 + (s1 - s0) * frac;
  }
  return out;
}

/** Encodes mono PCM samples as a 16 kHz, 16-bit, mono RIFF/WAVE ArrayBuffer. */
export function encodeWav16kMono(
  samples: Float32Array,
  sourceRate: number = WAV_TARGET_SAMPLE_RATE,
): ArrayBuffer {
  const mono16k = resampleLinear(samples, sourceRate, WAV_TARGET_SAMPLE_RATE);
  const dataBytes = mono16k.length * 2;
  const buffer = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buffer);

  writeAscii(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  writeAscii(view, 8, 'WAVE');
  writeAscii(view, 12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, WAV_TARGET_SAMPLE_RATE, true);
  view.setUint32(28, WAV_TARGET_SAMPLE_RATE * 2, true); // byte rate
  view.setUint16(32, 2, true); // block align
  view.setUint16(34, 16, true); // bits per sample
  writeAscii(view, 36, 'data');
  view.setUint32(40, dataBytes, true);

  let offset = 44;
  for (let i = 0; i < mono16k.length; i++) {
    const clamped = Math.max(-1, Math.min(1, mono16k[i]!));
    const int16 = clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff);
    view.setInt16(offset, int16, true);
    offset += 2;
  }

  return buffer;
}

function writeAscii(view: DataView, offset: number, text: string): void {
  for (let i = 0; i < text.length; i++) {
    view.setUint8(offset + i, text.charCodeAt(i));
  }
}

/** Decodes an arbitrary recorded audio Blob and re-encodes it as 16 kHz mono WAV. */
export async function blobToWav16kMono(
  blob: Blob,
  decodeAudio: (data: ArrayBuffer) => Promise<AudioBufferLike>,
): Promise<Blob> {
  const rawBuffer = await blob.arrayBuffer();
  const decoded = await decodeAudio(rawBuffer);
  const channels: Float32Array[] = [];
  for (let c = 0; c < decoded.numberOfChannels; c++) {
    channels.push(decoded.getChannelData(c));
  }
  const mono = mixToMono(channels);
  const wavBuffer = encodeWav16kMono(mono, decoded.sampleRate);
  return new Blob([wavBuffer], { type: 'audio/wav' });
}
