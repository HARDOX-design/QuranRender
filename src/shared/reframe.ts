import { distributeClips } from './background'
import { overlayWindow, type ExportRange } from './exportRange'
import { SAFE_AREA, anchorOf, marginOf, placeAt } from './placement'
import { shiftSegments } from './timedSegments'
import type { Aspect, Background, Overlay, Project, Segment } from './types'
import { canvasSize } from './video'

const clamp = (v: number, lo: number, hi: number): number => Math.min(Math.max(v, lo), hi)

/**
 * Re-anchors an overlay from `fromAspect` to `toAspect` so edge-pinned overlays preserve their visual margin from
 * the target `SAFE_AREA` and centered overlays stay inside the new safe bounds.
 */
export function reanchorOverlay(o: Overlay, fromAspect: Aspect, toAspect: Aspect): Overlay {
  if (fromAspect === toAspect) return o
  const fromSize = canvasSize(fromAspect, 1080)
  const toSize = canvasSize(toAspect, 1080)
  const { x: ax, y: ay } = anchorOf(o)
  const safeTo = SAFE_AREA[toAspect]
  if (ax !== 0.5 || ay !== 0.5) {
    const margin = marginOf(o, SAFE_AREA[fromAspect], fromSize)
    const placed = placeAt(ax, ay, margin, safeTo, toSize)
    return { ...o, ...placed }
  }
  return {
    ...o,
    x: clamp(o.x, safeTo.side, 1 - safeTo.side),
    y: clamp(o.y, safeTo.top, 1 - safeTo.bottom)
  }
}

/**
 * Keeps only overlays visible in `range`, shifting their `startMs`/`endMs` so the clip starts at 0.
 * Overlays that originally ran until the end (`endMs === null`) keep `endMs: null`.
 */
export function shiftOverlays(overlays: readonly Overlay[], durationMs: number, range: ExportRange): Overlay[] {
  const out: Overlay[] = []
  for (const o of overlays) {
    const win = overlayWindow(o, durationMs, range)
    if (!win) continue
    out.push({
      ...o,
      startMs: Math.max(0, Math.round(win.startMs - range.fromMs)),
      endMs: o.endMs === null ? null : Math.max(0, Math.round(win.endMs - range.fromMs))
    })
  }
  return out
}

/** Redistributes multi-background clips to fit a repurposed clip duration. */
export function adaptBackgroundForRange(bg: Background, clipDurationMs: number): Background {
  if (bg.kind === 'multi' && bg.clips && bg.clips.length > 0) {
    return { ...bg, clips: distributeClips(bg.clips, clipDurationMs) }
  }
  return bg
}

/** Derives surah and ayah bounds from sorted ayah segments, falling back when none exist. */
export function coverageFromSegments(
  segments: readonly Segment[],
  fallback: Pick<Project, 'surah' | 'ayahFrom' | 'ayahTo'>
): Pick<Project, 'surah' | 'ayahFrom' | 'ayahTo'> {
  const verses = segments.filter((s) => s.kind === 'ayah' && s.surah > 0).sort((a, b) => a.startMs - b.startMs)
  if (verses.length === 0) return { surah: fallback.surah, ayahFrom: fallback.ayahFrom, ayahTo: fallback.ayahTo }
  const first = verses[0]
  const firstSurahVerses = verses.filter((s) => s.surah === first.surah)
  const lastOfFirst = firstSurahVerses[firstSurahVerses.length - 1] ?? first
  return {
    surah: first.surah,
    ayahFrom: first.ayah,
    ayahTo: lastOfFirst.ayah
  }
}

export interface AdaptRepurposeOptions {
  id: string
  title: string
  targetAspect: Aspect
  durationMs: number
  range?: ExportRange | null
  sourceAssetId?: string | null
  /** Optional replacement segments (already in child timeline if `range` is omitted, or in parent timeline if `range` is set). */
  segments?: Segment[]
  reason?: string
  now?: number
}

/**
 * Pure project adaptation for Repurpose (full-length reframe or trimmed clip child project):
 * shifts segments & overlays when `range` is provided, re-anchors overlays to `targetAspect`, adapts multi-background
 * durations, updates surah/ayah coverage, clears format-specific thumbnail/publish artifacts, and records lineage.
 */
export function adaptProjectForRepurpose(src: Project, opts: AdaptRepurposeOptions): Project {
  const now = opts.now ?? Date.now()
  const range = opts.range ?? null
  const baseSegments = opts.segments ?? src.segments
  const segments = range ? shiftSegments(baseSegments, range.fromMs, range.toMs) : baseSegments
  const clipDurationMs = range ? Math.max(1000, Math.round(range.toMs - range.fromMs)) : Math.max(1000, Math.round(opts.durationMs))
  const shiftedOverlays = range ? shiftOverlays(src.overlays, opts.durationMs, range) : src.overlays
  const overlays = shiftedOverlays.map((o) => reanchorOverlay(o, src.aspect, opts.targetAspect))
  const background = range ? adaptBackgroundForRange(src.background, clipDurationMs) : src.background
  const cov = coverageFromSegments(segments, src)

  return {
    ...src,
    ...cov,
    id: opts.id,
    title: opts.title,
    aspect: opts.targetAspect,
    step: 4,
    status: 'editing',
    sourceAssetId: opts.sourceAssetId !== undefined ? opts.sourceAssetId : src.sourceAssetId,
    segments,
    overlays,
    background,
    thumbnail: undefined,
    publish: undefined,
    repurpose: {
      parentProjectId: src.id,
      parentTitle: src.title,
      fromMs: range?.fromMs ?? 0,
      toMs: range?.toMs ?? opts.durationMs,
      ...(opts.reason ? { reason: opts.reason } : {})
    },
    pinned: false,
    archived: false,
    createdAt: now,
    updatedAt: now
  }
}

/** Summarizes automatic adjustments when converting a project to `targetAspect`. */
export function reframeSummary(project: Project, targetAspect: Aspect): { overlayCount: number; backgroundWillCrop: boolean } {
  const orientationChanged = project.aspect !== targetAspect
  const hasMediaBg =
    project.background.kind === 'source' ||
    project.background.kind === 'image' ||
    project.background.kind === 'video' ||
    project.background.kind === 'multi'
  return {
    overlayCount: project.overlays.length,
    backgroundWillCrop: orientationChanged && hasMediaBg
  }
}
