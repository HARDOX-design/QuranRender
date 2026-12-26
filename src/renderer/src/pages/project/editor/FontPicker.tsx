import { useEffect, useId, useRef, useState } from 'react'
import { t } from '@shared/i18n'
import { BASMALAH_GLYPH_MAX } from '@shared/style'
import { ensureFonts, FAMILY, type FontSpec } from '@video/fonts'
import { Icon } from '../../../components/ui'

export interface FontOption<T extends string> {
  value: T
  label: string
  meta?: string
  sample?: string
  dir?: 'rtl' | 'ltr'
  fontFamily?: string
  fontWeight?: number
  fontFeatureSettings?: string
}

/** Custom accessible single-column dropdown that renders each option's sample text in its real font. */
export function FontPreviewSelect<T extends string>({
  label,
  value,
  options,
  onChange,
  preloadFonts
}: {
  label: string
  value: T
  options: ReadonlyArray<FontOption<T>>
  onChange: (value: T) => void
  preloadFonts?: FontSpec[]
}) {
  const [open, setOpen] = useState(false)
  const [ready, setReady] = useState(!preloadFonts?.length)
  const rootRef = useRef<HTMLDivElement>(null)
  const labelId = useId()
  const active = options.find((o) => o.value === value) ?? options[0]

  useEffect(() => {
    if (!preloadFonts?.length) return
    let live = true
    void ensureFonts('studio://fonts/', preloadFonts).then(
      () => live && setReady(true),
      () => live && setReady(true)
    )
    return () => {
      live = false
    }
  }, [preloadFonts])

  useEffect(() => {
    if (!open) return
    const onPointer = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    window.addEventListener('pointerdown', onPointer)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('pointerdown', onPointer)
      window.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <div className="ed-row ed-row--wide fp" ref={rootRef}>
      <span className="ed-row__lbl" id={labelId}>
        {label}
      </span>
      <button
        type="button"
        className="fp-trigger"
        aria-labelledby={labelId}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="fp-trigger__main">
          <span className="fp-trigger__label">{active.label}</span>
          {active.meta && <small className="fp-trigger__meta">{active.meta}</small>}
        </span>
        <Icon name="chevron-down" size="sm" />
      </button>
      {open && (
        <div className="fp-pop" role="listbox" aria-label={label}>
          {options.map((opt) => {
            const selected = opt.value === value
            return (
              <button
                key={opt.value}
                type="button"
                role="option"
                aria-selected={selected}
                className={selected ? 'fp-opt is-selected' : 'fp-opt'}
                onClick={() => {
                  onChange(opt.value)
                  setOpen(false)
                }}
              >
                <span className="fp-opt__head">
                  <span className="fp-opt__label">
                    {opt.label}
                    {opt.meta && <small className="fp-opt__meta">{opt.meta}</small>}
                  </span>
                  {selected && <Icon name="check" size="sm" />}
                </span>
                {opt.sample && (
                  <span
                    dir={opt.dir ?? 'auto'}
                    className="fp-opt__sample"
                    style={
                      ready && opt.fontFamily
                        ? {
                            fontFamily: `"${opt.fontFamily}", serif`,
                            fontWeight: opt.fontWeight ?? 400,
                            fontFeatureSettings: opt.fontFeatureSettings
                          }
                        : undefined
                    }
                  >
                    {opt.sample}
                  </span>
                )}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

const BASMALAH_INDICES = Array.from({ length: BASMALAH_GLYPH_MAX }, (_, i) => i + 1)

/** Single-column dropdown picker for Elgharib Basmalah calligraphy glyphs (1–122). */
export function BasmalahGlyphSelect({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  const [open, setOpen] = useState(false)
  const [ready, setReady] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const labelId = useId()
  const numId = useId()

  useEffect(() => {
    let live = true
    void ensureFonts('studio://fonts/', [{ family: FAMILY.basmalah, file: 'Basmalah-1-to-122.ttf' }]).then(
      () => live && setReady(true),
      () => live && setReady(true)
    )
    return () => {
      live = false
    }
  }, [])

  useEffect(() => {
    if (!open) return
    const active = listRef.current?.querySelector<HTMLElement>('[aria-selected="true"]')
    active?.scrollIntoView({ block: 'nearest' })
    const onPointer = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    window.addEventListener('pointerdown', onPointer)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('pointerdown', onPointer)
      window.removeEventListener('keydown', onKey)
    }
  }, [open])

  const glyphStyle = ready
    ? ({ fontFamily: `"${FAMILY.basmalah}"`, fontFeatureSettings: '"liga" 1' } as const)
    : undefined

  return (
    <div className="ed-row ed-row--wide fp" ref={rootRef}>
      <span className="ed-row__lbl" id={labelId}>
        {t('Kaligrafi')}
      </span>
      <button
        type="button"
        className="fp-trigger fp-trigger--basmalah"
        aria-labelledby={labelId}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="fp-trigger__basmalah">
          <span dir="ltr" className="fp-basmalah-glyph" style={glyphStyle}>
            {ready ? String(value) : '…'}
          </span>
          <small className="fp-trigger__meta">#{value}</small>
        </span>
        <Icon name="chevron-down" size="sm" />
      </button>
      {open && (
        <div className="fp-pop fp-pop--basmalah">
          <div className="fp-jump">
            <label htmlFor={numId} className="fp-jump__lbl">
              {t('Nomor (1–122)')}
            </label>
            <span className="qr-field">
              <input
                id={numId}
                type="number"
                min={1}
                max={BASMALAH_GLYPH_MAX}
                value={value}
                onChange={(e) => {
                  const n = Math.min(BASMALAH_GLYPH_MAX, Math.max(1, Math.round(Number(e.target.value) || 1)))
                  onChange(n)
                }}
              />
            </span>
          </div>
          <div className="fp-list" ref={listRef} role="listbox" aria-label={t('Pilih kaligrafi Basmalah')}>
            {BASMALAH_INDICES.map((idx) => {
              const selected = idx === value
              return (
                <button
                  key={idx}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  className={selected ? 'fp-opt fp-opt--basmalah is-selected' : 'fp-opt fp-opt--basmalah'}
                  onClick={() => {
                    onChange(idx)
                    setOpen(false)
                  }}
                >
                  <span className="fp-opt__num">#{idx}</span>
                  <span dir="ltr" className="fp-basmalah-glyph fp-basmalah-glyph--lg" style={glyphStyle}>
                    {ready ? String(idx) : '…'}
                  </span>
                  {selected && <Icon name="check" size="sm" />}
                </button>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}
