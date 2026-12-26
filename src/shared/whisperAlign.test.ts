import { describe, expect, it } from 'vitest'
import type { Verse } from './types'
import { alignWhisperToVerses, detectSurahFromWords, extractTimedTokens, normalizeArabic, tokenSimilarity } from './whisperAlign'

const FATIHAH: Verse[] = [
  { surah: 1, ayah: 1, words: ['بِسْمِ', 'اللَّهِ', 'الرَّحْمَٰنِ', 'الرَّحِيمِ'] },
  { surah: 1, ayah: 2, words: ['الْحَمْدُ', 'لِلَّهِ', 'رَبِّ', 'الْعَالَمِينَ'] },
  { surah: 1, ayah: 3, words: ['الرَّحْمَٰنِ', 'الرَّحِيمِ'] }
]

describe('whisperAlign', () => {
  it('normalizes harakat, alif variants, and tatweel without altering originals', () => {
    expect(normalizeArabic('بِسْمِ اللَّهِ الرَّحْمَٰنِ')).toBe('بسم الله الرحمن')
    expect(normalizeArabic('إِيَّاكَ أَنْعَمْتَ')).toBe('اياك انعمت')
    expect(tokenSimilarity('الرحمن', 'الرحمن')).toBe(1)
    expect(tokenSimilarity('العالمين', 'العلمين')).toBeGreaterThan(0.8)
  })

  it('extracts timed tokens from segment text when word timestamps are absent', () => {
    const tokens = extractTimedTokens({
      segments: [{ text: 'الْحَمْدُ لِلَّهِ رَبِّ', start: 2, end: 5 }]
    })
    expect(tokens).toHaveLength(3)
    expect(tokens[0].startMs).toBe(2000)
    expect(tokens[2].endMs).toBe(5000)
    expect(tokens[0].norm).toBe('الحمد')
  })

  it('aligns Whisper word timestamps to canonical Quran verses and detects leading isti’adzah', () => {
    const transcript = {
      words: [
        { word: 'أعوذ', start: 0.0, end: 0.4 },
        { word: 'بالله', start: 0.4, end: 0.9 },
        { word: 'من', start: 0.9, end: 1.2 },
        { word: 'الشيطان', start: 1.2, end: 1.8 },
        { word: 'الرجيم', start: 1.8, end: 2.5 },
        { word: 'بسم', start: 3.0, end: 3.4 },
        { word: 'الله', start: 3.4, end: 3.8 },
        { word: 'الرحمن', start: 3.8, end: 4.5 },
        { word: 'الرحيم', start: 4.5, end: 5.2 },
        { word: 'الحمد', start: 5.8, end: 6.3 },
        { word: 'لله', start: 6.3, end: 6.8 },
        { word: 'رب', start: 6.8, end: 7.2 },
        { word: 'العالمين', start: 7.2, end: 8.1 },
        { word: 'الرحمن', start: 8.5, end: 9.2 },
        { word: 'الرحيم', start: 9.2, end: 10.0 }
      ]
    }
    const out = alignWhisperToVerses(transcript, FATIHAH)
    expect(out.segments.map((s) => (s.kind === 'ayah' ? `${s.surah}:${s.ayah}` : s.kind))).toEqual([
      'istiadzah',
      '1:1',
      '1:2',
      '1:3'
    ])
    expect(out.detected).toEqual({ surah: 1, from: 1, to: 3 })
    expect(out.segments[1].words).toHaveLength(4)
    expect(out.segments[1].startMs).toBe(3000)
    expect(out.segments[3].endMs).toBe(10000)
  })

  it('detects surah from opening words even after basmalah', () => {
    const tokens = extractTimedTokens({
      words: [
        { word: 'بسم', start: 0, end: 0.4 },
        { word: 'الله', start: 0.4, end: 0.8 },
        { word: 'الرحمن', start: 0.8, end: 1.2 },
        { word: 'الرحيم', start: 1.2, end: 1.6 },
        { word: 'قل', start: 2.0, end: 2.3 },
        { word: 'هو', start: 2.3, end: 2.6 },
        { word: 'الله', start: 2.6, end: 3.0 },
        { word: 'احد', start: 3.0, end: 3.5 }
      ]
    })
    const detected = detectSurahFromWords(tokens, [
      { surah: 1, words: ['بِسْمِ', 'اللَّهِ', 'الرَّحْمَٰنِ', 'الرَّحِيمِ', 'الْحَمْدُ', 'لِلَّهِ'] },
      { surah: 112, words: ['قُلْ', 'هُوَ', 'اللَّهُ', 'أَحَدٌ'] }
    ])
    expect(detected).toBe(112)
  })
})
