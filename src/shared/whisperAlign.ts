import { newSegmentId, REVIEW_CONFIDENCE } from './segments'
import type { Segment, Verse, WordTiming } from './types'

export interface WhisperWord {
  word: string
  start: number
  end: number
}

export interface WhisperSegment {
  text: string
  start: number
  end: number
}

export interface WhisperTranscript {
  words?: WhisperWord[]
  segments?: WhisperSegment[]
  text?: string
}

export interface TimedToken {
  raw: string
  norm: string
  startMs: number
  endMs: number
}

export interface WhisperAlignOutcome {
  segments: Segment[]
  detected: { surah: number; from: number; to: number } | null
  warnings: string[]
}

const ISTIADZAH_NORM = ['اعوذ', 'بالله', 'من', 'الشيطان', 'الرجيم']
const BASMALAH_NORM = ['بسم', 'الله', 'الرحمن', 'الرحيم']

/**
 * Strips harakat, diacritics, tatweel, and punctuation; normalizes common Arabic orthography variants
 * strictly for fuzzy matching against transcripts. Never used to alter displayed Quranic text.
 */
export function normalizeArabic(text: string): string {
  return text
    .replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/[^\u0621-\u064A\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Normalized Levenshtein similarity in [0, 1]. */
export function tokenSimilarity(a: string, b: string): number {
  if (!a && !b) return 1
  if (!a || !b) return 0
  if (a === b) return 1
  const m = a.length
  const n = b.length
  const prev = new Array<number>(n + 1)
  const curr = new Array<number>(n + 1)
  for (let j = 0; j <= n; j++) prev[j] = j
  for (let i = 1; i <= m; i++) {
    curr[0] = i
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost)
    }
    for (let j = 0; j <= n; j++) prev[j] = curr[j]
  }
  return 1 - prev[n] / Math.max(m, n)
}

/** Converts a Whisper verbose_json transcript into a clean sequence of timed Arabic tokens (ms). */
export function extractTimedTokens(transcript: WhisperTranscript): TimedToken[] {
  const tokens: TimedToken[] = []
  if (transcript.words && transcript.words.length > 0) {
    for (const w of transcript.words) {
      const parts = normalizeArabic(w.word).split(' ').filter(Boolean)
      const startMs = Math.max(0, Math.round(w.start * 1000))
      const endMs = Math.max(startMs, Math.round(w.end * 1000))
      if (parts.length === 0) continue
      const span = endMs - startMs
      parts.forEach((norm, i) => {
        const s = startMs + Math.round((span * i) / parts.length)
        const e = startMs + Math.round((span * (i + 1)) / parts.length)
        tokens.push({ raw: w.word.trim(), norm, startMs: s, endMs: Math.max(s, e) })
      })
    }
    return tokens
  }
  if (transcript.segments && transcript.segments.length > 0) {
    for (const seg of transcript.segments) {
      const words = seg.text.trim().split(/\s+/).filter(Boolean)
      const normed = words.map((raw) => ({ raw, norm: normalizeArabic(raw) })).filter((w) => w.norm.length > 0)
      if (normed.length === 0) continue
      const startMs = Math.max(0, Math.round(seg.start * 1000))
      const endMs = Math.max(startMs, Math.round(seg.end * 1000))
      const span = endMs - startMs
      normed.forEach((w, i) => {
        const s = startMs + Math.round((span * i) / normed.length)
        const e = startMs + Math.round((span * (i + 1)) / normed.length)
        tokens.push({ raw: w.raw, norm: w.norm, startMs: s, endMs: Math.max(s, e) })
      })
    }
  }
  return tokens
}

function matchPrefix(tokens: TimedToken[], offset: number, target: string[]): { endOffset: number; avgSim: number } | null {
  if (tokens.length - offset < target.length - 1) return null
  let ti = offset
  let simSum = 0
  let matched = 0
  for (let i = 0; i < target.length && ti < tokens.length; i++) {
    const sim = tokenSimilarity(tokens[ti].norm, target[i])
    if (sim >= 0.55) {
      simSum += sim
      matched++
      ti++
    } else if (ti + 1 < tokens.length && tokenSimilarity(tokens[ti + 1].norm, target[i]) >= 0.7) {
      const s2 = tokenSimilarity(tokens[ti + 1].norm, target[i])
      simSum += s2
      matched++
      ti += 2
    }
  }
  const avg = matched / target.length
  if (avg >= 0.6 && matched >= target.length - 1) return { endOffset: ti, avgSim: simSum / Math.max(1, matched) }
  return null
}

/**
 * Picks the best-matching surah from a short list of opening words when the project has no surah selected yet.
 */
export function detectSurahFromWords(
  tokens: TimedToken[],
  surahOpenings: { surah: number; words: string[] }[]
): number | null {
  if (tokens.length === 0 || surahOpenings.length === 0) return null
  let start = 0
  const ist = matchPrefix(tokens, start, ISTIADZAH_NORM)
  if (ist) start = ist.endOffset
  const bas = matchPrefix(tokens, start, BASMALAH_NORM)
  const sampleAfterBasmalah = bas ? tokens.slice(bas.endOffset, bas.endOffset + 12) : tokens.slice(start, start + 12)
  const sampleRaw = tokens.slice(start, start + 12)

  let bestSurah: number | null = null
  let bestScore = 0
  for (const cand of surahOpenings) {
    const ref = cand.words.map((w) => normalizeArabic(w)).filter(Boolean).slice(0, 12)
    if (ref.length === 0) continue
    // Al-Fatihah (1) includes Basmalah as ayah 1, so check against sampleRaw for surah 1.
    const sample = cand.surah === 1 ? sampleRaw : sampleAfterBasmalah
    const len = Math.min(sample.length, ref.length)
    if (len === 0) continue
    let score = 0
    for (let i = 0; i < len; i++) score += tokenSimilarity(sample[i].norm, ref[i])
    const normScore = score / len
    if (normScore > bestScore) {
      bestScore = normScore
      bestSurah = cand.surah
    }
  }
  return bestScore >= 0.5 ? bestSurah : null
}

interface RefWord {
  surah: number
  ayah: number
  idx: number
  norm: string
}

/**
 * Monotonic dynamic-programming alignment between Whisper timed tokens and canonical Quran words.
 * Never mutates the Quranic text; only produces segment boundaries, word timings, and confidence scores.
 */
export function alignWhisperToVerses(
  transcript: WhisperTranscript,
  verses: Verse[],
  opts?: { warnings?: string[] }
): WhisperAlignOutcome {
  const warnings = [...(opts?.warnings ?? [])]
  const allTokens = extractTimedTokens(transcript)
  if (allTokens.length === 0) {
    warnings.push('Transkrip Whisper kosong atau tidak memuat waktu kata.')
    return { segments: [], detected: null, warnings }
  }

  const out: Segment[] = []
  let offset = 0
  const firstSurah = verses[0]?.surah ?? 0

  const ist = matchPrefix(allTokens, offset, ISTIADZAH_NORM)
  if (ist && ist.endOffset > offset) {
    const slice = allTokens.slice(offset, ist.endOffset)
    const startMs = slice[0].startMs
    const endMs = slice[slice.length - 1].endMs
    out.push({
      id: newSegmentId(),
      kind: 'istiadzah',
      surah: 0,
      ayah: 0,
      wordFrom: 0,
      wordTo: 0,
      startMs,
      endMs: Math.max(startMs, endMs),
      confidence: Number(ist.avgSim.toFixed(2)),
      source: 'aligner',
      words: slice.map((tk, i) => ({ idx: i + 1, startMs: tk.startMs, endMs: tk.endMs })),
      translations: []
    })
    offset = ist.endOffset
  }

  // Surah 1 counts Basmalah as ayah 1; Surah 9 has no Basmalah.
  if (firstSurah !== 1 && firstSurah !== 9) {
    const bas = matchPrefix(allTokens, offset, BASMALAH_NORM)
    if (bas && bas.endOffset > offset) {
      const slice = allTokens.slice(offset, bas.endOffset)
      const startMs = slice[0].startMs
      const endMs = slice[slice.length - 1].endMs
      out.push({
        id: newSegmentId(),
        kind: 'basmalah',
        surah: 0,
        ayah: 0,
        wordFrom: 0,
        wordTo: 0,
        startMs,
        endMs: Math.max(startMs, endMs),
        confidence: Number(bas.avgSim.toFixed(2)),
        source: 'aligner',
        words: slice.map((tk, i) => ({ idx: i + 1, startMs: tk.startMs, endMs: tk.endMs })),
        translations: []
      })
      offset = bas.endOffset
    }
  }

  const tokens = allTokens.slice(offset)
  const refs: RefWord[] = []
  for (const v of verses) {
    v.words.forEach((w, i) => {
      const norm = normalizeArabic(w)
      if (norm) refs.push({ surah: v.surah, ayah: v.ayah, idx: i + 1, norm })
    })
  }
  if (refs.length === 0 || tokens.length === 0) {
    return { segments: out, detected: null, warnings }
  }

  // Guard DP memory for very long surahs with a generous global matrix limit; fallback to greedy windowed matcher.
  const n = refs.length
  const m = tokens.length
  const matchedTokenForRef: (number | null)[] = new Array(n).fill(null)
  const simForRef: number[] = new Array(n).fill(0)

  if (n * m <= 400_000) {
    const rows = n + 1
    const cols = m + 1
    const dp = new Float32Array(rows * cols)
    const bt = new Uint8Array(rows * cols) // 1 = diag, 2 = skip ref (up), 3 = skip tok (left)
    const GAP_REF = -0.35
    const GAP_TOK = -0.25
    for (let i = 1; i <= n; i++) {
      dp[i * cols] = i * GAP_REF
      bt[i * cols] = 2
    }
    for (let j = 1; j <= m; j++) {
      dp[j] = j * GAP_TOK
      bt[j] = 3
    }
    for (let i = 1; i <= n; i++) {
      const rNorm = refs[i - 1].norm
      const rowOff = i * cols
      const prevOff = (i - 1) * cols
      for (let j = 1; j <= m; j++) {
        const sim = tokenSimilarity(rNorm, tokens[j - 1].norm)
        const matchScore = sim >= 0.45 ? sim * 1.4 - 0.1 : -0.55
        const diag = dp[prevOff + j - 1] + matchScore
        const up = dp[prevOff + j] + GAP_REF
        const left = dp[rowOff + j - 1] + GAP_TOK
        if (diag >= up && diag >= left) {
          dp[rowOff + j] = diag
          bt[rowOff + j] = 1
        } else if (up >= left) {
          dp[rowOff + j] = up
          bt[rowOff + j] = 2
        } else {
          dp[rowOff + j] = left
          bt[rowOff + j] = 3
        }
      }
    }
    let i = n
    let j = m
    while (i > 0 && j > 0) {
      const dir = bt[i * cols + j]
      if (dir === 1) {
        const sim = tokenSimilarity(refs[i - 1].norm, tokens[j - 1].norm)
        if (sim >= 0.35) {
          matchedTokenForRef[i - 1] = j - 1
          simForRef[i - 1] = sim
        }
        i--
        j--
      } else if (dir === 2) {
        i--
      } else {
        j--
      }
    }
  } else {
    // Sliding-window greedy alignment for very long recordings.
    let ti = 0
    for (let ri = 0; ri < n && ti < m; ri++) {
      const maxLook = Math.min(m, ti + 12)
      let bestIdx = -1
      let bestSim = 0
      for (let k = ti; k < maxLook; k++) {
        const sim = tokenSimilarity(refs[ri].norm, tokens[k].norm) - (k - ti) * 0.04
        if (sim > bestSim) {
          bestSim = sim
          bestIdx = k
        }
      }
      if (bestIdx >= 0 && bestSim >= 0.42) {
        matchedTokenForRef[ri] = bestIdx
        simForRef[ri] = Math.max(0, tokenSimilarity(refs[ri].norm, tokens[bestIdx].norm))
        ti = bestIdx + 1
      }
    }
  }

  // Group matched reference words into ayah segments.
  for (const v of verses) {
    const idxs: number[] = []
    for (let r = 0; r < n; r++) if (refs[r].surah === v.surah && refs[r].ayah === v.ayah) idxs.push(r)
    if (idxs.length === 0) continue
    const matched = idxs.filter((r) => matchedTokenForRef[r] !== null)
    if (matched.length === 0) continue
    const words: WordTiming[] = matched.map((r) => {
      const tk = tokens[matchedTokenForRef[r]!]
      return { idx: refs[r].idx, startMs: tk.startMs, endMs: tk.endMs }
    })
    const startMs = words[0].startMs
    const endMs = Math.max(startMs, words[words.length - 1].endMs)
    const avgSim = matched.reduce((s, r) => s + simForRef[r], 0) / matched.length
    const coverage = matched.length / idxs.length
    let conf = Math.min(1, Math.max(0, avgSim * 0.65 + coverage * 0.35))
    if (coverage < 0.55) conf = Math.min(conf, REVIEW_CONFIDENCE - 0.02)
    out.push({
      id: newSegmentId(),
      kind: 'ayah',
      surah: v.surah,
      ayah: v.ayah,
      wordFrom: 1,
      wordTo: v.words.length,
      startMs,
      endMs,
      confidence: Number(conf.toFixed(2)),
      source: 'aligner',
      words,
      translations: []
    })
  }

  out.sort((a, b) => a.startMs - b.startMs)
  for (let i = 1; i < out.length; i++) {
    if (out[i].startMs > out[i - 1].endMs) out[i - 1].endMs = out[i].startMs
  }
  const ayahs = out.filter((s) => s.kind === 'ayah')
  const detectedSurah = ayahs[0]?.surah
  const inSurah = ayahs.filter((s) => s.surah === detectedSurah).map((s) => s.ayah)
  if (ayahs.length === 0) warnings.push('Whisper tidak menemukan kecocokan ayat pada rentang surah yang dipilih.')
  return {
    segments: out,
    detected: detectedSurah ? { surah: detectedSurah, from: Math.min(...inSurah), to: Math.max(...inSurah) } : null,
    warnings
  }
}
