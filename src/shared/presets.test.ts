import { describe, expect, it } from 'vitest'
import { applyPresetState, PRESETS, presetById, sanitizePresetBackground, type CustomPreset } from './presets'
import { DEFAULT_STYLE } from './style'
import type { Background } from './types'

const HEX = /^#[0-9A-F]{6}$/i

describe('presets', () => {
  it('has twelve presets with unique ids', () => {
    expect(PRESETS).toHaveLength(12)
    expect(new Set(PRESETS.map((p) => p.id)).size).toBe(PRESETS.length)
  })

  it('contains the default preset, and the default style equals it', () => {
    expect(presetById(DEFAULT_STYLE.presetId)?.style).toEqual(DEFAULT_STYLE)
  })

  it('fills every style field with a valid value', () => {
    const keys = Object.keys(DEFAULT_STYLE).sort()
    for (const p of PRESETS) {
      expect(p.name.length, p.id).toBeGreaterThan(0)
      expect(p.description.length, p.id).toBeGreaterThan(0)
      expect(Object.keys(p.style).sort(), p.id).toEqual(keys)
      expect(p.style.presetId).toBe(p.id)
      for (const [k, v] of Object.entries(p.style)) {
        expect(v, `${p.id}.${k}`).not.toBeUndefined()
        if (k.endsWith('Color')) expect(v, `${p.id}.${k}`).toMatch(HEX)
      }
      expect(p.style.arabicSize).toBeGreaterThan(0)
      expect(p.style.maxWidth).toBeGreaterThan(0)
      expect(p.style.maxWidth).toBeLessThanOrEqual(1)
      for (const k of ['inactiveOpacity', 'boxOpacity'] as const) {
        expect(p.style[k]).toBeGreaterThanOrEqual(0)
        expect(p.style[k]).toBeLessThanOrEqual(1)
      }
      expect(p.background.kind).toBe('color')
      expect(p.background.color).toMatch(HEX)
      expect(p.background.assetId).toBeNull()
    }
  })
})

describe('custom preset helpers', () => {
  it('strips media from saved preset backgrounds while preserving motion settings', () => {
    const imageBg: Background = { kind: 'image', color: '#112233', assetId: 'asset-1', dim: 0.4, blur: 6 }
    expect(sanitizePresetBackground(imageBg)).toEqual({ kind: 'color', color: '#112233', assetId: null, dim: 0.4, blur: 6 })

    const motionBg: Background = {
      kind: 'motion',
      motion: { type: 'aurora', colorA: '#111111', colorB: '#222222', speed: 1 },
      color: '#111111',
      assetId: 'should-clear',
      dim: 0.2,
      blur: 0
    }
    expect(sanitizePresetBackground(motionBg)).toEqual({
      kind: 'motion',
      motion: { type: 'aurora', colorA: '#111111', colorB: '#222222', speed: 1 },
      color: '#111111',
      assetId: null,
      dim: 0.2,
      blur: 0
    })
  })

  it('applies custom preset full style while keeping existing media backgrounds', () => {
    const custom: CustomPreset = {
      id: 'custom:1',
      name: 'Emas',
      description: '',
      custom: true,
      createdAt: 1,
      updatedAt: 2,
      style: { ...DEFAULT_STYLE, presetId: 'custom:1', separator: true, separatorStyle: 'star', arabicColor: '#FDE68A' },
      background: {
        kind: 'motion',
        motion: { type: 'waves', colorA: '#090D16', colorB: '#1E293B', speed: 0.8 },
        color: '#090D16',
        assetId: null,
        dim: 0.5,
        blur: 2
      }
    }

    const fromColor = applyPresetState(custom, DEFAULT_STYLE, { kind: 'color', color: '#000000', assetId: null, dim: 0, blur: 0 })
    expect(fromColor.style.separator).toBe(true)
    expect(fromColor.style.separatorStyle).toBe('star')
    expect(fromColor.style.presetId).toBe('custom:1')
    expect(fromColor.background.kind).toBe('motion')
    expect(fromColor.background.motion?.type).toBe('waves')

    const fromVideo = applyPresetState(custom, DEFAULT_STYLE, { kind: 'video', color: '#000000', assetId: 'vid-1', dim: 0.1, blur: 0 })
    expect(fromVideo.background.kind).toBe('video')
    expect(fromVideo.background.assetId).toBe('vid-1')
    expect(fromVideo.background.dim).toBe(0.5)
    expect(fromVideo.background.blur).toBe(2)
  })

  it('keeps separator style and user overrides when applying a built-in preset', () => {
    const curStyle = { ...DEFAULT_STYLE, separator: true, separatorStyle: 'double' as const, separatorColor: '#FFFFFF' }
    const next = applyPresetState(PRESETS[1], curStyle, { kind: 'color', color: '#101114', assetId: null, dim: 0.2, blur: 0 })
    expect(next.style.presetId).toBe(PRESETS[1].id)
    expect(next.style.separator).toBe(true)
    expect(next.style.separatorStyle).toBe('double')
    expect(next.style.separatorColor).toBe('#FFFFFF')
  })
})
