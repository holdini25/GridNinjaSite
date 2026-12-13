import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { createBufferedLoopTransition } from "@/lib/cinematic/loop"

function fixture() {
  let next: VideoFrameRequestCallback | undefined
  const video = {
    currentTime: 9.8, duration: 10, loop: true, playbackRate: 1, seeking: false, paused: false,
    buffered: { length: 1, start: () => 0, end: () => 10 },
    requestVideoFrameCallback: vi.fn((cb: VideoFrameRequestCallback) => { next = cb; return 1 }),
    cancelVideoFrameCallback: vi.fn(() => { next = undefined }),
  }
  const transition = createBufferedLoopTransition(video as unknown as HTMLVideoElement)
  function submit(index: number) {
    const callback = next
    next = undefined
    video.currentTime = index / 30
    callback?.(performance.now(), { mediaTime: video.currentTime, expectedDisplayTime: performance.now() } as VideoFrameCallbackMetadata)
  }
  return { video, transition, submit }
}

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks() })

describe("fully buffered loop transition", () => {
  it("arms once near the boundary and only seeks after the last actual frame", () => {
    const { video, transition, submit } = fixture()
    video.currentTime = 1
    transition.arm()
    expect(video.requestVideoFrameCallback).not.toHaveBeenCalled()
    video.currentTime = 9.8
    transition.arm()
    transition.arm()
    expect(video.requestVideoFrameCallback).toHaveBeenCalledOnce()
    submit(298)
    vi.advanceTimersByTime(33)
    expect(video.currentTime).toBe(298 / 30)
    submit(299)
    vi.advanceTimersByTime(12)
    expect(video.currentTime).toBe(299 / 30)
    vi.advanceTimersByTime(6)
    expect(video.currentTime).toBe(0)
    expect(video.loop).toBe(true)
  })

  it("falls back to native playback with partial buffers or a missing final callback", () => {
    const { video, transition, submit } = fixture()
    video.buffered.end = () => 9.99
    transition.arm()
    expect(video.requestVideoFrameCallback).not.toHaveBeenCalled()
    video.buffered.end = () => 10
    transition.arm()
    submit(298)
    submit(1)
    vi.advanceTimersByTime(100)
    expect(video.currentTime).toBe(1 / 30)
    expect(video.requestVideoFrameCallback).toHaveBeenCalledTimes(2)
  })

  it.each(["paused", "seeking"] as const)("does not override a %s player", key => {
    const { video, transition, submit } = fixture()
    transition.arm()
    submit(299)
    video[key] = true
    vi.advanceTimersByTime(100)
    expect(video.currentTime).toBe(299 / 30)
  })

  it("disposes both phases and never rewinds an already wrapped movie", () => {
    const { video, transition, submit } = fixture()
    transition.arm()
    transition.cancel()
    expect(video.cancelVideoFrameCallback).toHaveBeenCalledOnce()
    transition.arm()
    submit(299)
    transition.cancel()
    expect(vi.getTimerCount()).toBe(0)
    transition.arm()
    submit(299)
    video.currentTime = .03
    vi.advanceTimersByTime(100)
    expect(video.currentTime).toBe(.03)
  })
})
