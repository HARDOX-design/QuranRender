import { useEffect, useId, useState } from 'react'
import { msg, t } from '@shared/i18n'
import { PRESETS, type Preset } from '@shared/presets'
import { SEPARATOR_MIN_WIDTH } from '@shared/separator'
import {
  BASMALAH_GLYPH_MAX,
  DEFAULT_STYLE,
  TRANSLATION_FONTS,
  type ArabicFont,
  type BasmalahStyle,
  type StyleSettings,
  type SurahNameStyle,
  type TranslationFont
} from '@shared/style'
import { ensureFonts, FAMILY } from '@video/fonts'
import { LookThumb } from '../../../components/LookThumb'
import { Segmented } from '../../../components/ui'
import { useProject } from '../../../store/project'
import { ColorRow, Section, SelectRow, setStyle, Slider, SwitchRow } from './controls'

const HIGHLIGHTS: { value: StyleSettings['highlight']; label: string }[] = [
  { value: 'none', label: msg('Tanpa sorotan') },
  { value: 'color', label: msg('Warna') },
  { value: 'glow', label: msg('Cahaya') },
  { value: 'underline', label: msg('Garis bawah') },
  { value: 'box', label: msg('Kotak') }
]

const ARABIC_FONT_OPTIONS: { value: ArabicFont; label: string }[] = [
  { value: 'auto', label: msg('Otomatis (sesuai naskah)') },
  { value: 'lpmq', label: 'LPMQ Isep Misbah' },
  { value: 'hafs', label: 'KFGQPC Hafs' },
  { value: 'scheherazade', label: 'Scheherazade New' },
  { value: 'amiri', label: 'Amiri' }
]

const SURAH_STYLE_OPTIONS: { value: SurahNameStyle; label: string }[] = [
  { value: 'amiri', label: msg('Klasik (Amiri)') },
  { value: 'calligraphy', label: msg('Kaligrafi Surah') },
  { value: 'ruqaa', label: msg('Khat Ruqaa') },
  { value: 'kufi', label: msg('Khat Kufi') }
]

const TRANSLATION_FONT_LABEL: Record<TranslationFont, string> = {
  Inter: 'Inter (sans)',
  'Plus Jakarta Sans': 'Plus Jakarta Sans (sans)',
  Poppins: 'Poppins (sans)',
  Nunito: 'Nunito (sans)',
  Amiri: 'Amiri (serif)',
  Lora: 'Lora (serif)',
  Merriweather: 'Merriweather (serif)',
  'Playfair Display': 'Playfair Display (serif)'
}

const BASMALAH_INDICES = Array.from({ length: BASMALAH_GLYPH_MAX }, (_, i) => i + 1)

function BasmalahPicker({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  const [ready, setReady] = useState(false)
  const numId = useId()
  useEffect(() => {
    let live = true
    void ensureFonts('studio://fonts/', [{ family: FAMILY.basmalah, file: 'Basmalah-1-to-122.ttf' }]).then(
      () => live && setReady(true),
      () => undefined
    )
    return () => {
      live = false
    }
  }, [])
  return (
    <div className="stack">
      <div className="ed-row">
        <label className="ed-row__lbl" htmlFor={numId}>
          {t('Gaya nomor')}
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
      <div className="basmalah-grid" role="listbox" aria-label={t('Pilih kaligrafi Basmalah')}>
        {BASMALAH_INDICES.map((idx) => (
          <button
            key={idx}
            type="button"
            role="option"
            aria-selected={idx === value}
            className={idx === value ? 'basmalah-cell is-selected' : 'basmalah-cell'}
            title={`#${idx}`}
            onClick={() => onChange(idx)}
          >
            <span
              dir="ltr"
              className="basmalah-cell__glyph"
              style={ready ? { fontFamily: `"${FAMILY.basmalah}"`, fontFeatureSettings: '"liga" 1' } : undefined}
            >
              {ready ? String(idx) : '…'}
            </span>
            <small>{idx}</small>
          </button>
        ))}
      </div>
    </div>
  )
}

function applyPreset(p: Preset): void {
  const cur = useProject.getState().project
  if (!cur) return
  // The user's chosen image/video stays; only the look comes from the preset. So do font overrides, calligraphy choices,
  // ayah-number toggle, and separator settings so switching presets never undoes them.
  const { color, dim, blur } = p.background
  const keep = {
    separator: cur.style.separator ?? DEFAULT_STYLE.separator,
    separatorColor: cur.style.separatorColor ?? DEFAULT_STYLE.separatorColor,
    separatorWidth: cur.style.separatorWidth ?? DEFAULT_STYLE.separatorWidth,
    arabicFont: cur.style.arabicFont ?? DEFAULT_STYLE.arabicFont,
    surahNameStyle: cur.style.surahNameStyle ?? DEFAULT_STYLE.surahNameStyle,
    surahNameSize: cur.style.surahNameSize ?? DEFAULT_STYLE.surahNameSize,
    basmalahStyle: cur.style.basmalahStyle ?? DEFAULT_STYLE.basmalahStyle,
    basmalahGlyph: cur.style.basmalahGlyph ?? DEFAULT_STYLE.basmalahGlyph,
    showArabicAyahNumber: cur.style.showArabicAyahNumber ?? DEFAULT_STYLE.showArabicAyahNumber
  }
  useProject.getState().update({ style: { ...p.style, ...keep }, background: { ...cur.background, color, dim, blur } })
}

export function StylePanel() {
  const style = useProject((s) => s.project!.style)
  const script = useProject((s) => s.project!.script)
  const isDua = useProject((s) => !!s.project?.dua)
  const basmalahStyle = style.basmalahStyle ?? 'text'
  return (
    <div className="ed-panel-body">
      <Section title={t('Preset')}>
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
      </Section>

      <Section title={t('Teks Arab')}>
        {!isDua && script !== 'qpc' && (
          <SelectRow
            label={t('Huruf Arab')}
            value={style.arabicFont ?? 'auto'}
            options={ARABIC_FONT_OPTIONS.map((o) => ({ value: o.value, label: o.value === 'auto' ? t(o.label) : o.label }))}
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
      </Section>

      {!isDua && (
        <Section title={t('Basmalah')}>
          <Segmented<BasmalahStyle>
            ariaLabel={t('Gaya Basmalah')}
            value={basmalahStyle}
            onChange={(v) => setStyle({ basmalahStyle: v })}
            options={[
              { value: 'text', label: t('Ikuti teks ayat') },
              { value: 'calligraphy', label: t('Kaligrafi') }
            ]}
          />
          {basmalahStyle === 'calligraphy' && (
            <>
              <BasmalahPicker value={style.basmalahGlyph ?? 1} onChange={(v) => setStyle({ basmalahGlyph: v }, 'basmalahGlyph')} />
              <p className="pn-note">{t('Berlaku untuk segmen basmalah. Mode kaligrafi tampil utuh tanpa sorotan per kata.')}</p>
            </>
          )}
        </Section>
      )}

      <Section title={t('Sorotan kata')}>
        {isDua ? (
          <p className="pn-note">{t('Sorotan per kata tidak dipakai untuk doa.')}</p>
        ) : (
          <>
            <SelectRow label={t('Gaya')} value={style.highlight} options={HIGHLIGHTS.map((h) => ({ ...h, label: t(h.label) }))} onChange={(v) => setStyle({ highlight: v })} />
            <ColorRow label={t('Warna sorotan')} value={style.highlightColor} onChange={(v) => setStyle({ highlightColor: v }, 'highlightColor')} />
            <Slider label={t('Kata lain')} value={style.inactiveOpacity} min={0.2} max={1} step={0.01} onChange={(v) => setStyle({ inactiveOpacity: v }, 'inactiveOpacity')} />
            <p className="pn-note">{t('Sorotan muncul pada segmen yang memiliki waktu per kata.')}</p>
          </>
        )}
      </Section>

      <Section title={t('Terjemahan')}>
        <SwitchRow label={t('Tampilkan')} checked={style.showTranslation} onChange={(v) => setStyle({ showTranslation: v })} />
        <SelectRow
          label={t('Huruf')}
          value={style.translationFont}
          options={TRANSLATION_FONTS.map((f) => ({ value: f, label: TRANSLATION_FONT_LABEL[f] }))}
          onChange={(v) => setStyle({ translationFont: v })}
        />
        <Slider label={t('Ukuran')} value={style.translationSize} min={0.015} max={0.07} step={0.001} format={(v) => (v * 1000).toFixed(0)} onChange={(v) => setStyle({ translationSize: v }, 'translationSize')} />
        <ColorRow label={t('Warna')} value={style.translationColor} onChange={(v) => setStyle({ translationColor: v }, 'translationColor')} />
      </Section>

      <Section title={t('Pemisah')}>
        <SwitchRow label={t('Garis pemisah')} checked={style.separator ?? DEFAULT_STYLE.separator} onChange={(v) => setStyle({ separator: v })} />
        {(style.separator ?? DEFAULT_STYLE.separator) && (
          <>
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
      </Section>

      <Section title={t('Kotak dan bingkai')}>
        <Slider label={t('Kotak')} value={style.boxOpacity} min={0} max={1} step={0.01} format={(v) => (v === 0 ? t('Tidak ada') : `${Math.round(v * 100)}%`)} onChange={(v) => setStyle({ boxOpacity: v }, 'boxOpacity')} />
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
        <SwitchRow label={t('Bingkai')} checked={style.frame} onChange={(v) => setStyle({ frame: v })} />
        <ColorRow label={t('Warna bingkai')} value={style.frameColor} onChange={(v) => setStyle({ frameColor: v }, 'frameColor')} />
      </Section>

      <Section title={t('Keterangan')}>
        <SwitchRow label={isDua ? t('Judul doa') : t('Nama surah')} checked={style.showSurahName} onChange={(v) => setStyle({ showSurahName: v })} />
        {!isDua && style.showSurahName && (
          <>
            <SelectRow
              label={t('Gaya nama')}
              value={style.surahNameStyle ?? 'amiri'}
              options={SURAH_STYLE_OPTIONS.map((o) => ({ value: o.value, label: t(o.label) }))}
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
      </Section>

      <Section title={t('Transisi')}>
        <Slider label={t('Pudar')} value={style.fadeMs} min={0} max={1000} step={10} format={(v) => `${v} ${t('md')}`} onChange={(v) => setStyle({ fadeMs: v }, 'fadeMs')} />
      </Section>
    </div>
  )
}
