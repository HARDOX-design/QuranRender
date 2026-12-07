import { describe, expect, it } from 'vitest'
import type { Segment } from './types'
import {
  buildSegmentUnits,
  chunkUnitWindows,
  formatClipVerseLabel,
  paddedClipWindow,
  parseAiClipResponse,
  pickRuleBasedClips,
  sanitizeAndRankCandidates,
  snapIndicesToCompleteAyahs
} from './repurpose'

const seg = (id: string, ayah: number, startMs: number, endMs: number, wordFrom = 1, wordTo = 5): Segment => ({
  id,
  kind: 'ayah',
  surah: 67,
  ayah,
  wordFrom,
  wordTo,
  startMs,
  endMs,
  confidence: 1,
  source: 'aligner',
  words: [],
  translations: [{ edition: 'id.kemenag', text: `Terjemahan ayat ${ayah}`, status: 'full' }]
})

describe('buildSegmentUnits', () => {
  it('builds indexed translation units without Arabic text', () => {
    const segs = [seg('a1', 1, 500, 5000), seg('a2', 2, 5800, 12000)]
    const units = buildSegmentUnits(segs, { a1: 'Maha Suci Allah', a2: 'Yang menciptakan mati' })
    expect(units).toHaveLength(2)
    expect(units[0]).toMatchObject({ i: 0, ref: '67:1', durSec: 4.5, gapAfterMs: 800, text: 'Maha Suci Allah' })
    expect(units[1]).toMatchObject({ i: 1, ref: '67:2', durSec: 6.2, gapAfterMs: 0 })
  })
})

describe('snapIndicesToCompleteAyahs', () => {
  it('snaps split segments outward to include the full ayah when within duration budget', () => {
    const segs = [
      seg('a1', 1, 0, 10000),
      seg('a2a', 2, 10500, 20000, 1, 5),
      seg('a2b', 2, 20000, 30000, 6, 10),
      seg('a3', 3, 30500, 40000)
    ]
    const snapped = snapIndicesToCompleteAyahs(segs, 2, 3, 45000)
    expect(snapped.fromIdx).toBe(1)
    expect(snapped.toIdx).toBe(3)
    expect(snapped.warnings).toEqual([])
  })

  it('adds a warning and stops at segment edge when full ayah exceeds duration budget', () => {
    const segs = [
      seg('a1a', 1, 0, 25000, 1, 8),
      seg('a1b', 1, 25000, 50000, 9, 16),
      seg('a2', 2, 50500, 65000)
    ]
    const snapped = snapIndicesToCompleteAyahs(segs, 1, 2, 42000)
    expect(snapped.fromIdx).toBe(1)
    expect(snapped.toIdx).toBe(2)
    expect(snapped.warnings).toHaveLength(1)
  })
})

describe('paddedClipWindow', () => {
  it('adds breath padding without overlapping neighboring segments', () => {
    const segs = [seg('a1', 1, 100, 5000), seg('a2', 2, 5100, 10000), seg('a3', 3, 12000, 18000)]
    const win = paddedClipWindow(segs, 1, 1, 20000)
    expect(win.fromMs).toBe(5000)
    expect(win.toMs).toBe(10300)
  })
})

describe('chunkUnitWindows', () => {
  it('chunks units with overlap without dropping tail elements', () => {
    const windows = chunkUnitWindows([0, 1, 2, 3, 4, 5, 6, 7], 4, 1)
    expect(windows).toEqual([
      [0, 1, 2, 3],
      [3, 4, 5, 6],
      [6, 7]
    ])
  })
})

describe('parseAiClipResponse & sanitizeAndRankCandidates', () => {
  it('parses fenced or surrounding prose JSON and deduplicates heavy overlaps', () => {
    const reply = `Here are the best clips:\n\`\`\`json\n{"clips":[{"fromIdx":0,"toIdx":1,"title":"Pembuka","theme":"Tadabbur","reason":"Kuat","score":95},{"fromIdx":0,"toIdx":1,"title":"Duplikat","theme":"Tadabbur","reason":"Overlap","score":60},{"fromIdx":2,"toIdx":3,"title":"Penutup","theme":"Doa","reason":"Bagus","score":88}]}\n\`\`\``
    const raw = parseAiClipResponse(reply)
    expect(raw).toHaveLength(3)
    const segs = [
      seg('a1', 1, 0, 15000),
      seg('a2', 2, 15500, 32000),
      seg('a3', 3, 33000, 50000),
      seg('a4', 4, 50500, 68000)
    ]
    const ranked = sanitizeAndRankCandidates(raw, segs, 70000, { minSec: 25, maxSec: 60, count: 5 })
    expect(ranked).toHaveLength(2)
    expect(ranked[0].title).toBe('Pembuka')
    expect(ranked[1].title).toBe('Penutup')
    expect(ranked[0].verseLabel).toBe('QS 67:1–2')
  })
})

describe('pickRuleBasedClips', () => {
  it('picks non-overlapping whole-ayah windows matching target duration without AI', () => {
    const segs = [
      seg('a1', 1, 0, 18000),
      seg('a2', 2, 18800, 36000),
      seg('a3', 3, 37000, 55000),
      seg('a4', 4, 56000, 76000),
      seg('a5', 5, 76800, 95000)
    ]
    const clips = pickRuleBasedClips(segs, 96000, { minSec: 30, maxSec: 60, count: 3 })
    expect(clips.length).toBeGreaterThanOrEqual(2)
    expect(clips.every((c) => c.source === 'rule')).toBe(true)
    expect(formatClipVerseLabel(segs, clips[0].fromSegIdx, clips[0].toSegIdx)).toMatch(/^QS 67:/)
  })

  it('returns one fallback candidate when the entire recording is shorter than minSec', () => {
    const segs = [seg('a1', 1, 0, 8000), seg('a2', 2, 8500, 16000)]
    const clips = pickRuleBasedClips(segs, 16500, { minSec: 30, maxSec: 60, count: 3 })
    expect(clips).toHaveLength(1)
    expect(clips[0].fromSegIdx).toBe(0)
    expect(clips[0].toSegIdx).toBe(1)
  })
})
