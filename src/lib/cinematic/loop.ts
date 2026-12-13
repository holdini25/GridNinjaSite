/** Only prime a native loop after the decoder has submitted its last frame.
 * A fully buffered seek can then overlap the second half of that frame.
 * Missing callbacks, slow devices and partial buffers retain native looping. */
export function createBufferedLoopTransition(video: HTMLVideoElement, fps = 30) {
  const frame = 1 / fps
  let callback: number | null = null
  let timer: ReturnType<typeof setTimeout> | null = null
  const eligible = () => {
    const ranges = video.buffered
    return video.loop && !video.seeking && !video.paused && video.playbackRate === 1 &&
      document.visibilityState === "visible" && ranges.length === 1 && ranges.start(0) === 0 && ranges.end(0) >= video.duration
  }

  const advance = (_: number, metadata: VideoFrameCallbackMetadata) => {
    callback = null
    if (!eligible() || metadata.mediaTime < video.duration - .5) return
    if (metadata.mediaTime < video.duration - frame - 1e-6) {
      callback = video.requestVideoFrameCallback(advance)
      return
    }
    timer = setTimeout(() => {
      timer = null
      if (eligible() && video.currentTime >= video.duration - frame && video.currentTime < video.duration) video.currentTime = 0
    }, Math.max(0, metadata.expectedDisplayTime + 500 * frame - performance.now()))
  }

  return {
    arm() {
      if (typeof video.requestVideoFrameCallback !== "function" || callback !== null || timer !== null) return
      if (video.duration - video.currentTime <= .4 && eligible()) callback = video.requestVideoFrameCallback(advance)
    },
    cancel() {
      if (callback !== null) video.cancelVideoFrameCallback?.(callback)
      if (timer !== null) clearTimeout(timer)
      callback = null
      timer = null
    },
  }
}
