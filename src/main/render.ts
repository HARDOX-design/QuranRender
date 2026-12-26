import { t } from '@shared/i18n'
import { spawn } from 'node:child_process'
import { existsSync, readdirSync, rmSync, statSync } from 'node:fs'
import { createServer, type AddressInfo } from 'node:net'
import { join } from 'node:path'
import type * as Renderer from '@remotion/renderer'
import { app } from 'electron'
import { rangeFrames } from '@shared/exportRange'
import {
  STREAMING_BITRATE,
  STREAMING_BUFSIZE,
  STREAMING_GOP,
  STREAMING_MAXRATE,
  gpuVideoBitrate,
  type GpuEncoderInfo,
  type VideoEncoder
} from '@shared/renderPlan'
import { THUMBNAIL_COMPOSITION_ID, THUMBNAIL_MAX_BYTES, type ThumbnailProps } from '@shared/thumbnail'
import { COMPOSITION_ID, type VideoProps } from '@shared/video'
import { ffmpegPath } from './paths'

/**
 * The video is drawn by Remotion: src/remotion is bundled into a static site, @remotion/renderer opens it in Chrome
 * Headless Shell and captures every frame. The preview Player runs the same composition with the same props.
 * Loaded lazily: a broken native compositor must only break export, never app start.
 */
const loadRenderer = (): Promise<typeof Renderer> => import('@remotion/renderer')

interface RenderAssets {
  serveUrl: string
  /** Undefined in development, where Remotion finds the browser it downloaded into node_modules itself. */
  browserExecutable?: string
  /** Undefined in development. Installed, the binaries must come from the unpacked asar: Remotion chmods them. */
  binariesDirectory?: string
}

function newestMtime(path: string): number {
  if (!existsSync(path)) return 0
  const st = statSync(path)
  if (!st.isDirectory()) return st.mtimeMs
  return readdirSync(path).reduce((m, name) => Math.max(m, newestMtime(join(path, name))), st.mtimeMs)
}

/** Chrome Headless Shell sits a few folders deep (platform / versioned folder) under the shipped `remotion/chrome`. */
function findChrome(dir: string, depth = 0): string | null {
  if (depth > 4 || !existsSync(dir)) return null
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    if (/^chrome-headless-shell(\.exe)?$/.test(name) && statSync(full).isFile()) return full
    if (statSync(full).isDirectory()) {
      const hit = findChrome(full, depth + 1)
      if (hit) return hit
    }
  }
  return null
}

/** Runs scripts/prepare-remotion.mjs with Electron's own Node, so development needs no separate Node setup. */
function buildBundle(root: string): Promise<void> {
  const { promise, resolve, reject } = Promise.withResolvers<void>()
  const child = spawn(process.execPath, [join(root, 'scripts', 'prepare-remotion.mjs'), '--bundle'], {
    cwd: root,
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
    windowsHide: true
  })
  let log = ''
  child.stdout.on('data', (d: Buffer) => (log += d.toString()))
  child.stderr.on('data', (d: Buffer) => (log += d.toString()))
  child.on('error', reject)
  child.on('close', (code) =>
    code === 0 ? resolve() : reject(new Error(`${t('Gagal menyiapkan mesin render:')}\n${log.trim().split('\n').slice(-6).join('\n')}`))
  )
  return promise
}

async function prepareAssets(): Promise<RenderAssets> {
  if (app.isPackaged) {
    const base = join(process.resourcesPath, 'remotion')
    const browserExecutable = findChrome(join(base, 'chrome'))
    if (!existsSync(join(base, 'bundle', 'index.html')) || !browserExecutable) {
      throw new Error(t('Mesin render tidak ikut terpasang di aplikasi ini. Silakan pasang ulang dari installer terbaru.'))
    }
    const remotionModules = join(process.resourcesPath, 'app.asar.unpacked', 'node_modules', '@remotion')
    const compositor = existsSync(remotionModules) ? readdirSync(remotionModules).find((n) => n.startsWith('compositor-')) : undefined
    if (!compositor) throw new Error(t('Mesin render tidak ikut terpasang di aplikasi ini. Silakan pasang ulang dari installer terbaru.'))
    return { serveUrl: join(base, 'bundle'), browserExecutable, binariesDirectory: join(remotionModules, compositor) }
  }
  const root = app.getAppPath()
  const out = join(root, 'resources-gen', 'remotion-bundle')
  const index = join(out, 'index.html')
  const sources = [join(root, 'src', 'remotion'), join(root, 'src', 'shared')]
  if (!existsSync(index) || newestMtime(index) < Math.max(...sources.map(newestMtime))) await buildBundle(root)
  await (await loadRenderer()).ensureBrowser()
  return { serveUrl: out }
}

let assetsReady: Promise<RenderAssets> | null = null

/** Prepared once per run; a failure is not kept, so fixing the cause and retrying works without a restart. */
function renderAssets(): Promise<RenderAssets> {
  assetsReady ??= prepareAssets().catch((e) => {
    assetsReady = null
    throw e
  })
  return assetsReady
}

/**
 * A port nobody listens on, on IPv4 and IPv6. Remotion only tests IPv4 when it picks its own, so a dev server on [::]:3000
 * looks free to it, and Chrome, opening localhost, then reaches that server instead of Remotion's.
 */
async function freePort(): Promise<number> {
  for (const host of ['::', '127.0.0.1']) {
    const { promise, resolve, reject } = Promise.withResolvers<number>()
    const server = createServer()
    server.once('error', reject)
    server.listen({ port: 0, host }, () => {
      const { port } = server.address() as AddressInfo
      server.close(() => resolve(port))
    })
    try {
      return await promise
    } catch {
      // No IPv6 on this machine: the IPv4 attempt is enough there.
    }
  }
  throw new Error(t('Tidak ada port kosong untuk mesin render.'))
}

/** A composition opened once (Chrome started, props applied) and then drawn from in one or many pieces. */
export interface VideoRender {
  assets: RenderAssets
  inputProps: Record<string, unknown>
  composition: Awaited<ReturnType<Awaited<ReturnType<typeof loadRenderer>>['selectComposition']>>
  totalFrames: number
}

export async function prepareVideo(props: VideoProps): Promise<VideoRender> {
  const assets = await renderAssets()
  const { selectComposition } = await loadRenderer()
  // Remotion's own input-props type is a plain record.
  const inputProps = props as unknown as Record<string, unknown>
  const { serveUrl, browserExecutable, binariesDirectory } = assets
  const selected = await selectComposition({ serveUrl, id: COMPOSITION_ID, inputProps, port: await freePort(), browserExecutable, binariesDirectory, logLevel: 'error' })
  const { width, height, fps, durationMs } = props
  // The props decide the canvas and length, whatever defaults the composition registers.
  const totalFrames = Math.max(1, Math.ceil((durationMs / 1000) * fps))
  return { assets, inputProps, composition: { ...selected, width, height, fps, durationInFrames: totalFrames }, totalFrames }
}

export interface EncodeOptions {
  encoder: VideoEncoder
  streaming: boolean
}

let gpuCache: Promise<GpuEncoderInfo> | null = null

function testEncoder(encoder: string): Promise<boolean> {
  return new Promise((resolve) => {
    const child = spawn(
      ffmpegPath(),
      // VideoToolbox (and several NVENC/QSV drivers) reject tiny dimensions like 64x64 with -12903; use 640x360 yuv420p.
      ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=black:s=640x360:d=0.1', '-pix_fmt', 'yuv420p', '-frames:v', '2', '-c:v', encoder, '-f', 'null', '-'],
      { windowsHide: true }
    )
    const timer = setTimeout(() => {
      child.kill('SIGKILL')
      resolve(false)
    }, 5000)
    child.on('error', () => {
      clearTimeout(timer)
      resolve(false)
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      resolve(code === 0)
    })
  })
}

/** Real 1-frame hardware encoder probe, cached for the app session. */
export function detectGpuEncoder(): Promise<GpuEncoderInfo> {
  gpuCache ??= (async (): Promise<GpuEncoderInfo> => {
    const candidates: { encoder: string; label: string }[] =
      process.platform === 'darwin'
        ? [{ encoder: 'h264_videotoolbox', label: 'GPU (VideoToolbox)' }]
        : process.platform === 'win32'
          ? [
              { encoder: 'h264_nvenc', label: 'GPU (NVENC)' },
              { encoder: 'h264_qsv', label: 'GPU (Intel QSV)' },
              { encoder: 'h264_amf', label: 'GPU (AMD AMF)' }
            ]
          : [{ encoder: 'h264_nvenc', label: 'GPU (NVENC)' }]
    for (const c of candidates) {
      if (await testEncoder(c.encoder)) return { available: true, encoder: c.encoder, label: c.label }
    }
    return { available: false, encoder: null, label: 'CPU (x264)' }
  })()
  return gpuCache
}

function insertBeforeOutput(args: string[], extra: string[]): string[] {
  if (args.length === 0) return extra
  const copy = [...args]
  copy.splice(copy.length - 1, 0, ...extra)
  return copy
}

function hasFlag(args: string[], flag: string): boolean {
  return args.includes(flag)
}

/**
 * Draws part of a prepared video. `video` frames without sound (a piece of a long export), `audio` only the sound track
 * of the whole composition as WAV (rendered once, so pieces never meet at an audio seam), or `full` both in one file.
 * `frameRange` is inclusive, as in Remotion.
 */
export async function renderPiece(
  prep: VideoRender,
  o: {
    kind: 'full' | 'video' | 'audio'
    outPath: string
    frameRange?: [number, number]
    encode?: EncodeOptions
    signal: AbortSignal
    onFrames?: (renderedFrames: number, progress: number) => void
  }
): Promise<void> {
  const { renderMedia, makeCancelSignal } = await loadRenderer()
  const { serveUrl, browserExecutable, binariesDirectory } = prep.assets
  const { cancel, cancelSignal } = makeCancelSignal()
  if (o.signal.aborted) throw new Error('canceled')
  o.signal.addEventListener('abort', cancel, { once: true })

  const streaming = !!o.encode?.streaming
  const gpu = o.kind !== 'audio' && o.encode?.encoder !== 'cpu' ? await detectGpuEncoder() : null
  const useGpu = !!gpu?.available && !!gpu.encoder
  const nativeHw = useGpu && (gpu!.encoder === 'h264_videotoolbox' || gpu!.encoder === 'h264_nvenc')
  const height = Math.min(prep.composition.width, prep.composition.height)
  const targetBitrate = streaming ? STREAMING_BITRATE : gpuVideoBitrate(height >= 2160 ? 2160 : height >= 1080 ? 1080 : 720)

  const ffmpegOverride: Renderer.RenderMediaOptions['ffmpegOverride'] =
    o.kind === 'audio'
      ? undefined
      : ({ type, args }) => {
          let next = [...args]
          if (type === 'pre-stitcher') {
            // QSV / AMF are not built into Remotion's automatic hardwareAcceleration picker, so swap libx264 directly.
            if (useGpu && !nativeHw && gpu?.encoder) {
              const idx = next.indexOf('-c:v')
              if (idx >= 0 && next[idx + 1] === 'libx264') next[idx + 1] = gpu.encoder
            }
            if (streaming) {
              const extra: string[] = []
              if (!hasFlag(next, '-g')) extra.push('-g', String(STREAMING_GOP))
              if (useGpu) {
                extra.push('-force_key_frames', 'expr:gte(t,n_forced*2)')
              } else {
                extra.push(
                  '-keyint_min',
                  String(STREAMING_GOP),
                  '-sc_threshold',
                  '0',
                  '-force_key_frames',
                  'expr:gte(t,n_forced*2)',
                  '-profile:v',
                  'high',
                  '-maxrate',
                  STREAMING_MAXRATE,
                  '-bufsize',
                  STREAMING_BUFSIZE
                )
              }
              next = insertBeforeOutput(next, extra)
            }
          } else if (type === 'stitcher' && streaming && next[next.length - 1]?.toLowerCase().endsWith('.mp4') && !hasFlag(next, '-movflags')) {
            next = insertBeforeOutput(next, ['-movflags', '+faststart'])
          }
          return next
        }

  try {
    await renderMedia({
      port: await freePort(),
      composition: prep.composition,
      serveUrl,
      // The sound track of a chunked export is drawn as WAV: raw AAC carries encoder delay (about 43 ms) with no edit list to
      // say so, and copied into the MP4 it would play late. The join step encodes it to AAC once, where the muxer handles it.
      codec: o.kind === 'audio' ? 'wav' : 'h264',
      // Remotion silently disables GPU hardware acceleration if `crf` is provided, so GPU renders specify `videoBitrate` instead.
      ...(o.kind === 'audio'
        ? {}
        : {
            ...(useGpu ? { videoBitrate: targetBitrate } : { crf: 18 }),
            hardwareAcceleration: nativeHw ? ('if-possible' as const) : ('disable' as const),
            ...(streaming ? { gopSize: STREAMING_GOP, sampleRate: 48000 } : {}),
            audioCodec: 'aac' as const
          }),
      ffmpegOverride,
      muted: o.kind === 'video',
      frameRange: o.frameRange ?? null,
      // Thin Arabic strokes and harakat show JPEG artifacts at the default quality.
      jpegQuality: 95,
      outputLocation: o.outPath,
      inputProps: prep.inputProps,
      browserExecutable,
      binariesDirectory,
      cancelSignal,
      logLevel: 'error',
      onProgress: ({ progress, renderedFrames }) => o.onFrames?.(renderedFrames, progress)
    })
  } finally {
    o.signal.removeEventListener('abort', cancel)
  }
}

export async function renderVideo(o: {
  props: VideoProps
  outPath: string
  encode?: EncodeOptions
  signal: AbortSignal
  onProgress: (p: number, renderedFrames: number, totalFrames: number) => void
}): Promise<void> {
  const prep = await prepareVideo(o.props)
  // Only the chosen stretch is drawn (and heard); the composition's own clock keeps the project's time.
  const range = rangeFrames(o.props.rangeMs ?? null, o.props.durationMs, o.props.fps)
  await renderPiece(prep, {
    kind: 'full',
    outPath: o.outPath,
    frameRange: o.props.rangeMs ? [range.from, range.to] : undefined,
    encode: o.encode,
    signal: o.signal,
    onFrames: (frames, progress) => o.onProgress(progress, frames, range.count)
  })
}

/** One JPG of the thumbnail composition. Quality steps down until the file fits what Shorts, Reels and TikTok accept. */
export async function renderThumbnail(o: { props: ThumbnailProps; outPath: string; signal: AbortSignal }): Promise<void> {
  const { serveUrl, browserExecutable, binariesDirectory } = await renderAssets()
  const { makeCancelSignal, renderStill, selectComposition } = await loadRenderer()
  const inputProps = o.props as unknown as Record<string, unknown>
  const selected = await selectComposition({ serveUrl, id: THUMBNAIL_COMPOSITION_ID, inputProps, port: await freePort(), browserExecutable, binariesDirectory, logLevel: 'error' })
  const composition = { ...selected, width: o.props.width, height: o.props.height, durationInFrames: 1 }
  const { cancel, cancelSignal } = makeCancelSignal()
  o.signal.addEventListener('abort', cancel, { once: true })
  try {
    for (const jpegQuality of [92, 82, 72, 60]) {
      if (o.signal.aborted) throw new Error('canceled')
      await renderStill({ port: await freePort(), composition, serveUrl, output: o.outPath, inputProps, imageFormat: 'jpeg', jpegQuality, browserExecutable, binariesDirectory, cancelSignal, logLevel: 'error' })
      if (statSync(o.outPath).size <= THUMBNAIL_MAX_BYTES) return
    }
    rmSync(o.outPath, { force: true })
    throw new Error(t('Thumbnail masih lebih dari 2 MB pada mutu terendah. Pakai gambar latar yang lebih sederhana.'))
  } finally {
    o.signal.removeEventListener('abort', cancel)
  }
}
