/** Sarvam's instant speech-to-text accepts up to 30 seconds, so stay under it. */
export const MAX_CHUNK_SECONDS = 28;

const SEARCH_SECONDS = 6;
const WINDOW_SECONDS = 0.2;

/**
 * Cuts long audio into pieces short enough for one request. Each cut lands on
 * the quietest moment near the limit, so words are less likely to be split.
 */
export function splitAtPauses(
  samples: Float32Array,
  sampleRate: number,
  maxSeconds = MAX_CHUNK_SECONDS,
): Float32Array[] {
  const maxLength = Math.floor(maxSeconds * sampleRate);
  const search = Math.min(Math.floor(SEARCH_SECONDS * sampleRate), Math.floor(maxLength / 2));
  const window = Math.max(1, Math.floor(WINDOW_SECONDS * sampleRate));
  const chunks: Float32Array[] = [];
  let start = 0;

  while (samples.length - start > maxLength) {
    const limit = start + maxLength;
    let cut = limit;
    let quietest = Infinity;

    for (let from = limit - search; from + window <= limit; from += Math.max(1, window >> 1)) {
      let energy = 0;
      for (let i = from; i < from + window; i++) energy += samples[i] * samples[i];
      if (energy < quietest) {
        quietest = energy;
        cut = from + (window >> 1);
      }
    }

    chunks.push(samples.subarray(start, cut));
    start = cut;
  }

  if (start < samples.length) chunks.push(samples.subarray(start));
  return chunks;
}

/** Encodes mono samples as a 16-bit WAV file. */
export function encodeWav(samples: Float32Array, sampleRate: number): Blob {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);
  const text = (offset: number, value: string) => {
    for (let i = 0; i < value.length; i++) view.setUint8(offset + i, value.charCodeAt(i));
  };

  text(0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  text(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, "data");
  view.setUint32(40, samples.length * 2, true);

  for (let i = 0; i < samples.length; i++) {
    const value = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(44 + i * 2, value < 0 ? value * 0x8000 : value * 0x7fff, true);
  }

  return new Blob([buffer], { type: "audio/wav" });
}
