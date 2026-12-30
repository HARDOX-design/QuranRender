import { describe, expect, it } from 'vitest'
import { DEFAULT_STYLE } from './style'
import type { Overlay, Project, Segment } from './types'
import { SAFE_AREA, marginOf } from './placement'
import { canvasSize } from './video'
import { adaptBackgroundForRange, adaptProjectForRepurpose, coverageFromSegments, reanchorOverlay, reframeSummary, shiftOverlays } from './reframe'

function baseProject(): Project {
  return {
    id: 'p1',
    title: 'Al-Mulk Full',
    step: 4,
    status: 'exported',
    aspect: '16:9',
    surah: 67,
    ayahFrom: 1,
    ayahTo: 30,
    reciter: 'Mishary',
    script: 'kemenag',
    editions: ['id.kemenag'],
    sourceAssetId: 'src-1',
    segments: [
      { id: 's1', kind: 'ayah', surah: 67, ayah: 1, wordFrom: 1, wordTo: 8, startMs: 1000, endMs: 8000, confidence: 1, source: 'aligner', words: [], translations: [] },
      { id: 's2', kind: 'ayah', surah: 67, ayah: 2, wordFrom: 1, wordTo: 12, startMs: 9000, endMs: 20000, confidence: 1, source: 'aligner', words: [], translations: [] },
      { id: 's3', kind: 'ayah', surah: 67, ayah: 3, wordFrom: 1, wordTo: 10, startMs: 21000, endMs: 31000, confidence: 1, source: 'aligner', words: [], translations: [] }
    ],
    style: { ...DEFAULT_STYLE },
    background: { kind: 'source', color: '#101114', assetId: null, dim: 0.35, blur: 0 },
    overlays: [],
    thumbnail: { title: 'Al-Mulk', subtitle: 'Full', position: 'center', accent: '#FACC15', dim: 0.4, assetId: null },
    publish: { youtube: { title: 'Old', body: 'Body', hashtags: '#quran' } },
    createdAt: 100,
    updatedAt: 200
  }
}

describe('reanchorOverlay', () => {
  it('preserves visual safe-area margin when re-anchoring edge-pinned overlay from 16:9 to 9:16', () => {
    const o: Overlay = {
      id: 'ov1',
      kind: 'qari',
      text: '',
      assetId: null,
      x: 0.1,
      y: 0.9,
      anchorX: 0,
      anchorY: 1,
      size: 0.04,
      color: '#ffffff',
      opacity: 1,
      startMs: 0,
      endMs: null
    }
    const oldMargin = marginOf(o, SAFE_AREA['16:9'], canvasSize('16:9', 1080))
    const next = reanchorOverlay(o, '16:9', '9:16')
    const newMargin = marginOf(next, SAFE_AREA['9:16'], canvasSize('9:16', 1080))
    expect(newMargin).toBeCloseTo(oldMargin, 3)
    expect(next.y).toBeLessThan(1 - SAFE_AREA['9:16'].bottom)
  })

  it('clamps centered overlays within the target safe area', () => {
    const o: Overlay = {
      id: 'ov2',
      kind: 'cta',
      text: 'Follow',
      assetId: null,
      x: 0.5,
      y: 0.91,
      anchorX: 0.5,
      anchorY: 0.5,
      size: 0.03,
      color: '#ffffff',
      opacity: 1,
      startMs: 0,
      endMs: null
    }
    const next = reanchorOverlay(o, '16:9', '9:16')
    expect(next.y).toBeCloseTo(1 - SAFE_AREA['9:16'].bottom, 5)
  })
})

describe('shiftOverlays', () => {
  it('shifts timed overlays and keeps endMs: null overlays spanning to end of clip', () => {
    const overlays: Overlay[] = [
      { id: 'a', kind: 'progress', text: '', assetId: null, x: 0.5, y: 0.95, size: 0.01, color: '#fff', opacity: 1, startMs: 0, endMs: null },
      { id: 'b', kind: 'text', text: 'Early', assetId: null, x: 0.5, y: 0.2, size: 0.04, color: '#fff', opacity: 1, startMs: 0, endMs: 5000 },
      { id: 'c', kind: 'text', text: 'Middle', assetId: null, x: 0.5, y: 0.2, size: 0.04, color: '#fff', opacity: 1, startMs: 10000, endMs: 18000 }
    ]
    const shifted = shiftOverlays(overlays, 40000, { fromMs: 8500, toMs: 20500 })
    expect(shifted.map((o) => o.id)).toEqual(['a', 'c'])
    expect(shifted[0]).toMatchObject({ startMs: 0, endMs: null })
    expect(shifted[1]).toMatchObject({ startMs: 1500, endMs: 9500 })
  })
})

describe('adaptBackgroundForRange', () => {
  it('redistributes multi-background clip timings evenly over the clip duration', () => {
    const bg = adaptBackgroundForRange(
      {
        kind: 'multi',
        color: '#000',
        assetId: null,
        dim: 0.3,
        blur: 0,
        clips: [
          { id: 'c1', kind: 'image', assetId: 'a1', startMs: 0, endMs: 30000 },
          { id: 'c2', kind: 'video', assetId: 'a2', startMs: 30000, endMs: 60000 }
        ]
      },
      20000
    )
    expect(bg.clips).toEqual([
      { id: 'c1', kind: 'image', assetId: 'a1', startMs: 0, endMs: 10000 },
      { id: 'c2', kind: 'video', assetId: 'a2', startMs: 10000, endMs: 20000 }
    ])
  })
})

describe('coverageFromSegments', () => {
  it('extracts surah and ayah range from segments', () => {
    const segs: Segment[] = [
      { id: 's2', kind: 'ayah', surah: 67, ayah: 5, wordFrom: 1, wordTo: 5, startMs: 0, endMs: 5000, confidence: 1, source: 'aligner', words: [], translations: [] },
      { id: 's3', kind: 'ayah', surah: 67, ayah: 7, wordFrom: 1, wordTo: 5, startMs: 5000, endMs: 10000, confidence: 1, source: 'aligner', words: [], translations: [] }
    ]
    expect(coverageFromSegments(segs, { surah: 1, ayahFrom: 1, ayahTo: 7 })).toEqual({ surah: 67, ayahFrom: 5, ayahTo: 7 })
  })
})

describe('adaptProjectForRepurpose', () => {
  it('produces a self-contained child project for a trimmed 9:16 clip', () => {
    const src = { ...baseProject(), collection: 'Live Streaming', pinned: true, archived: true }
    src.overlays = [
      { id: 'o1', kind: 'qari', text: '', assetId: null, x: 0.1, y: 0.9, anchorX: 0, anchorY: 1, size: 0.04, color: '#fff', opacity: 1, startMs: 0, endMs: null }
    ]
    const child = adaptProjectForRepurpose(src, {
      id: 'child-1',
      title: 'QS Al-Mulk 2-3',
      targetAspect: '9:16',
      durationMs: 35000,
      range: { fromMs: 8850, toMs: 31300 },
      sourceAssetId: 'trimmed-1',
      reason: 'Tentang penciptaan langit',
      now: 999
    })

    expect(child.id).toBe('child-1')
    expect(child.aspect).toBe('9:16')
    expect(child.step).toBe(4)
    expect(child.status).toBe('editing')
    expect(child.sourceAssetId).toBe('trimmed-1')
    expect(child.surah).toBe(67)
    expect(child.ayahFrom).toBe(2)
    expect(child.ayahTo).toBe(3)
    expect(child.segments).toHaveLength(2)
    expect(child.segments[0].startMs).toBe(150)
    expect(child.thumbnail).toBeUndefined()
    expect(child.publish).toBeUndefined()
    expect(child.collection).toBe('Live Streaming')
    expect(child.pinned).toBe(false)
    expect(child.archived).toBe(false)
    expect(child.repurpose).toEqual({
      parentProjectId: 'p1',
      parentTitle: 'Al-Mulk Full',
      fromMs: 8850,
      toMs: 31300,
      reason: 'Tentang penciptaan langit'
    })
  })

  it('summarizes reframe effects accurately', () => {
    const src = baseProject()
    src.overlays = [
      { id: 'o1', kind: 'progress', text: '', assetId: null, x: 0.5, y: 0.95, size: 0.01, color: '#fff', opacity: 1, startMs: 0, endMs: null }
    ]
    expect(reframeSummary(src, '9:16')).toEqual({ overlayCount: 1, backgroundWillCrop: true })
    expect(reframeSummary(src, '16:9')).toEqual({ overlayCount: 1, backgroundWillCrop: false })
  })
})
