import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { msg, t } from '@shared/i18n'
import { applyPresetState, PRESETS, type CustomPreset, type Preset } from '@shared/presets'
import { SEPARATOR_MIN_WIDTH, SEPARATOR_STYLES, type SeparatorStyle } from '@shared/separator'
import {
  DEFAULT_STYLE,
  TRANSLATION_FONTS,
  type ArabicFont,
  type BasmalahStyle,
  type StyleSettings,
  type SurahNameStyle,
  type TranslationFont
} from '@shared/style'
import { FAMILY, TRANSLATION_FONT_META, type FontSpec } from '@video/fonts'
import { Separator } from '@video/Separator'
import { LookThumb } from '../../../components/LookThumb'
import { Icon, Segmented, Sheet } from '../../../components/ui'
import { errorText } from '../../../lib/format'
import { confirmDialog, toast } from '../../../store/app'
import { useProject } from '../../../store/project'
import { ColorRow, SelectRow, setStyle, Slider, SwitchRow } from './controls'
import { BasmalahGlyphSelect, FontPreviewSelect, type FontOption } from './FontPicker'

const HIGHLIGHTS: { value: StyleSettings['highlight']; label: string }[] = [
  { value: 'none', label: msg('Tanpa sorotan') },
  { value: 'color', label: msg('Warna') },
  { value: 'glow', label: msg('Cahaya') },
  { value: 'underline', label: msg('Garis bawah') },
  { value: 'box', label: msg('Kotak') }
]

const ARABIC_SAMPLE = 'بِسْمِ اللَّهِ الرَّحْمَٰنِ'
const TRANSLATION_SAMPLE = 'Dengan nama Allah Yang Maha Pengasih'

const ARABIC_FONT_OPTIONS: FontOption<ArabicFont>[] = [
  { value: 'auto', label: msg('Otomatis (sesuai naskah)'), sample: ARABIC_SAMPLE, dir: 'rtl', fontFamily: FAMILY.lpmq },
  { value: 'lpmq', label: 'LPMQ Isep Misbah', meta: 'Kemenag', sample: ARABIC_SAMPLE, dir: 'rtl', fontFamily: FAMILY.lpmq },
  { value: 'hafs', label: 'KFGQPC Hafs', meta: 'Uthmani', sample: ARABIC_SAMPLE, dir: 'rtl', fontFamily: FAMILY.hafs },
  { value: 'scheherazade', label: 'Scheherazade New', meta: 'OFL', sample: ARABIC_SAMPLE, dir: 'rtl', fontFamily: FAMILY.scheherazade },
  { value: 'amiri', label: 'Amiri', meta: 'OFL', sample: ARABIC_SAMPLE, dir: 'rtl', fontFamily: FAMILY.amiri }
]

const ARABIC_PRELOAD: FontSpec[] = [
  { family: FAMILY.lpmq, file: 'LPMQ.ttf' },
  { family: FAMILY.hafs, file: 'Hafs.ttf' },
  { family: FAMILY.scheherazade, file: 'ScheherazadeNew-Regular.ttf' },
  { family: FAMILY.amiri, file: 'Amiri-Regular.ttf', weight: '400' }
]

const SURAH_STYLE_OPTIONS: FontOption<SurahNameStyle>[] = [
  { value: 'amiri', label: msg('Klasik (Amiri)'), sample: 'سورة الفاتحة', dir: 'rtl', fontFamily: FAMILY.amiri, fontWeight: 700 },
  { value: 'calligraphy', label: msg('Kaligrafi Surah'), sample: '001', dir: 'ltr', fontFamily: FAMILY.surahs, fontFeatureSettings: '"liga" 1, "rlig" 1' },
  { value: 'ruqaa', label: msg('Khat Ruqaa'), sample: 'سورة الفاتحة', dir: 'rtl', fontFamily: FAMILY.ruqaa, fontWeight: 700 },
  { value: 'kufi', label: msg('Khat Kufi'), sample: 'سورة الفاتحة', dir: 'rtl', fontFamily: FAMILY.kufi, fontWeight: 700 }
]

const SURAH_PRELOAD: FontSpec[] = [
  { family: FAMILY.amiri, file: 'Amiri-Bold.ttf', weight: '700' },
  { family: FAMILY.surahs, file: 'Surahs.ttf' },
  { family: FAMILY.ruqaa, file: 'ArefRuqaa-Bold.ttf', weight: '700' },
  { family: FAMILY.kufi, file: 'ReemKufi-Variable.ttf', weight: '400 700' }
]

const TRANSLATION_META: Record<TranslationFont, string> = {
  Inter: 'sans',
  'Plus Jakarta Sans': 'sans',
  Poppins: 'sans',
  Nunito: 'sans',
  Amiri: 'serif',
  Lora: 'serif',
  Merriweather: 'serif',
  'Playfair Display': 'serif'
}

const TRANSLATION_PRELOAD: FontSpec[] = [
  { family: FAMILY.inter, file: 'Inter-Variable.ttf', weight: '100 900' },
  { family: FAMILY.amiri, file: 'Amiri-Regular.ttf', weight: '400' },
  ...TRANSLATION_FONTS.flatMap((f) => {
    const m = TRANSLATION_FONT_META[f]
    return m?.file ? [{ family: m.family, file: m.file, weight: m.weight }] : []
  })
]

function AccordionSection({ title, meta, defaultOpen = false, children }: { title: string; meta?: string; defaultOpen?: boolean; children: ReactNode }) {
  return (
    <details className="qr-group ed-group" open={defaultOpen}>
      <summary>
        <Icon name="chevron-down" size="sm" />
        <span className="ed-group__title">{title}</span>
        {meta && <span className="ed-group__meta">{meta}</span>}
      </summary>
      <div className="ed-group__body">{children}</div>
    </details>
  )
}

function SeparatorStyleSelect({ value, onChange }: { value: SeparatorStyle; onChange: (v: SeparatorStyle) => void }) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const labelId = useId()
  const active = SEPARATOR_STYLES.find((s) => s.id === value) ?? SEPARATOR_STYLES[0]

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
        {t('Gaya pemisah')}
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
          <span className="fp-trigger__label">{t(active.label)}</span>
        </span>
        <Icon name="chevron-down" size="sm" />
      </button>
      {open && (
        <div className="fp-pop" role="listbox" aria-label={t('Gaya pemisah')}>
          {SEPARATOR_STYLES.map((opt) => {
            const selected = opt.id === value
            return (
              <button
                key={opt.id}
                type="button"
                role="option"
                aria-selected={selected}
                className={selected ? 'fp-opt is-selected' : 'fp-opt'}
                onClick={() => {
                  onChange(opt.id)
                  setOpen(false)
                }}
              >
                <span className="fp-opt__head">
                  <span className="fp-opt__label">{t(opt.label)}</span>
                  {selected && <Icon name="check" size="sm" />}
                </span>
                <span className="fp-sep-preview">
                  <Separator width={180} height={18} color="currentColor" variant={opt.id} />
                </span>
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

function applyPreset(p: Preset | CustomPreset): void {
  const cur = useProject.getState().project
  if (!cur) return
  useProject.getState().update(applyPresetState(p, cur.style, cur.background))
}

export function StylePanel() {
  const style = useProject((s) => s.project!.style)
  const background = useProject((s) => s.project!.background)
  const script = useProject((s) => s.project!.script)
  const isDua = useProject((s) => !!s.project?.dua)
  const basmalahStyle = style.basmalahStyle ?? 'text'
  const [customPresets, setCustomPresets] = useState<CustomPreset[]>([])
  const [saveOpen, setSaveOpen] = useState(false)
  const [presetName, setPresetName] = useState('')
  const [savingPreset, setSavingPreset] = useState(false)
  const presetNameId = useId()

  useEffect(() => {
    let live = true
    void window.api.presets.list().then(
      (list) => live && setCustomPresets(list),
      () => undefined
    )
    return () => {
      live = false
    }
  }, [])

  const activeCustom = customPresets.find((p) => p.id === style.presetId)
  const activePreset = PRESETS.find((p) => p.id === style.presetId)
  const activeHighlight = HIGHLIGHTS.find((h) => h.value === style.highlight)
  const activeArabicFont = ARABIC_FONT_OPTIONS.find((o) => o.value === (style.arabicFont ?? 'auto'))
  const sepVariant: SeparatorStyle = style.separatorStyle ?? 'ornament'
  const activeSepStyle = SEPARATOR_STYLES.find((s) => s.id === sepVariant) ?? SEPARATOR_STYLES[0]
  const hasBox = style.boxOpacity > 0

  const saveNewPreset = async () => {
    const trimmed = presetName.trim()
    if (!trimmed) return
    setSavingPreset(true)
    try {
      const saved = await window.api.presets.save({ name: trimmed, style, background })
      setCustomPresets((list) => [saved, ...list.filter((x) => x.id !== saved.id)])
      setStyle({ presetId: saved.id })
      setPresetName('')
      setSaveOpen(false)
      toast('success', t('Preset "{name}" disimpan.', { name: saved.name }))
    } catch (e) {
      toast('error', errorText(e))
    } finally {
      setSavingPreset(false)
    }
  }

  const updateActiveCustom = async () => {
    if (!activeCustom) return
    setSavingPreset(true)
    try {
      const saved = await window.api.presets.save({ id: activeCustom.id, name: activeCustom.name, style, background })
      setCustomPresets((list) => [saved, ...list.filter((x) => x.id !== saved.id)])
      toast('success', t('Preset "{name}" diperbarui.', { name: saved.name }))
    } catch (e) {
      toast('error', errorText(e))
    } finally {
      setSavingPreset(false)
    }
  }

  const removeCustom = async (p: CustomPreset) => {
    const ok = await confirmDialog({
      title: t('Hapus preset?'),
      body: t('Preset "{name}" akan dihapus dari daftar preset tersimpan Anda.', { name: p.name }),
      confirmLabel: t('Hapus'),
      danger: true
    })
    if (!ok) return
    try {
      await window.api.presets.remove(p.id)
      setCustomPresets((list) => list.filter((x) => x.id !== p.id))
      toast('success', t('Preset "{name}" dihapus.', { name: p.name }))
    } catch (e) {
      toast('error', errorText(e))
    }
  }

  const translationOptions = useMemo<FontOption<TranslationFont>[]>(
    () =>
      TRANSLATION_FONTS.map((f) => ({
        value: f,
        label: f,
        meta: TRANSLATION_META[f],
        sample: TRANSLATION_SAMPLE,
        dir: 'ltr',
        fontFamily: TRANSLATION_FONT_META[f].family
      })),
    []
  )

  const arabicOptions = useMemo(
    () => ARABIC_FONT_OPTIONS.map((o) => (o.value === 'auto' ? { ...o, label: t(o.label) } : o)),
    []
  )

  const surahOptions = useMemo(
    () => SURAH_STYLE_OPTIONS.map((o) => ({ ...o, label: t(o.label) })),
    []
  )

  const boxMeta =
    hasBox && style.frame
      ? `${style.boxStyle === 'band' ? t('Pita') : t('Kartu')} · ${t('Bingkai')}`
      : hasBox
        ? style.boxStyle === 'band'
          ? t('Pita')
          : t('Kartu')
        : style.frame
          ? t('Bingkai')
          : t('Nonaktif')

  const labelCount =
    (style.showSurahName ? 1 : 0) +
    (!isDua && style.showArabicAyahNumber ? 1 : 0) +
    (!isDua && style.showReference ? 1 : 0) +
    (style.showReciter ? 1 : 0)

  return (
    <div className="ed-panel-body ed-panel-body--flush">
      <AccordionSection
        title={t('Preset')}
        meta={activeCustom ? activeCustom.name : activePreset ? t(activePreset.name) : undefined}
        defaultOpen
      >
        <div className="preset-bar">
          <button
            type="button"
            className="qr-btn qr-btn--secondary qr-btn--sm"
            disabled={savingPreset}
            onClick={() => {
              setPresetName('')
              setSaveOpen(true)
            }}
          >
            <Icon name="save" size="sm" />
            {t('Simpan preset')}
          </button>
          {activeCustom && (
            <button type="button" className="qr-btn qr-btn--ghost qr-btn--sm" disabled={savingPreset} onClick={() => void updateActiveCustom()}>
              {t('Perbarui')}
            </button>
          )}
        </div>
        {customPresets.length > 0 && (
          <>
            <p className="preset-group-lbl">{t('Preset saya')}</p>
            <div className="preset-grid">
              {customPresets.map((p) => {
                const thumbColor = p.background.kind === 'motion' && p.background.motion ? p.background.motion.colorA : p.background.color
                return (
                  <div key={p.id} className="preset-item">
                    <button
                      type="button"
                      className={p.id === style.presetId ? 'preset-card is-selected' : 'preset-card'}
                      aria-pressed={p.id === style.presetId}
                      title={p.name}
                      onClick={() => applyPreset(p)}
                    >
                      <LookThumb style={p.style} color={thumbColor} />
                      <span className="preset-card__name">{p.name}</span>
                    </button>
                    <button
                      type="button"
                      className="preset-del"
                      aria-label={t('Hapus preset {name}', { name: p.name })}
                      onClick={() => void removeCustom(p)}
                    >
                      <Icon name="trash-2" size="sm" />
                    </button>
                  </div>
                )
              })}
            </div>
            <p className="preset-group-lbl">{t('Preset bawaan')}</p>
          </>
        )}
        <div className="preset-grid">
          {PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              className={p.id === style.presetId ? 'preset-card is-selected' : 'preset-card'}
              aria-pressed={p.id === style.presetId}
              title={t(p.description)}
              onClick={() => applyPreset(p)}
            >
              <LookThumb style={p.style} color={p.background.color} />
              <span className="preset-card__name">{t(p.name)}</span>
            </button>
          ))}
        </div>
      </AccordionSection>

      <AccordionSection title={t('Teks Arab')} meta={script === 'qpc' ? 'QPC' : activeArabicFont ? (activeArabicFont.value === 'auto' ? t('Otomatis') : activeArabicFont.label) : undefined} defaultOpen>
        {!isDua && script !== 'qpc' && (
          <FontPreviewSelect
            label={t('Huruf Arab')}
            value={style.arabicFont ?? 'auto'}
            options={arabicOptions}
            preloadFonts={ARABIC_PRELOAD}
            onChange={(v) => setStyle({ arabicFont: v })}
          />
        )}
        {!isDua && script === 'qpc' && <p className="pn-note">{t('Naskah QPC memakai font halaman mushaf asli.')}</p>}
        <Slider label={t('Ukuran')} value={style.arabicSize} min={0.03} max={0.16} step={0.002} format={(v) => (v * 1000).toFixed(0)} onChange={(v) => setStyle({ arabicSize: v }, 'arabicSize')} />
        <ColorRow label={t('Warna')} value={style.arabicColor} onChange={(v) => setStyle({ arabicColor: v }, 'arabicColor')} />
        <Slider label={t('Lebar maks.')} value={style.maxWidth} min={0.4} max={1} step={0.01} onChange={(v) => setStyle({ maxWidth: v }, 'maxWidth')} />
        <SwitchRow label={t('Bayangan')} checked={style.shadow} onChange={(v) => setStyle({ shadow: v })} />
        <div className="ed-row ed-row--wide">
          <span className="ed-row__lbl" id="ed-pos">
            {t('Posisi')}
          </span>
          <Segmented
            labelledBy="ed-pos"
            value={style.position}
            onChange={(v) => setStyle({ position: v })}
            options={[
              { value: 'top', label: t('Atas') },
              { value: 'center', label: t('Tengah') },
              { value: 'bottom', label: t('Bawah') }
            ]}
          />
        </div>
      </AccordionSection>

      {!isDua && (
        <AccordionSection
          title={t('Basmalah')}
          meta={basmalahStyle === 'calligraphy' ? `${t('Kaligrafi')} #${style.basmalahGlyph ?? 1}` : t('Ikuti teks ayat')}
        >
          <SelectRow<BasmalahStyle>
            label={t('Gaya Basmalah')}
            value={basmalahStyle}
            options={[
              { value: 'text', label: t('Ikuti teks ayat') },
              { value: 'calligraphy', label: t('Kaligrafi') }
            ]}
            onChange={(v) => setStyle({ basmalahStyle: v })}
          />
          {basmalahStyle === 'calligraphy' && (
            <>
              <BasmalahGlyphSelect value={style.basmalahGlyph ?? 1} onChange={(v) => setStyle({ basmalahGlyph: v }, 'basmalahGlyph')} />
              <Slider
                label={t('Ukuran')}
                value={style.basmalahSize ?? DEFAULT_STYLE.basmalahSize ?? 0.11}
                min={0.05}
                max={0.24}
                step={0.002}
                format={(v) => (v * 1000).toFixed(0)}
                onChange={(v) => setStyle({ basmalahSize: v }, 'basmalahSize')}
              />
              <p className="pn-note">{t('Berlaku untuk segmen basmalah. Mode kaligrafi tampil utuh tanpa sorotan per kata.')}</p>
            </>
          )}
        </AccordionSection>
      )}

      <AccordionSection title={t('Sorotan kata')} meta={isDua || style.highlight === 'none' ? t('Nonaktif') : activeHighlight ? t(activeHighlight.label) : undefined}>
        {isDua ? (
          <p className="pn-note">{t('Sorotan per kata tidak dipakai untuk doa.')}</p>
        ) : (
          <>
            <SelectRow label={t('Gaya')} value={style.highlight} options={HIGHLIGHTS.map((h) => ({ ...h, label: t(h.label) }))} onChange={(v) => setStyle({ highlight: v })} />
            {style.highlight !== 'none' && (
              <>
                <ColorRow label={t('Warna sorotan')} value={style.highlightColor} onChange={(v) => setStyle({ highlightColor: v }, 'highlightColor')} />
                <Slider label={t('Kata lain')} value={style.inactiveOpacity} min={0.2} max={1} step={0.01} onChange={(v) => setStyle({ inactiveOpacity: v }, 'inactiveOpacity')} />
                <p className="pn-note">{t('Sorotan muncul pada segmen yang memiliki waktu per kata.')}</p>
              </>
            )}
          </>
        )}
      </AccordionSection>

      <AccordionSection title={t('Terjemahan')} meta={style.showTranslation ? style.translationFont : t('Nonaktif')}>
        <SwitchRow label={t('Tampilkan')} checked={style.showTranslation} onChange={(v) => setStyle({ showTranslation: v })} />
        {style.showTranslation && (
          <>
            <FontPreviewSelect
              label={t('Huruf')}
              value={style.translationFont}
              options={translationOptions}
              preloadFonts={TRANSLATION_PRELOAD}
              onChange={(v) => setStyle({ translationFont: v })}
            />
            <Slider label={t('Ukuran')} value={style.translationSize} min={0.015} max={0.07} step={0.001} format={(v) => (v * 1000).toFixed(0)} onChange={(v) => setStyle({ translationSize: v }, 'translationSize')} />
            <ColorRow label={t('Warna')} value={style.translationColor} onChange={(v) => setStyle({ translationColor: v }, 'translationColor')} />
          </>
        )}
      </AccordionSection>

      <AccordionSection title={t('Pemisah')} meta={(style.separator ?? DEFAULT_STYLE.separator) ? t(activeSepStyle.label) : t('Nonaktif')}>
        <SwitchRow label={t('Garis pemisah')} checked={style.separator ?? DEFAULT_STYLE.separator} onChange={(v) => setStyle({ separator: v })} />
        {(style.separator ?? DEFAULT_STYLE.separator) && (
          <>
            <SeparatorStyleSelect value={sepVariant} onChange={(v) => setStyle({ separatorStyle: v })} />
            <ColorRow label={t('Warna')} value={style.separatorColor ?? DEFAULT_STYLE.separatorColor} onChange={(v) => setStyle({ separatorColor: v }, 'separatorColor')} />
            <Slider
              label={t('Panjang')}
              value={style.separatorWidth ?? DEFAULT_STYLE.separatorWidth}
              min={SEPARATOR_MIN_WIDTH}
              max={1}
              step={0.01}
              onChange={(v) => setStyle({ separatorWidth: v }, 'separatorWidth')}
            />
          </>
        )}
        <p className="pn-note">{t('Garis hias di antara ayat dan terjemahan. Ruangnya ikut dihitung dalam tata letak, jadi tidak menimpa teks; ayat yang sudah hampir penuh bisa lebih cepat mengecil atau ditandai terlalu panjang.')}</p>
      </AccordionSection>

      <AccordionSection title={t('Kotak dan bingkai')} meta={boxMeta}>
        <SwitchRow
          label={t('Kotak latar')}
          checked={hasBox}
          onChange={(on) => setStyle({ boxOpacity: on ? Math.max(0.6, style.boxOpacity || 0.6) : 0 })}
        />
        {hasBox && (
          <>
            <Slider
              label={t('Kejelasan')}
              value={style.boxOpacity}
              min={0.05}
              max={1}
              step={0.01}
              format={(v) => `${Math.round(v * 100)}%`}
              onChange={(v) => setStyle({ boxOpacity: v }, 'boxOpacity')}
            />
            <ColorRow label={t('Warna kotak')} value={style.boxColor} onChange={(v) => setStyle({ boxColor: v }, 'boxColor')} />
            <div className="ed-row ed-row--wide">
              <span className="ed-row__lbl" id="ed-box">
                {t('Bentuk')}
              </span>
              <Segmented
                labelledBy="ed-box"
                value={style.boxStyle}
                onChange={(v) => setStyle({ boxStyle: v })}
                options={[
                  { value: 'card', label: t('Kartu') },
                  { value: 'band', label: t('Pita') }
                ]}
              />
            </div>
          </>
        )}
        <SwitchRow label={t('Bingkai')} checked={style.frame} onChange={(v) => setStyle({ frame: v })} />
        {style.frame && <ColorRow label={t('Warna bingkai')} value={style.frameColor} onChange={(v) => setStyle({ frameColor: v }, 'frameColor')} />}
      </AccordionSection>

      <AccordionSection title={t('Keterangan')} meta={labelCount > 0 ? t('{n} aktif', { n: labelCount }) : t('Nonaktif')}>
        <SwitchRow label={isDua ? t('Judul doa') : t('Nama surah')} checked={style.showSurahName} onChange={(v) => setStyle({ showSurahName: v })} />
        {!isDua && style.showSurahName && (
          <>
            <FontPreviewSelect
              label={t('Gaya nama')}
              value={style.surahNameStyle ?? 'amiri'}
              options={surahOptions}
              preloadFonts={SURAH_PRELOAD}
              onChange={(v) => setStyle({ surahNameStyle: v })}
            />
            <Slider
              label={t('Ukuran nama')}
              value={style.surahNameSize ?? 0.055}
              min={0.03}
              max={0.12}
              step={0.002}
              format={(v) => (v * 1000).toFixed(0)}
              onChange={(v) => setStyle({ surahNameSize: v }, 'surahNameSize')}
            />
          </>
        )}
        {!isDua && (
          <>
            <SwitchRow label={t('Nomor ayat Arab')} checked={style.showArabicAyahNumber ?? false} onChange={(v) => setStyle({ showArabicAyahNumber: v })} />
            <SwitchRow label={t('Rujukan ayat (Latin)')} checked={style.showReference} onChange={(v) => setStyle({ showReference: v })} />
          </>
        )}
        <SwitchRow label={t('Nama qari')} checked={style.showReciter} onChange={(v) => setStyle({ showReciter: v })} />
      </AccordionSection>

      <AccordionSection title={t('Transisi')} meta={`${style.fadeMs} ${t('md')}`}>
        <Slider label={t('Pudar')} value={style.fadeMs} min={0} max={1000} step={10} format={(v) => `${v} ${t('md')}`} onChange={(v) => setStyle({ fadeMs: v }, 'fadeMs')} />
      </AccordionSection>

      {saveOpen && (
        <Sheet
          title={t('Simpan preset')}
          size="sm"
          onClose={() => setSaveOpen(false)}
          footer={
            <>
              <button type="button" className="qr-btn qr-btn--secondary" onClick={() => setSaveOpen(false)}>
                {t('Batal')}
              </button>
              <button type="button" className="qr-btn qr-btn--primary" disabled={!presetName.trim() || savingPreset} onClick={() => void saveNewPreset()}>
                {t('Simpan')}
              </button>
            </>
          }
        >
          <div className="stack">
            <div className="preset-save-preview">
              <LookThumb
                style={style}
                color={background.kind === 'motion' && background.motion ? background.motion.colorA : background.color}
              />
              <span className="qr-help">
                {t('Gaya teks, warna, sorotan, pemisah, bingkai, dan warna/gerak latar saat ini akan disimpan untuk dipakai ulang di proyek lain. Berkas gambar atau video latar tidak ikut disimpan.')}
              </span>
            </div>
            <div className="qr-fieldset">
              <label className="qr-label" htmlFor={presetNameId}>
                {t('Nama preset')}
              </label>
              <span className="qr-field">
                <input
                  id={presetNameId}
                  data-autofocus
                  maxLength={60}
                  value={presetName}
                  placeholder={t('Contoh: Reels Emas Malam')}
                  onChange={(e) => setPresetName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && presetName.trim() && !savingPreset) void saveNewPreset()
                  }}
                />
              </span>
            </div>
          </div>
        </Sheet>
      )}
    </div>
  )
}
