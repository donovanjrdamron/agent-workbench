import { coalesce, duration, layout, locate, type Clip, type MediaInfo } from '../../shared/timeline'
// Source time, independent of zoom and cuts. Both channels share one envelope.
export const peakRate = 1000
export function peaksOf(buffer: AudioBuffer) {
  const peaks = new Float32Array(Math.ceil(buffer.length * peakRate / buffer.sampleRate))
  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    const samples = buffer.getChannelData(ch)
    let i = 0
    for (let k = 0; k < peaks.length; k++) {
      const end = Math.min(samples.length, Math.ceil((k + 1) * buffer.sampleRate / peakRate))
      let peak = peaks[k]
      while (i < end) peak = Math.max(peak, Math.abs(samples[i++]))
      peaks[k] = peak
    }
  }
  return peaks
}

// One bar covers only its own time window, ending at the clip boundary.
export function peakBetween(peaks: Float32Array, start: number, end: number) {
  const limit = Math.min(peaks.length, Math.ceil(end * peakRate))
  let peak = 0
  for (let i = Math.max(0, Math.floor(start * peakRate)); i < limit; i++) peak = Math.max(peak, peaks[i])
  return peak
}

// The audio clock runs continuously across cuts. The silent proxy follows source time.
export class Transport {
  ctx = new AudioContext({ sampleRate: 48000 })
  output = this.ctx.createGain()
  buffer?: AudioBuffer
  nodes: AudioBufferSourceNode[] = []
  raf = 0
  generation = 0
  constructor(
    public video: HTMLVideoElement,
    public info: MediaInfo,
  ) {
    this.output.connect(this.ctx.destination)
  }
  stop() {
    this.generation++
    cancelAnimationFrame(this.raf)
    this.raf = 0
    for (const n of this.nodes) {
      n.stop()
      n.disconnect()
    }
    this.nodes = []
    this.video.pause()
  }
  seek(frame: number) {
    this.video.currentTime = (Math.max(0, frame) + 0.2) / this.info.fps
  }
  async play(clips: Clip[], start: number, tick: (frame: number, ended: boolean) => void) {
    this.stop()
    const gen = this.generation
    await this.ctx.resume()
    if (gen !== this.generation) return
    const fps = this.info.fps,
      total = duration(clips)
    const origin = this.ctx.currentTime + 0.035
    for (const c of layout(coalesce(clips))) {
      if (!this.buffer || c.to <= start) continue
      const first = Math.max(c.from, start)
      const node = this.ctx.createBufferSource()
      node.buffer = this.buffer
      node.connect(this.output)
      node.start(origin + (first - start) / fps, (c.start + first - c.from) / fps, (c.to - first) / fps)
      this.nodes.push(node)
    }
    let last = -1,
      offset = -1
    const run = () => {
      if (gen !== this.generation) return
      const f = start + Math.max(0, this.ctx.currentTime - origin) * fps
      if (f >= total) {
        this.stop()
        this.seek(clips.at(-1)!.end - 1)
        tick(total, true)
        return
      }
      const frame = Math.floor(f),
        c = locate(clips, frame),
        delta = c.start - c.from
      const time = (f + delta) / fps
      if (offset !== delta || (!this.video.seeking && Math.abs(this.video.currentTime - time) > 0.085)) {
        this.video.currentTime = time
        offset = delta
      }
      if (this.video.paused) void this.video.play().catch(() => {})
      if (frame !== last) {
        tick(frame, false)
        last = frame
      }
      this.raf = requestAnimationFrame(run)
    }
    run()
  }
  destroy() {
    this.stop()
    void this.ctx.close()
  }
}
