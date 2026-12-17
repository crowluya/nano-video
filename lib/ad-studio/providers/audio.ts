import { MPEGDecoder } from "mpg123-decoder";

// Keep decoding bounded even for compressed inputs with very low bitrates.
// The studio requests mono 24 kHz speech and ships mono 24 kHz loops.
export const RATE = 24000;
export async function decodeMp3(data: Buffer, maxSeconds = 300) {
  const decoder = new MPEGDecoder();
  await decoder.ready;
  try {
    const parts: Float32Array[] = [];
    let samples = 0,
      rate = 0;
    for (let i = 0; i < data.length; i += 16384) {
      const chunk = decoder.decode(data.subarray(i, i + 16384));
      if (chunk.errors.length) throw new Error("Corrupt MP3");
      if (!chunk.samplesDecoded) continue;
      if (!chunk.sampleRate || (rate && rate !== chunk.sampleRate))
        throw new Error("Invalid MP3 rate");
      rate = chunk.sampleRate;
      samples += chunk.samplesDecoded;
      if (samples > rate * maxSeconds) throw new Error("MP3 too long");
      parts.push(chunk.channelData[0]);
    }
    if (!samples) throw new Error("Empty MP3");
    const pcm = new Float32Array(samples);
    let offset = 0;
    for (const part of parts) {
      pcm.set(part, offset);
      offset += part.length;
    }
    return { pcm, rate, durationMs: Math.round((1000 * samples) / rate) };
  } finally {
    decoder.free();
  }
}

// Fal's audio keyframe duration does not trim an overlong source. Render
// a single continuous PCM track so a line can never leak into the next shot.
export function wave(samples: Float32Array) {
  const bytes = samples.length * 2;
  const out = Buffer.alloc(44 + bytes);
  out.write("RIFF", 0);
  out.writeUInt32LE(bytes + 36, 4);
  out.write("WAVEfmt ", 8);
  out.writeUInt32LE(16, 16);
  out.writeUInt16LE(1, 20);
  out.writeUInt16LE(1, 22);
  out.writeUInt32LE(RATE, 24);
  out.writeUInt32LE(RATE * 2, 28);
  out.writeUInt16LE(2, 32);
  out.writeUInt16LE(16, 34);
  out.write("data", 36);
  out.writeUInt32LE(bytes, 40);
  for (let i = 0; i < samples.length; i++) {
    const gain = Math.min(1, (samples.length - i) / RATE);
    const level = Math.max(-0.97, Math.min(0.97, samples[i] * gain));
    out.writeInt16LE(Math.round(level * 32767), 44 + 2 * i);
  }
  return out;
}
