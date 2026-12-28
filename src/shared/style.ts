import type { SeparatorStyle } from './separator'

/**
 * Look of the video. Presets fill every field; the user then edits any of them in the Editor.
 * Sizes are fractions of the canvas short side, so 16:9, 9:16 and 1:1 keep the same text size at any resolution.
 */
export interface StyleSettings {
  presetId: string
  /** Optional Arabic typeface override for non-QPC scripts ('auto' follows the project script). */
  arabicFont?: ArabicFont
  arabicSize: number
  arabicColor: string
  /** Karaoke: how the word being recited stands out. box: a soft rounded patch behind the word. */
  highlight: 'none' | 'color' | 'glow' | 'underline' | 'box'
  highlightColor: string
  /** Opacity of words not being recited (1 = no dimming). */
  inactiveOpacity: number
  translationFont: TranslationFont
  translationSize: number
  translationColor: string
  /** Vertical anchor of the text block. */
  position: 'top' | 'center' | 'bottom'
  /** Fraction of canvas width the text may use. */
  maxWidth: number
  shadow: boolean
  /** Box behind the text block (`#rrggbb`); `boxOpacity` 0 = no box. */
  boxColor: string
  boxOpacity: number
  /** card: rounded box around the text; band: full-width strip. */
  boxStyle: 'card' | 'band'
  /** Thin double-line frame inset from the canvas edge. */
  frame: boolean
  frameColor: string
  /** A hairline with a small ornament between the ayah and its translation (only while a translation is shown). */
  separator: boolean
  separatorStyle?: SeparatorStyle
  separatorColor: string
  /** Share of the text width the line spans. */
  separatorWidth: number
  showTranslation: boolean
  showSurahName: boolean
  /** Typeface / calligraphy style for the top surah name header. */
  surahNameStyle?: SurahNameStyle
  /** Size of the top surah name header as a fraction of the canvas short side. */
  surahNameSize?: number
  /** How `basmalah` segments render: plain verse font (with karaoke) or Elgharib calligraphic ligature. */
  basmalahStyle?: BasmalahStyle
  /** Calligraphic glyph index (1..122) in Basmalah-1-to-122.ttf when `basmalahStyle === 'calligraphy'`. */
  basmalahGlyph?: number
  /** Size of calligraphic Basmalah as a fraction of the canvas short side. */
  basmalahSize?: number
  /** Draw an ornate Arabic ayah-end marker (e.g. ۝١ or QPC end glyph) at the end of a complete ayah. */
  showArabicAyahNumber?: boolean
  showReciter: boolean
  showReference: boolean
  /** Fade between segments, ms. */
  fadeMs: number
}

export type ArabicFont = 'auto' | 'lpmq' | 'hafs' | 'scheherazade' | 'amiri'
export const ARABIC_FONTS: ArabicFont[] = ['auto', 'lpmq', 'hafs', 'scheherazade', 'amiri']

export type SurahNameStyle = 'amiri' | 'calligraphy' | 'ruqaa' | 'kufi'
export const SURAH_NAME_STYLES: SurahNameStyle[] = ['amiri', 'calligraphy', 'ruqaa', 'kufi']

export type BasmalahStyle = 'text' | 'calligraphy'
export const BASMALAH_STYLES: BasmalahStyle[] = ['text', 'calligraphy']
export const BASMALAH_GLYPH_MAX = 122

export type TranslationFont =
  | 'Inter'
  | 'Plus Jakarta Sans'
  | 'Poppins'
  | 'Nunito'
  | 'Amiri'
  | 'Lora'
  | 'Merriweather'
  | 'Playfair Display'

export const TRANSLATION_FONTS: TranslationFont[] = [
  'Inter',
  'Plus Jakarta Sans',
  'Poppins',
  'Nunito',
  'Amiri',
  'Lora',
  'Merriweather',
  'Playfair Display'
]

/** Same values as the 'hening' preset. */
export const DEFAULT_STYLE: StyleSettings = {
  presetId: 'hening',
  arabicFont: 'auto',
  arabicSize: 0.09,
  arabicColor: '#E5E7EB',
  highlight: 'color',
  highlightColor: '#FFFFFF',
  inactiveOpacity: 0.7,
  translationFont: 'Inter',
  translationSize: 0.038,
  translationColor: '#9CA3AF',
  position: 'center',
  maxWidth: 0.8,
  shadow: false,
  boxColor: '#000000',
  boxOpacity: 0,
  boxStyle: 'card',
  frame: false,
  frameColor: '#E6C687',
  separator: false,
  separatorStyle: 'ornament',
  separatorColor: '#E6C687',
  separatorWidth: 0.6,
  showTranslation: true,
  showSurahName: false,
  surahNameStyle: 'amiri',
  surahNameSize: 0.055,
  basmalahStyle: 'text',
  basmalahGlyph: 1,
  basmalahSize: 0.11,
  showArabicAyahNumber: false,
  showReciter: false,
  showReference: true,
  fadeMs: 300
}
