import { t } from './i18n'
import { sortSegments } from './segments'
import type { Aspect, Job, ProjectSummary, Segment } from './types'

export type RepurposeTheme = 'auto' | 'reflection' | 'dua' | 'story' | 'calm'

export interface RepurposeAnalyzeOptions {
  mode: 'ai' | 'rule'
  minSec: number
  maxSec: number
  count: number
  theme: RepurposeTheme
}

export interface ClipCandidate {
  id: string
  fromSegIdx: number
  toSegIdx: number
  fromMs: number
  toMs: number
  title: string
  theme: string
  reason: string
  score: number
  source: 'ai' | 'rule'
  verseLabel: string
  warnings: string[]
}

export interface RepurposeAnalyzeResult {
  candidates: ClipCandidate[]
  usedMode: 'ai' | 'rule'
  note?: string
}

export interface RepurposeClipSpec {
  title: string
  fromMs: number
  toMs: number
  targetAspect: Aspect
  reason?: string
  /** Optional pre-split segments in parent timeline milliseconds (main shifts them to 0 when creating the child project). */
  segments?: Segment[]
}

export interface RepurposeCreateOptions {
  targetAspect: Aspect
  clips: RepurposeClipSpec[]
  queueRender: boolean
}

export interface RepurposeCreateResult {
  projects: ProjectSummary[]
  queuedJobs: Job[]
  skippedRenders: { projectId: string; title: string; reason: string }[]
}

export interface RepurposeReframeOptions {
  targetAspect: Aspect
  title?: string
}

export interface SegmentUnit {
  i: number
  segId: string
  ref: string
  kind: Segment['kind']
  surah: number
  ayah: number
  startMs: number
  endMs: number
  durSec: number
  gapAfterMs: number
  text: string
}

export const BREATH_PAD_BEFORE_MS = 150
export const BREATH_PAD_AFTER_MS = 300

export function sortedSegments(segments: readonly Segment[]): Segment[] {
  return sortSegments(segments)
}

/**
 * Converts sorted segments into lightweight indexed units for AI/rule moment selection.
 * Never includes Arabic text (Rule #2: Arabic is never passed to or edited by AI).
 */
export function buildSegmentUnits(
  segments: readonly Segment[],
  translationsBySegId: Readonly<Record<string, string>>,
  duaTitle?: string | null
): SegmentUnit[] {
  const sorted = sortedSegments(segments)
  return sorted.map((s, i) => {
    const next = sorted[i + 1]
    const gapAfterMs = next ? Math.max(0, Math.round(next.startMs - s.endMs)) : 0
    const ref =
      s.kind === 'ayah'
        ? `${s.surah}:${s.ayah}`
        : s.kind === 'basmalah'
          ? 'Basmalah'
          : s.kind === 'istiadzah'
            ? "Isti'adzah"
            : duaTitle || 'Doa'
    return {
      i,
      segId: s.id,
      ref,
      kind: s.kind,
      surah: s.surah,
      ayah: s.ayah,
      startMs: s.startMs,
      endMs: s.endMs,
      durSec: Math.round(((s.endMs - s.startMs) / 1000) * 10) / 10,
      gapAfterMs,
      text: (translationsBySegId[s.id] ?? '').slice(0, 260)
    }
  })
}

export function formatClipVerseLabel(segments: readonly Segment[], fromIdx: number, toIdx: number, duaTitle?: string | null): string {
  const slice = segments.slice(fromIdx, toIdx + 1)
  const ayahs = slice.filter((s) => s.kind === 'ayah' && s.surah > 0)
  if (ayahs.length > 0) {
    const first = ayahs[0]
    const last = ayahs[ayahs.length - 1]
    if (first.surah === last.surah) {
      return first.ayah === last.ayah ? `QS ${first.surah}:${first.ayah}` : `QS ${first.surah}:${first.ayah}–${last.ayah}`
    }
    return `QS ${first.surah}:${first.ayah} – ${last.surah}:${last.ayah}`
  }
  if (slice.some((s) => s.kind === 'dua')) return duaTitle?.trim() || 'Doa'
  return t('Cuplikan tilawah')
}

const sameAyah = (a: Segment | undefined, b: Segment | undefined): boolean =>
  !!a && !!b && a.kind === 'ayah' && b.kind === 'ayah' && a.surah === b.surah && a.ayah === b.ayah

/**
 * Snaps `[fromIdx, toIdx]` outward to cover complete ayahs whenever adjacent segments belong to the same ayah.
 * If snapping an end would stretch the clip past `maxMs * 1.15`, keeps that end at the segment boundary and adds a warning.
 */
export function snapIndicesToCompleteAyahs(
  segments: readonly Segment[],
  fromIdx: number,
  toIdx: number,
  maxMs: number
): { fromIdx: number; toIdx: number; warnings: string[] } {
  const maxAllowed = Math.max(1000, maxMs * 1.15)
  let f = Math.max(0, Math.min(fromIdx, segments.length - 1))
  let e = Math.max(f, Math.min(toIdx, segments.length - 1))
  const warnings: string[] = []

  let fullF = f
  while (fullF > 0 && sameAyah(segments[fullF - 1], segments[f])) fullF--
  let fullE = e
  while (fullE + 1 < segments.length && sameAyah(segments[fullE + 1], segments[e])) fullE++

  const spanBoth = segments[fullE].endMs - segments[fullF].startMs
  if (spanBoth <= maxAllowed) {
    return { fromIdx: fullF, toIdx: fullE, warnings }
  }

  let cutEdge = false
  if (fullF < f) {
    if (segments[e].endMs - segments[fullF].startMs <= maxAllowed) f = fullF
    else cutEdge = true
  }
  if (fullE > e) {
    if (segments[fullE].endMs - segments[f].startMs <= maxAllowed) e = fullE
    else cutEdge = true
  }

  if (cutEdge) {
    warnings.push(t('Ayat terlalu panjang untuk durasi target; ujung klip berhenti di batas segmen.'))
  }
  return { fromIdx: f, toIdx: e, warnings }
}

/** Adds gentle breath padding around `[fromIdx, toIdx]` without overlapping neighboring segments. */
export function paddedClipWindow(segments: readonly Segment[], fromIdx: number, toIdx: number, durationMs: number): { fromMs: number; toMs: number } {
  const first = segments[fromIdx]
  const last = segments[toIdx]
  const prevEnd = fromIdx > 0 ? segments[fromIdx - 1].endMs : 0
  const nextStart = toIdx + 1 < segments.length ? segments[toIdx + 1].startMs : durationMs
  const fromMs = Math.max(0, Math.round(Math.max(prevEnd, first.startMs - BREATH_PAD_BEFORE_MS)))
  const toMs = Math.min(durationMs, Math.round(Math.min(nextStart, last.endMs + BREATH_PAD_AFTER_MS)))
  return { fromMs, toMs: Math.max(fromMs + 500, toMs) }
}

/** Splits long unit lists into overlapping windows so multi-surah or 1-juz recordings fit within LLM context. */
export function chunkUnitWindows<T>(units: readonly T[], windowSize: number, overlap: number): T[][] {
  if (units.length === 0) return []
  const size = Math.max(1, windowSize)
  const step = Math.max(1, size - Math.max(0, Math.min(overlap, size - 1)))
  const out: T[][] = []
  for (let start = 0; start < units.length; start += step) {
    const end = Math.min(units.length, start + size)
    out.push(units.slice(start, end))
    if (end >= units.length) break
  }
  return out
}

export interface RawAiClip {
  fromIdx?: unknown
  toIdx?: unknown
  title?: unknown
  theme?: unknown
  reason?: unknown
  score?: unknown
}

export function parseAiClipResponse(reply: string): RawAiClip[] {
  const start = reply.indexOf('{')
  const end = reply.lastIndexOf('}')
  if (start < 0 || end <= start) return []
  try {
    const obj = JSON.parse(reply.slice(start, end + 1)) as { clips?: unknown; moments?: unknown }
    const list = Array.isArray(obj.clips) ? obj.clips : Array.isArray(obj.moments) ? obj.moments : []
    return list.filter((x): x is RawAiClip => !!x && typeof x === 'object')
  } catch {
    return []
  }
}

function overlapRatio(aFrom: number, aTo: number, bFrom: number, bTo: number): number {
  const inter = Math.max(0, Math.min(aTo, bTo) - Math.max(aFrom, bFrom))
  if (inter <= 0) return 0
  const shortest = Math.max(1, Math.min(aTo - aFrom, bTo - bFrom))
  return inter / shortest
}

/**
 * Validates raw AI clip indices against real segments, snaps to complete ayahs, adds breath padding,
 * deduplicates heavy overlaps (>30%), and returns the top `opts.count` candidates.
 */
export function sanitizeAndRankCandidates(
  rawList: readonly RawAiClip[],
  segments: readonly Segment[],
  durationMs: number,
  opts: Pick<RepurposeAnalyzeOptions, 'minSec' | 'maxSec' | 'count'>,
  duaTitle?: string | null
): ClipCandidate[] {
  if (segments.length === 0 || rawList.length === 0) return []
  const minAllowedMs = Math.max(5000, opts.minSec * 1000 * 0.6)
  const maxMs = Math.max(opts.minSec, opts.maxSec) * 1000
  const parsed: ClipCandidate[] = []

  rawList.forEach((raw, idx) => {
    const fromRaw = Number(raw.fromIdx)
    const toRaw = Number(raw.toIdx)
    if (!Number.isInteger(fromRaw) || !Number.isInteger(toRaw)) return
    const f0 = Math.max(0, Math.min(fromRaw, segments.length - 1))
    const t0 = Math.max(f0, Math.min(toRaw, segments.length - 1))
    const snapped = snapIndicesToCompleteAyahs(segments, f0, t0, maxMs)
    const win = paddedClipWindow(segments, snapped.fromIdx, snapped.toIdx, durationMs)
    const dur = win.toMs - win.fromMs
    if (dur < minAllowedMs && durationMs >= minAllowedMs) return
    if (dur > maxMs * 1.4) return

    const verseLabel = formatClipVerseLabel(segments, snapped.fromIdx, snapped.toIdx, duaTitle)
    const title = typeof raw.title === 'string' && raw.title.trim() ? raw.title.trim().slice(0, 90) : verseLabel
    const theme = typeof raw.theme === 'string' ? raw.theme.trim().slice(0, 40) : ''
    const reason = typeof raw.reason === 'string' ? raw.reason.trim().slice(0, 220) : ''
    const rawScore = Number(raw.score)
    const score = Number.isFinite(rawScore) ? Math.min(100, Math.max(1, rawScore)) : 70 - idx

    parsed.push({
      id: `ai-${snapped.fromIdx}-${snapped.toIdx}-${idx}`,
      fromSegIdx: snapped.fromIdx,
      toSegIdx: snapped.toIdx,
      fromMs: win.fromMs,
      toMs: win.toMs,
      title,
      theme,
      reason,
      score,
      source: 'ai',
      verseLabel,
      warnings: snapped.warnings
    })
  })

  parsed.sort((a, b) => b.score - a.score)
  const kept: ClipCandidate[] = []
  for (const c of parsed) {
    if (kept.some((k) => overlapRatio(c.fromMs, c.toMs, k.fromMs, k.toMs) > 0.3)) continue
    kept.push(c)
    if (kept.length >= opts.count) break
  }
  return kept
}

/**
 * Deterministic non-AI fallback: groups complete ayahs into windows near the target duration, favoring natural
 * pauses before and after the stretch, then selects non-overlapping highlights across the recitation.
 */
export function pickRuleBasedClips(
  segments: readonly Segment[],
  durationMs: number,
  opts: Pick<RepurposeAnalyzeOptions, 'minSec' | 'maxSec' | 'count'>,
  duaTitle?: string | null
): ClipCandidate[] {
  const sorted = sortedSegments(segments)
  if (sorted.length === 0) return []
  const minMs = Math.max(5000, opts.minSec * 1000)
  const maxMs = Math.max(minMs, opts.maxSec * 1000)
  const midMs = (minMs + maxMs) / 2

  // Group split ayah segments into atomic blocks unless a single ayah itself exceeds maxMs.
  const blocks: { fromIdx: number; toIdx: number; startMs: number; endMs: number }[] = []
  let i = 0
  while (i < sorted.length) {
    let j = i
    while (j + 1 < sorted.length && sameAyah(sorted[j + 1], sorted[i])) j++
    const span = sorted[j].endMs - sorted[i].startMs
    if (span <= maxMs * 1.15 || i === j) {
      blocks.push({ fromIdx: i, toIdx: j, startMs: sorted[i].startMs, endMs: sorted[j].endMs })
    } else {
      for (let k = i; k <= j; k++) blocks.push({ fromIdx: k, toIdx: k, startMs: sorted[k].startMs, endMs: sorted[k].endMs })
    }
    i = j + 1
  }

  const candidates: ClipCandidate[] = []
  for (let b0 = 0; b0 < blocks.length; b0++) {
    // Skip leading isti'adzah/basmalah alone unless it starts an ayah.
    if (sorted[blocks[b0].fromIdx].kind !== 'ayah' && sorted[blocks[b0].fromIdx].kind !== 'dua' && blocks.length > 1) continue
    for (let b1 = b0; b1 < blocks.length; b1++) {
      const fromIdx = blocks[b0].fromIdx
      const toIdx = blocks[b1].toIdx
      const rawDur = sorted[toIdx].endMs - sorted[fromIdx].startMs
      if (rawDur > maxMs * 1.15 && b1 > b0) break
      if (rawDur < minMs * 0.7 && b1 + 1 < blocks.length) continue
      if (rawDur > maxMs * 1.25) continue

      const win = paddedClipWindow(sorted, fromIdx, toIdx, durationMs)
      const dur = win.toMs - win.fromMs
      const gapBefore = fromIdx > 0 ? Math.max(0, sorted[fromIdx].startMs - sorted[fromIdx - 1].endMs) : 500
      const gapAfter = toIdx + 1 < sorted.length ? Math.max(0, sorted[toIdx + 1].startMs - sorted[toIdx].endMs) : 500
      const distPenalty = Math.abs(dur - midMs) / midMs
      const inRangeBonus = dur >= minMs && dur <= maxMs ? 40 : 0
      const pauseScore = Math.min(25, (gapBefore + gapAfter) / 80)
      const score = Math.round(60 + inRangeBonus + pauseScore - distPenalty * 45)
      const verseLabel = formatClipVerseLabel(sorted, fromIdx, toIdx, duaTitle)
      const partial = (fromIdx > 0 && sameAyah(sorted[fromIdx - 1], sorted[fromIdx])) || (toIdx + 1 < sorted.length && sameAyah(sorted[toIdx + 1], sorted[toIdx]))

      candidates.push({
        id: `rule-${fromIdx}-${toIdx}`,
        fromSegIdx: fromIdx,
        toSegIdx: toIdx,
        fromMs: win.fromMs,
        toMs: win.toMs,
        title: verseLabel,
        theme: '',
        reason: t('Dipilih otomatis sesuai batas ayat utuh dan jeda alami ({sec} dtk).', { sec: Math.round(dur / 1000) }),
        score,
        source: 'rule',
        verseLabel,
        warnings: partial ? [t('Ayat terlalu panjang untuk durasi target; ujung klip berhenti di batas segmen.')] : []
      })
      if (dur >= minMs) break
    }
  }

  // Fallback for very short recordings (< minSec) so user still gets a usable clip candidate.
  if (candidates.length === 0) {
    const win = paddedClipWindow(sorted, 0, sorted.length - 1, durationMs)
    const verseLabel = formatClipVerseLabel(sorted, 0, sorted.length - 1, duaTitle)
    return [
      {
        id: `rule-0-${sorted.length - 1}`,
        fromSegIdx: 0,
        toSegIdx: sorted.length - 1,
        fromMs: win.fromMs,
        toMs: win.toMs,
        title: verseLabel,
        theme: '',
        reason: t('Dipilih otomatis sesuai batas ayat utuh dan jeda alami ({sec} dtk).', { sec: Math.round((win.toMs - win.fromMs) / 1000) }),
        score: 70,
        source: 'rule',
        verseLabel,
        warnings: []
      }
    ]
  }

  candidates.sort((a, b) => b.score - a.score)
  const kept: ClipCandidate[] = []
  for (const c of candidates) {
    if (kept.some((k) => overlapRatio(c.fromMs, c.toMs, k.fromMs, k.toMs) > 0.2)) continue
    kept.push(c)
    if (kept.length >= opts.count) break
  }
  return kept
}
