import { Mp3Encoder } from '@breezystack/lamejs'

// Speech-tuned MP3: 16 kHz mono at 32 kbps (~14 MB per hour). MP3 is one
// of the audio formats Gemini accepts directly (Chrome's own recorder
// produces WebM, which it doesn't document), and plays everywhere.
import { SAMPLE_RATE } from './rate'
export { SAMPLE_RATE }
const KBPS = 32
const BLOCK = 1152

export class Mp3Writer {
  private enc = new Mp3Encoder(1, SAMPLE_RATE, KBPS)
  private out: Uint8Array[] = []
  private pending = new Int16Array(0)

  /** Appends mono float samples (-1..1) at SAMPLE_RATE. */
  write(samples: Float32Array) {
    const pcm = new Int16Array(this.pending.length + samples.length)
    pcm.set(this.pending)
    for (let i = 0; i < samples.length; i++) {
      const v = Math.max(-1, Math.min(1, samples[i]))
      pcm[this.pending.length + i] = v < 0 ? v * 0x8000 : v * 0x7fff
    }
    const whole = pcm.length - (pcm.length % BLOCK)
    for (let i = 0; i < whole; i += BLOCK) {
      const out = this.enc.encodeBuffer(pcm.subarray(i, i + BLOCK))
      if (out.length) this.out.push(new Uint8Array(out))
    }
    this.pending = pcm.slice(whole)
  }

  /** The MP3 bytes made since the last drain (the stream so far, in order). */
  drain(): Uint8Array {
    const total = this.out.reduce((n, c) => n + c.length, 0)
    const bytes = new Uint8Array(total)
    let p = 0
    for (const c of this.out) {
      bytes.set(c, p)
      p += c.length
    }
    this.out = []
    return bytes
  }

  /** Encodes what's left and ends the stream; returns the last bytes. */
  end(): Uint8Array {
    if (this.pending.length) {
      const out = this.enc.encodeBuffer(this.pending)
      if (out.length) this.out.push(new Uint8Array(out))
      this.pending = new Int16Array(0)
    }
    const tail = this.enc.flush()
    if (tail.length) this.out.push(new Uint8Array(tail))
    return this.drain()
  }
}

/** Linear-interpolation resample of one channel to SAMPLE_RATE. */
export function resample(input: Float32Array, fromRate: number): Float32Array {
  if (fromRate === SAMPLE_RATE) return input
  const ratio = fromRate / SAMPLE_RATE
  const out = new Float32Array(Math.floor(input.length / ratio))
  for (let i = 0; i < out.length; i++) {
    const x = i * ratio
    const i0 = Math.floor(x)
    const i1 = Math.min(i0 + 1, input.length - 1)
    out[i] = input[i0] + (input[i1] - input[i0]) * (x - i0)
  }
  return out
}
