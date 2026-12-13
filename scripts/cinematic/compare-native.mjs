/** Diagnostic only. Compare the same local silent H.264 movie with and without
 * an explicitly buffered native seek. Every sample and CDP trace is retained.
 * Run on the pinned Node 22 toolchain with one path per encoder setting. */
import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { mkdir, readFile, realpath, writeFile } from "node:fs/promises"
import { join, resolve } from "node:path"
import { pathToFileURL } from "node:url"
import { gunzipSync } from "node:zlib"
import { chromium } from "@playwright/test"
import { createBufferedLoopTransition } from "../../src/lib/cinematic/loop.ts"
import { observeCinematicLoop } from "./measure-page.mjs"
import { assertCinematicMotion } from "./motion-evidence.mjs"
import { inspectMp4 } from "../../src/lib/cinematic/mp4.mjs"

const sha = bytes => createHash("sha256").update(bytes).digest("hex")
const base = resolve("build/cinematic")
const movies = []
for (const arg of process.argv.slice(2)) {
  const path = await realpath(arg)
  assert(path.startsWith(base + "/") || path.startsWith(resolve("src/content/cinematic-releases") + "/"))
  const bytes = await readFile(path)
  const movie = inspectMp4(bytes)
  assert.equal(movie.frameCount, 300)
  assert.equal(movie.fps, 30)
  assert.equal(movie.durationSeconds, 10)
  movies.push({ path, sha256: sha(bytes), bytes: bytes.length, ...movie })
}
assert(movies.length > 0 && movies.length <= 4)
const out = join(base, "native-comparison-" + Date.now())
await mkdir(out)
const html = join(out, "local.html")
await writeFile(html, '<!doctype html><body style="margin:0;background:black"><video style="width:100%;max-width:680px" muted playsinline loop preload="none"></video></body>')
const launch = { channel: "chrome", headless: true, args: ["--disable-gpu", "--disable-accelerated-video-decode"] }
const browser = await chromium.launch(launch)
const report = { diagnosticOnly: true, movies, launch, chrome: browser.version(), host: process.platform, arch: process.arch,
  source: sha(await readFile("src/lib/cinematic/loop.ts")), attempts: [] }
const save = () => writeFile(join(out, "report.json"), JSON.stringify(report, null, 2))

// CDP selection and submit events do not establish physical display. Keep the
// original native callback samples as the only timing input to the site gate.
function traceTimes(bytes) {
  const events = JSON.parse(gunzipSync(bytes).toString()).traceEvents
  const seek = events.find(event => event.name === "WebMediaPlayerImpl::DoSeek" && event.args?.target === 0)
  if (!seek) return null
  const selected = events.filter(event => event.name === "VideoFrameCompositor::SetCurrentFrame" && Math.abs(event.ts - seek.ts) < 100_000)
  return {
    timerBeforeSeek: events.some(event => event.name === "TimerFire" && event.ts <= seek.ts && event.ts > seek.ts - 1000),
    compositorSelections: selected.map(event => ({
      relativeToSeekMs: (event.ts - seek.ts) / 1000, timestampUs: event.args?.frame?.match(/timestamp:(\d+)/)?.[1] ?? null,
    })),
  }
}

async function capture(cdp, id) {
  await cdp.send("Tracing.start", {
    categories: "media,disabled-by-default-media,cc,viz,devtools.timeline,blink.user_timing",
    transferMode: "ReturnAsStream", streamCompression: "gzip", bufferUsageReportingInterval: 500,
  })
  return async () => {
    const done = new Promise(resolve => cdp.once("Tracing.tracingComplete", resolve))
    await cdp.send("Tracing.end")
    const { stream, dataLossOccurred } = await done
    const parts = []
    try {
      while (true) {
        const { data, base64Encoded, eof } = await cdp.send("IO.read", { handle: stream, size: 256 * 1024 })
        parts.push(Buffer.from(data, base64Encoded ? "base64" : "utf8"))
        if (eof) break
      }
    } finally {
      await cdp.send("IO.close", { handle: stream })
    }
    const bytes = Buffer.concat(parts), file = id + ".trace.json.gz"
    await writeFile(join(out, file), bytes)
    return { file, dataLossOccurred, bytes: bytes.length, sha256: sha(bytes), timing: traceTimes(bytes) }
  }
}

async function observe(run, index, buffered) {
  const movie = movies[index]
  const id = [run, index, buffered ? "buffered" : "native"].join("-")
  const row = { id, run, index, buffered, status: "running" }
  report.attempts.push(row)
  await save()
  const context = await browser.newContext({ viewport: movie.width === 768 ? { width: 390, height: 844 } : { width: 1440, height: 1100 } })
  try {
    const page = await context.newPage()
    const cdp = await context.newCDPSession(page)
    await page.goto(pathToFileURL(html).href)
    const video = page.locator("video")
    if (buffered) {
      const controller = await video.evaluateHandle(createBufferedLoopTransition)
      await controller.evaluate(control => document.querySelector("video").addEventListener("timeupdate", control.arm))
    }
    await video.evaluate(async (video, src) => {
      video.src = src
      video.muted = true
      await video.play()
      await new Promise(resolve => video.requestVideoFrameCallback(resolve))
    }, pathToFileURL(movie.path).href)
    const motion = video.evaluate(observeCinematicLoop).then(value => ({ value }), error => ({ error: error.message }))
    await page.waitForFunction(() => document.querySelector("video").currentTime > 9, null, { timeout: 15000, polling: 50 })
    const endTrace = await capture(cdp, id)
    const { value, error } = await motion
    row.trace = await endTrace()
    if (error) throw new Error(error)
    await writeFile(join(out, id + ".json"), JSON.stringify(value, null, 2))
    row.motion = { dropped: value.droppedFrames, callbacks: value.presentedCallbacks, callbackMaxMs: value.callbackMaxMs,
      wallSeconds: value.elapsedSeconds, seeks: value.waitingEpisodes, boundaries: value.loopBoundaries }
    row.validation = assertCinematicMotion(value)
    assert(!row.trace.dataLossOccurred && row.trace.timing, "Missing full compositor trace")
    row.status = "pass"
  } catch (error) {
    row.error = error.message
    row.status = "fail"
    process.exitCode = 1
  } finally {
    await context.close()
    await save()
    console.log(id, row.status, row.motion?.boundaries.map(boundary => boundary.expectedDisplayGapMs), row.error ?? "")
  }
}

console.log(out)
try {
  for (let run = 1; run <= 5; run++) {
    for (let i = 0; i < movies.length; i++) {
      const index = (i + run - 1) % movies.length
      for (const buffered of run % 2 ? [false, true] : [true, false]) await observe(run, index, buffered)
    }
  }
} finally {
  await browser.close()
  await save()
}
