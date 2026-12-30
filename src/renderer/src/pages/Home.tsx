import { useEffect, useId, useMemo, useState } from 'react'
import { msg, t } from '@shared/i18n'
import {
  DEFAULT_PROJECT_LIST_PREFS,
  NO_COLLECTION,
  allCollectionNames,
  filterProjects,
  groupProjects,
  listCollections,
  matchesProjectFilter,
  parseProjectListPrefs,
  sortProjects,
  type AspectFilter,
  type ProjectFilter,
  type ProjectGroupBy,
  type ProjectListPrefs,
  type ProjectSort
} from '@shared/projectList'
import { STATUS_ORDER, type Aspect, type ArabicScript, type ProjectStatus, type ProjectSummary, type SurahInfo } from '@shared/types'
import logoDark from '../../../../design/brand/logo/playhead-lockup-dark.svg'
import logoLight from '../../../../design/brand/logo/playhead-lockup-light.svg'
import { LookThumb } from '../components/LookThumb'
import { RenderStatusPill } from '../components/RenderStatusPill'
import { UpdateBanner } from '../components/UpdateBanner'
import { Icon, RangePicker, Segmented, Sheet } from '../components/ui'
import { errorText, formatDate, formatMs } from '../lib/format'
import { rangeLabel, useSurahs } from '../lib/quran'
import { confirmDialog, toast, useApp } from '../store/app'
import { useJobs } from '../store/jobs'
import { BatchExportDialog } from './BatchExportDialog'
import { CollectionSheet, DuplicateProjectSheet } from './ProjectOrgDialogs'
import { RepurposeDialog } from './project/RepurposeDialog'

export const ASPECTS: { value: Aspect; label: string }[] = [
  { value: '9:16', label: '9:16 Shorts/Reels' },
  { value: '16:9', label: '16:9 YouTube' },
  { value: '1:1', label: '1:1 Feed' }
]

export const SCRIPTS: { value: ArabicScript; label: string }[] = [
  { value: 'kemenag', label: 'Kemenag (LPMQ)' },
  { value: 'uthmani', label: 'Uthmani Hafs' },
  { value: 'qpc', label: 'QPC Madinah' }
]

const STATUS_LABEL: Record<ProjectStatus, string> = {
  draft: msg('Draf'),
  source: msg('Ada audio'),
  synced: msg('Tersinkron'),
  editing: msg('Disunting'),
  exported: msg('Diekspor')
}
const STATUS_BADGE: Record<ProjectStatus, string> = {
  draft: 'qr-badge qr-badge--plain',
  source: 'qr-badge qr-badge--plain',
  synced: 'qr-badge qr-badge--accent',
  editing: 'qr-badge qr-badge--warning',
  exported: 'qr-badge qr-badge--success'
}

/** What a project needs next, by status: the one thing to do when picking it up again. */
const NEXT_STEP: Record<ProjectStatus, string> = {
  draft: msg('Tambahkan rekaman'),
  source: msg('Sinkronkan ayat'),
  synced: msg('Pilih terjemahan'),
  editing: msg('Atur tampilan lalu ekspor'),
  exported: msg('Buat thumbnail dan teks publikasi')
}

/** Shown only until the first project exists: after that the list and the next-step card say where each project stands. */
const FLOW: { icon: string; title: string; body: string }[] = [
  { icon: 'file-input', title: msg('Sumber'), body: msg('Impor rekaman, unduh tilawah qari, atau ambil dari YouTube.') },
  { icon: 'audio-waveform', title: msg('Sinkron'), body: msg('AI mengenali ayat dan waktu tiap kata. Rapikan bila perlu.') },
  { icon: 'languages', title: msg('Teks'), body: msg('Pilih terjemahan; ayat yang terpotong dirapikan otomatis.') },
  { icon: 'layout-template', title: msg('Editor'), body: msg('Pilih preset, latar, dan overlay. Pratinjau sama dengan hasil.') },
  { icon: 'file-output', title: msg('Ekspor'), body: msg('MP4 sampai 4K, ditambah SRT, VTT, dan chapter YouTube.') }
]

const HOME_PREFS_KEY = 'quranrender.homeListPrefs'

const FILTERS: { value: ProjectFilter; label: string }[] = [
  { value: 'all', label: msg('Semua') },
  { value: 'progress', label: msg('Dikerjakan') },
  { value: 'synced', label: msg('Tersinkron') },
  { value: 'exported', label: msg('Diekspor') },
  { value: 'archived', label: msg('Arsip') }
]

function loadHomePrefs(): ProjectListPrefs {
  try {
    const raw = localStorage.getItem(HOME_PREFS_KEY)
    return raw ? parseProjectListPrefs(JSON.parse(raw)) : { ...DEFAULT_PROJECT_LIST_PREFS }
  } catch {
    return { ...DEFAULT_PROJECT_LIST_PREFS }
  }
}

/** Part of the day, from the local clock. */
function dayPart(hour: number): string {
  if (hour >= 4 && hour < 11) return t(msg('pagi'))
  if (hour < 15) return t(msg('siang'))
  if (hour < 18) return t(msg('sore'))
  return t(msg('malam'))
}

export function Brand() {
  return (
    <span className="brand">
      <img className="only-light" src={logoLight} alt="Quran Render" />
      <img className="only-dark" src={logoDark} alt="Quran Render" />
    </span>
  )
}

/** Progress through Sumber → Sinkron → Teks/Editor → Ekspor, from status (step is only where the user last looked). */
function Progress({ status }: { status: ProjectStatus }) {
  const done = STATUS_ORDER.indexOf(status)
  return (
    <span className="pc-steps" role="img" aria-label={t('Kemajuan: {done} dari 4 tahap', { done })}>
      {[1, 2, 3, 4].map((n) => (
        <i key={n} className={n <= done ? 'is-on' : undefined} />
      ))}
    </span>
  )
}

/** Which surah and verses a project covers, so a list of projects can be told apart at a glance. */
function SurahLine({ p, surah, surahs }: { p: ProjectSummary; surah: SurahInfo | undefined; surahs: SurahInfo[] }) {
  if (p.duaTitle) {
    return (
      <span className="pl-surah">
        <span className="pl-surah__no">{t('Doa')}</span>
        <b>{p.duaTitle}</b>
      </span>
    )
  }
  if (!p.surah) return <span className="pl-surah pl-surah--none">{t('Surah belum dipilih')}</span>
  if (p.surahTo) {
    // A recording that runs through several surahs: name both ends, and say how many it covers.
    const last = surahs.find((s) => s.id === p.surahTo)
    return (
      <span className="pl-surah">
        <span className="pl-surah__no">{`${p.surah}–${p.surahTo}`}</span>
        <b>{`${surah?.nameLatin ?? p.surah} – ${last?.nameLatin ?? p.surahTo}`}</b>
        <span className="pl-surah__verses">{t('{n} surah', { n: p.surahCount })}</span>
      </span>
    )
  }
  const verses = !p.ayahFrom ? t('Semua ayat') : !p.ayahTo || p.ayahTo === p.ayahFrom ? t('Ayat {from}', { from: p.ayahFrom }) : t('Ayat {from}–{to}', { from: p.ayahFrom, to: p.ayahTo })
  return (
    <span className="pl-surah">
      <span className="pl-surah__no">{p.surah}</span>
      <b>{surah?.nameLatin ?? t('Surah {n}', { n: p.surah })}</b>
      {surah && (
        <span className="pl-surah__ar" lang="ar" dir="rtl">
          {surah.nameArabic}
        </span>
      )}
      <span className="pl-surah__verses">{verses}</span>
    </span>
  )
}

function ProjectRow({
  p,
  surah,
  surahs,
  compact,
  onOpen,
  onTogglePin,
  onEditCollection,
  onRepurpose,
  onDuplicate,
  onToggleArchive,
  onRemove
}: {
  p: ProjectSummary
  surah: SurahInfo | undefined
  surahs: SurahInfo[]
  compact: boolean
  onOpen: () => void
  onTogglePin: () => void
  onEditCollection: () => void
  onRepurpose: () => void
  onDuplicate: () => void
  onToggleArchive: () => void
  onRemove: () => void
}) {
  const canRepurpose = p.segmentCount > 0 && (p.durationMs ?? 0) > 0
  return (
    <li className={`pl-row${p.pinned ? ' pl-row--pinned' : ''}`}>
      <button type="button" className="pl-open" onClick={onOpen}>
        <span className="pl-thumb">
          <LookThumb style={p.style} color={p.backgroundColor} aspect={p.aspect} />
          <span className="pc-aspect">{p.aspect}</span>
        </span>
        <span className="pl-main">
          <span className="pl-title-row">
            {p.pinned && (
              <span className="pl-pin-ic" title={t('Disematkan')}>
                <Icon name="pin" size="sm" />
              </span>
            )}
            <span className="pl-title">{p.title}</span>
            {p.collection && (
              <span className="qr-badge qr-badge--plain pl-coll">
                <Icon name="folder" size="sm" />
                {p.collection}
              </span>
            )}
            {p.repurposeParentTitle && <span className="qr-badge qr-badge--plain pl-parent">{t('Dari {title}', { title: p.repurposeParentTitle })}</span>}
          </span>
          <SurahLine p={p} surah={surah} surahs={surahs} />
          <span className="pl-sub">{[p.reciter || t('Qari belum diisi'), p.segmentCount > 0 ? t('{n} segmen', { n: p.segmentCount }) : null].filter(Boolean).join(' · ')}</span>
        </span>
        <span className="pl-stage">
          <span className="pl-stage__top">
            <span className={STATUS_BADGE[p.status]}>{t(STATUS_LABEL[p.status])}</span>
            <Progress status={p.status} />
          </span>
          {!compact && (
            <span className="pl-next">{p.status === 'exported' ? t(NEXT_STEP.exported) : t('Berikutnya: {step}', { step: t(NEXT_STEP[p.status]).toLowerCase() })}</span>
          )}
        </span>
        <span className="pl-when">
          <span>{p.durationMs != null ? formatMs(p.durationMs) : '–'}</span>
          <small>{formatDate(p.updatedAt)}</small>
        </span>
      </button>
      <span className="pl-actions">
        {!p.archived && (
          <button
            type="button"
            className="qr-btn qr-btn--ghost qr-btn--icon qr-btn--sm"
            aria-pressed={Boolean(p.pinned)}
            aria-label={p.pinned ? t('Lepas sematan {title}', { title: p.title }) : t('Sematkan {title}', { title: p.title })}
            title={p.pinned ? t('Lepas sematan') : t('Sematkan di atas')}
            onClick={onTogglePin}
          >
            <Icon name="pin" size="sm" />
          </button>
        )}
        <button
          type="button"
          className="qr-btn qr-btn--ghost qr-btn--icon qr-btn--sm"
          aria-pressed={Boolean(p.collection)}
          aria-label={t('Atur koleksi {title}', { title: p.title })}
          title={p.collection ? t('Koleksi: {name}', { name: p.collection }) : t('Atur koleksi')}
          onClick={onEditCollection}
        >
          <Icon name="folder" size="sm" />
        </button>
        <button
          type="button"
          className="qr-btn qr-btn--ghost qr-btn--icon qr-btn--sm"
          disabled={!canRepurpose}
          aria-label={t('Repurpose {title}', { title: p.title })}
          title={t('Repurpose & Shorts')}
          onClick={onRepurpose}
        >
          <Icon name="scissors" size="sm" />
        </button>
        <button
          type="button"
          className="qr-btn qr-btn--ghost qr-btn--icon qr-btn--sm"
          aria-label={t('Duplikat {title}', { title: p.title })}
          title={t('Duplikat')}
          onClick={onDuplicate}
        >
          <Icon name="copy" size="sm" />
        </button>
        <button
          type="button"
          className="qr-btn qr-btn--ghost qr-btn--icon qr-btn--sm"
          aria-label={p.archived ? t('Pulihkan {title}', { title: p.title }) : t('Arsipkan {title}', { title: p.title })}
          title={p.archived ? t('Pulihkan dari arsip') : t('Arsipkan')}
          onClick={onToggleArchive}
        >
          <Icon name={p.archived ? 'archive-restore' : 'archive'} size="sm" />
        </button>
        <button
          type="button"
          className="qr-btn qr-btn--ghost qr-btn--icon qr-btn--sm"
          aria-label={t('Hapus {title}', { title: p.title })}
          title={t('Hapus')}
          onClick={onRemove}
        >
          <Icon name="trash-2" size="sm" />
        </button>
      </span>
    </li>
  )
}

/** The quickest start: a name and a surah. Audio, translation and the rest come in the steps that follow. */
function BlankProjectSheet({
  aspect,
  script,
  collections,
  onClose
}: {
  aspect: Aspect
  script: ArabicScript
  collections: string[]
  onClose: () => void
}) {
  const go = useApp((s) => s.go)
  const surahs = useSurahs()
  const listId = useId()
  const [name, setName] = useState('')
  const [surah, setSurah] = useState<number | null>(null)
  const [collection, setCollection] = useState('')
  const [busy, setBusy] = useState(false)

  const create = async () => {
    setBusy(true)
    try {
      const info = surahs.find((x) => x.id === surah)
      const p = await window.api.projects.create({
        title: name.trim() || info?.nameLatin || t('Proyek tanpa judul'),
        aspect,
        script,
        reciter: '',
        surah,
        ayahFrom: info ? 1 : null,
        ayahTo: info?.ayahCount ?? null,
        collection: collection.trim() || null
      })
      go({ name: 'project', id: p.id })
    } catch (e) {
      toast('error', errorText(e))
      setBusy(false)
    }
  }

  return (
    <Sheet
      title={t('Proyek kosong')}
      size="sm"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="qr-btn qr-btn--secondary" onClick={onClose}>
            {t('Batal')}
          </button>
          <button type="button" className="qr-btn qr-btn--primary" disabled={busy} onClick={() => void create()}>
            <Icon name="plus" />
            {t('Buat proyek')}
          </button>
        </>
      }
    >
      <p className="qr-help">{t('Cukup nama dan surah. Rekaman, terjemahan, dan tampilan bisa disiapkan setelahnya, langkah demi langkah.')}</p>
      <div className="qr-fieldset">
        <label className="qr-label" htmlFor="blank-name">
          {t('Nama proyek')}
        </label>
        <span className="qr-field">
          <input
            id="blank-name"
            data-autofocus
            value={name}
            placeholder={t('Contoh: Tilawah Subuh Jumat')}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !busy) void create()
            }}
          />
        </span>
      </div>
      <div className="qr-fieldset">
        <label className="qr-label" htmlFor="blank-surah">
          {t('Surah')}
        </label>
        <span className="qr-field">
          <select id="blank-surah" value={surah ?? ''} onChange={(e) => setSurah(e.target.value ? Number(e.target.value) : null)}>
            <option value="">{t('Belum dipilih')}</option>
            {surahs.map((x) => (
              <option key={x.id} value={x.id}>
                {`${x.id}. ${x.nameLatin} (${x.nameArabic})`}
              </option>
            ))}
          </select>
        </span>
      </div>
      <div className="qr-fieldset">
        <label className="qr-label" htmlFor="blank-collection">
          {t('Koleksi (opsional)')}
        </label>
        <span className="qr-field">
          <input
            id="blank-collection"
            list={collections.length > 0 ? listId : undefined}
            value={collection}
            placeholder={t('Contoh: Live Streaming, Ramadhan')}
            onChange={(e) => setCollection(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !busy) void create()
            }}
          />
        </span>
        {collections.length > 0 && (
          <datalist id={listId}>
            {collections.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
        )}
      </div>
    </Sheet>
  )
}

export function Home() {
  const go = useApp((s) => s.go)
  const surahs = useSurahs()
  const collectionListId = useId()
  const [projects, setProjects] = useState<ProjectSummary[] | null>(null)
  const [range, setRange] = useState<{ surah: number | null; from: number | null; to: number | null }>({ surah: null, from: null, to: null })
  const [reciter, setReciter] = useState('')
  const [collection, setCollection] = useState('')
  const [aspect, setAspect] = useState<Aspect>('9:16')
  const [script, setScript] = useState<ArabicScript>('kemenag')
  const [name, setName] = useState('')
  const [blankOpen, setBlankOpen] = useState(false)
  const [repurposeId, setRepurposeId] = useState<string | null>(null)
  const [duplicateTarget, setDuplicateTarget] = useState<ProjectSummary | null>(null)
  const [collectionTarget, setCollectionTarget] = useState<ProjectSummary | null>(null)
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({})
  const batchOpen = useJobs((s) => s.batchOpen)
  const openBatch = useJobs((s) => s.openBatch)
  const closeBatch = useJobs((s) => s.closeBatch)
  const [busy, setBusy] = useState(false)
  const [prefs, setPrefs] = useState<ProjectListPrefs>(loadHomePrefs)
  const [query, setQuery] = useState('')

  const updatePrefs = (patch: Partial<ProjectListPrefs>) => setPrefs((cur) => ({ ...cur, ...patch }))

  useEffect(() => {
    try {
      localStorage.setItem(HOME_PREFS_KEY, JSON.stringify(prefs))
    } catch {
      // Storage may be unavailable; ignore so the UI keeps working.
    }
  }, [prefs])

  const refresh = () => void window.api.projects.list().then(setProjects, (e) => toast('error', errorText(e)))
  useEffect(() => {
    refresh()
    void window.api.settings.get().then((s) => setScript(s.script))
  }, [])

  const start = async () => {
    setBusy(true)
    try {
      const title = name.trim() || (range.surah ? rangeLabel(surahs, range.surah, range.from, range.to) : t('Proyek tanpa judul'))
      const p = await window.api.projects.create({
        title,
        aspect,
        script,
        reciter: reciter.trim(),
        surah: range.surah,
        ayahFrom: range.from,
        ayahTo: range.to,
        collection: collection.trim() || null
      })
      go({ name: 'project', id: p.id })
    } catch (e) {
      toast('error', errorText(e))
      setBusy(false)
    }
  }

  const remove = async (p: ProjectSummary) => {
    const ok = await confirmDialog({
      title: t('Hapus proyek ini?'),
      body: t('“{title}” beserta berkas di dalamnya akan dihapus dari komputer ini dan tidak bisa dikembalikan.', { title: p.title }),
      confirmLabel: t('Hapus'),
      danger: true
    })
    if (!ok) return
    await window.api.projects.remove(p.id).catch((e) => toast('error', errorText(e)))
    refresh()
  }

  const togglePin = async (p: ProjectSummary) => {
    try {
      const next = !p.pinned
      await window.api.projects.organize(p.id, { pinned: next })
      refresh()
      toast('info', next ? t('“{title}” disematkan di atas.', { title: p.title }) : t('Sematan “{title}” dilepas.', { title: p.title }))
    } catch (e) {
      toast('error', errorText(e))
    }
  }

  const toggleArchive = async (p: ProjectSummary, archived: boolean) => {
    try {
      await window.api.projects.organize(p.id, { archived })
      refresh()
      if (archived) {
        toast('info', t('“{title}” dipindahkan ke arsip.', { title: p.title }), {
          label: t('Urungkan'),
          run: () => void toggleArchive(p, false)
        })
      } else {
        toast('success', t('“{title}” dipulihkan dari arsip.', { title: p.title }))
      }
    } catch (e) {
      toast('error', errorText(e))
    }
  }

  const onDuplicateCreated = (copy: ProjectSummary, openAfter: boolean) => {
    setDuplicateTarget(null)
    refresh()
    if (openAfter) {
      toast('success', t('Salinan “{title}” dibuat.', { title: copy.title }))
      go({ name: 'project', id: copy.id })
    } else {
      toast('success', t('Salinan “{title}” dibuat.', { title: copy.title }), {
        label: t('Buka'),
        run: () => go({ name: 'project', id: copy.id })
      })
    }
  }

  const onCollectionSaved = (updated: ProjectSummary) => {
    setCollectionTarget(null)
    refresh()
    toast(
      'success',
      updated.collection ? t('Dimasukkan ke koleksi “{name}”.', { name: updated.collection }) : t('Dikeluarkan dari koleksi.')
    )
  }

  const all = projects ?? []
  const activeProjects = useMemo(() => all.filter((p) => !p.archived), [all])
  const allCollections = useMemo(() => allCollectionNames(all), [all])
  const scopedProjects = useMemo(() => all.filter((p) => (prefs.filter === 'archived' ? Boolean(p.archived) : !p.archived)), [all, prefs.filter])
  const scopedCollections = useMemo(() => listCollections(scopedProjects), [scopedProjects])
  const effectiveCollection =
    prefs.collection === '' || prefs.collection === NO_COLLECTION || allCollections.includes(prefs.collection) ? prefs.collection : ''

  useEffect(() => {
    if (projects !== null && prefs.collection !== effectiveCollection) {
      setPrefs((cur) => ({ ...cur, collection: '' }))
    }
  }, [projects, prefs.collection, effectiveCollection])

  const recent = activeProjects.find((p) => p.pinned && p.status !== 'exported') ?? activeProjects.find((p) => p.status !== 'exported')
  const focus = recent ?? activeProjects.find((p) => p.pinned) ?? activeProjects[0]
  const surahOf = (p: ProjectSummary): SurahInfo | undefined => surahs.find((s) => s.id === p.surah)

  const filtered = useMemo(
    () => filterProjects(all, { filter: prefs.filter, aspect: prefs.aspect, collection: effectiveCollection, query }, surahs),
    [all, prefs.filter, prefs.aspect, effectiveCollection, query, surahs]
  )
  const shown = useMemo(() => sortProjects(filtered, prefs.sort), [filtered, prefs.sort])
  const groups = useMemo(
    () =>
      groupProjects(shown, prefs.groupBy, {
        allProjects: all,
        surahs,
        labels: {
          noCollection: t('Tanpa koleksi'),
          noReciter: t('Qari belum diisi'),
          noSurah: t('Surah belum dipilih'),
          standalone: t('Proyek mandiri'),
          dua: t('Doa'),
          statusLabel: (s) => t(STATUS_LABEL[s]),
          aspectLabel: (a) => ASPECTS.find((x) => x.value === a)?.label ?? a
        }
      }),
    [shown, prefs.groupBy, all, surahs]
  )

  const toggleGroup = (key: string) => {
    setCollapsedGroups((cur) => ({ ...cur, [key]: !cur[key] }))
  }

  return (
    <div className="home">
      <header className="app-hd">
        <Brand />
        <span className="spacer" />
        <RenderStatusPill />
        <button type="button" className="qr-btn qr-btn--ghost" onClick={() => useApp.getState().openSupport()}>
          <Icon name="heart" />
          {t('Dukung')}
        </button>
        <button type="button" className="qr-btn qr-btn--ghost" onClick={() => go({ name: 'settings', back: { name: 'home' } })}>
          <Icon name="settings" />
          {t('Pengaturan')}
        </button>
      </header>
      <main className="step-scroll home-scroll">
        <div className="home-wrap">
          <UpdateBanner />
          <div className="home-greet">
            <p className="home-greet__hi">{t('Assalamu’alaikum, selamat {part}.', { part: dayPart(new Date().getHours()) })}</p>
            <p className="home-greet__sub">
              {recent
                ? t('Silakan lanjutkan “{title}”, atau mulai tilawah yang baru.', { title: recent.title })
                : all.length === 0
                  ? t('Mari buat video tilawah pertamamu. Cukup beberapa langkah dari rekaman sampai video siap unggah.')
                  : t('Mau membuat video tilawah yang baru hari ini?')}
            </p>
          </div>
          <section className="home-hero" aria-labelledby="new-h">
            <div className="qr-panel home-start">
              <div className="home-start__head">
                <h1 id="new-h">{t('Buat video tilawah')}</h1>
                <p>{t('Pilih surah dan format, lalu tambahkan rekaman di langkah berikutnya.')}</p>
              </div>
              <div className="home-start__form">
                <div className="qr-fieldset">
                  <label className="qr-label" htmlFor="proj-name">
                    {t('Nama proyek (opsional)')}
                  </label>
                  <span className="qr-field">
                    <input id="proj-name" value={name} placeholder={t('Kosongkan untuk memakai nama surah')} onChange={(e) => setName(e.target.value)} />
                  </span>
                </div>
                <RangePicker surahs={surahs} surah={range.surah} from={range.from} to={range.to} onChange={(v) => setRange(v)} />
                <span className="qr-help">{t('Rentang ayat boleh dikosongkan: sinkron AI bisa mengenali ayatnya dari audio.')}</span>
                <div className="home-start__pair">
                  <div className="qr-fieldset">
                    <label className="qr-label" htmlFor="reciter">
                      {t('Qari')}
                    </label>
                    <span className="qr-field">
                      <input id="reciter" value={reciter} placeholder={t('Nama qari (bisa diisi nanti)')} onChange={(e) => setReciter(e.target.value)} />
                    </span>
                  </div>
                  <div className="qr-fieldset">
                    <label className="qr-label" htmlFor="proj-collection">
                      {t('Koleksi (opsional)')}
                    </label>
                    <span className="qr-field">
                      <input
                        id="proj-collection"
                        list={allCollections.length > 0 ? collectionListId : undefined}
                        value={collection}
                        placeholder={t('Contoh: Live Streaming, Ramadhan')}
                        onChange={(e) => setCollection(e.target.value)}
                      />
                    </span>
                    {allCollections.length > 0 && (
                      <datalist id={collectionListId}>
                        {allCollections.map((c) => (
                          <option key={c} value={c} />
                        ))}
                      </datalist>
                    )}
                  </div>
                </div>
                <div className="field-row">
                  <span className="lbl">{t('Format')}</span>
                  <Segmented ariaLabel={t('Format video')} value={aspect} onChange={setAspect} options={ASPECTS} />
                </div>
                <div className="field-row">
                  <span className="lbl">{t('Teks Arab')}</span>
                  <Segmented ariaLabel={t('Teks Arab')} value={script} onChange={setScript} options={SCRIPTS} />
                </div>
              </div>
              <div className="home-start__foot">
                <button type="button" className="qr-btn qr-btn--secondary qr-btn--lg" onClick={() => setBlankOpen(true)}>
                  {t('Proyek kosong')}
                </button>
                <button type="button" className="qr-btn qr-btn--primary qr-btn--lg" disabled={busy} onClick={() => void start()}>
                  <Icon name="plus" />
                  {t('Buat proyek')}
                </button>
              </div>
            </div>

            <aside className="home-side" aria-label={t('Lanjutkan')}>
              {focus ? (
                <div className="qr-panel home-next">
                  <span className="home-next__label">{recent ? t('Lanjutkan') : t('Terakhir dikerjakan')}</span>
                  <div className="home-next__top">
                    <span className="home-resume__thumb">
                      <LookThumb style={focus.style} color={focus.backgroundColor} aspect={focus.aspect} />
                    </span>
                    <span className="home-resume__body">
                      <b>{focus.title}</b>
                      <SurahLine p={focus} surah={surahOf(focus)} surahs={surahs} />
                    </span>
                  </div>
                  <div className="home-next__stage">
                    <Progress status={focus.status} />
                    <span className={STATUS_BADGE[focus.status]}>{t(STATUS_LABEL[focus.status])}</span>
                  </div>
                  <p className="home-next__todo">{t(NEXT_STEP[focus.status])}</p>
                  <button type="button" className="qr-btn qr-btn--primary" onClick={() => go({ name: 'project', id: focus.id })}>
                    {recent ? t('Lanjutkan') : t('Buka proyek')}
                    <Icon name="chevron-right" />
                  </button>
                </div>
              ) : (
                <div className="qr-panel home-flow">
                  <h2 className="qr-panel__title">{t('Mulai dari sini')}</h2>
                  <ol>
                    {FLOW.map((f) => (
                      <li key={f.title}>
                        <span className="home-flow__n">
                          <Icon name={f.icon} size="sm" />
                        </span>
                        <span>
                          <b>{t(f.title)}</b>
                          <small>{t(f.body)}</small>
                        </span>
                      </li>
                    ))}
                  </ol>
                </div>
              )}
            </aside>
          </section>

          <section className="home-projects" aria-labelledby="projects-h">
            <div className="home-bar">
              <h2 id="projects-h">
                {t('Proyek')} <span className="muted">{activeProjects.length}</span>
              </h2>
              {all.length > 0 && (
                <>
                  <Segmented
                    ariaLabel={t('Saring proyek')}
                    value={prefs.filter}
                    onChange={(v) => updatePrefs({ filter: v })}
                    options={FILTERS.map((f) => ({ value: f.value, label: `${t(f.label)} ${all.filter((p) => matchesProjectFilter(p, f.value)).length}` }))}
                  />
                  <span className="spacer" />
                  <button type="button" className="qr-btn qr-btn--secondary qr-btn--sm" onClick={openBatch}>
                    <Icon name="film" size="sm" />
                    {t('Ekspor batch')}
                  </button>
                </>
              )}
            </div>

            {all.length > 0 && (
              <div className="home-controls">
                <span className="qr-field home-search">
                  <Icon name="search" size="sm" />
                  <input
                    type="search"
                    aria-label={t('Cari proyek')}
                    placeholder={t('Cari judul, surah, qari, atau koleksi')}
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                </span>
                <span className="qr-field home-select">
                  <select aria-label={t('Saring format')} value={prefs.aspect} onChange={(e) => updatePrefs({ aspect: e.target.value as AspectFilter })}>
                    <option value="all">{t('Semua format')}</option>
                    {ASPECTS.map((a) => (
                      <option key={a.value} value={a.value}>
                        {a.label}
                      </option>
                    ))}
                  </select>
                </span>
                {(scopedCollections.length > 0 || effectiveCollection !== '') && (
                  <span className="qr-field home-select">
                    <select aria-label={t('Saring koleksi')} value={effectiveCollection} onChange={(e) => updatePrefs({ collection: e.target.value })}>
                      <option value="">{t('Semua koleksi')}</option>
                      {scopedCollections.map((c) => (
                        <option key={c.name} value={c.name}>
                          {`${c.name} (${c.count})`}
                        </option>
                      ))}
                      <option value={NO_COLLECTION}>{t('Tanpa koleksi')}</option>
                    </select>
                  </span>
                )}
                <span className="qr-field home-select">
                  <select aria-label={t('Kelompokkan proyek')} value={prefs.groupBy} onChange={(e) => updatePrefs({ groupBy: e.target.value as ProjectGroupBy })}>
                    <option value="none">{t('Tanpa grup')}</option>
                    <option value="collection">{t('Koleksi')}</option>
                    <option value="parent">{t('Induk & Repurpose')}</option>
                    <option value="reciter">{t('Qari')}</option>
                    <option value="surah">{t('Surah')}</option>
                    <option value="aspect">{t('Format')}</option>
                    <option value="status">{t('Status')}</option>
                  </select>
                </span>
                <span className="qr-field home-select">
                  <select aria-label={t('Urutkan proyek')} value={prefs.sort} onChange={(e) => updatePrefs({ sort: e.target.value as ProjectSort })}>
                    <option value="recent">{t('Terbaru')}</option>
                    <option value="oldest">{t('Terlama')}</option>
                    <option value="surah">{t('Surah')}</option>
                    <option value="name">{t('Nama (A–Z)')}</option>
                    <option value="reciter">{t('Qari')}</option>
                    <option value="duration_desc">{t('Durasi terpanjang')}</option>
                    <option value="duration_asc">{t('Durasi terpendek')}</option>
                  </select>
                </span>
                <button
                  type="button"
                  className="qr-btn qr-btn--secondary qr-btn--sm"
                  aria-pressed={prefs.density === 'compact'}
                  aria-label={t('Tampilan ringkas')}
                  title={t('Tampilan ringkas')}
                  onClick={() => updatePrefs({ density: prefs.density === 'compact' ? 'comfortable' : 'compact' })}
                >
                  <Icon name="list" size="sm" />
                  {t('Ringkas')}
                </button>
              </div>
            )}

            {projects && all.length === 0 && (
              <div className="qr-empty home-empty">
                <Icon name="layout-grid" size="lg" />
                <span className="qr-empty__title">{t('Belum ada proyek')}</span>
                <span>{t('Pilih surah di atas lalu klik Buat proyek, atau mulai dari Proyek kosong. Proyek tersimpan otomatis di komputermu.')}</span>
              </div>
            )}
            {all.length > 0 && shown.length === 0 && prefs.filter === 'archived' && !query && prefs.aspect === 'all' && !effectiveCollection && (
              <div className="qr-empty home-empty">
                <Icon name="archive" size="lg" />
                <span className="qr-empty__title">{t('Belum ada proyek di arsip')}</span>
                <span>{t('Proyek yang sudah selesai bisa diarsipkan agar daftar utama tetap ringkas.')}</span>
              </div>
            )}
            {all.length > 0 && shown.length === 0 && !(prefs.filter === 'archived' && !query && prefs.aspect === 'all' && !effectiveCollection) && (
              <div className="qr-empty home-empty">
                <Icon name="search" size="lg" />
                <span className="qr-empty__title">{t('Tidak ada proyek yang cocok')}</span>
                <span>{t('Coba kata lain, atau tampilkan semua proyek.')}</span>
                <button
                  type="button"
                  className="qr-btn qr-btn--secondary qr-btn--sm"
                  onClick={() => {
                    setQuery('')
                    updatePrefs({ filter: 'all', aspect: 'all', collection: '' })
                  }}
                >
                  {t('Tampilkan semua')}
                </button>
              </div>
            )}
            {shown.length > 0 && prefs.groupBy === 'none' && (
              <ul className={prefs.density === 'compact' ? 'pl pl--compact' : 'pl'}>
                {shown.map((p) => (
                  <ProjectRow
                    key={p.id}
                    p={p}
                    surah={surahOf(p)}
                    surahs={surahs}
                    compact={prefs.density === 'compact'}
                    onOpen={() => go({ name: 'project', id: p.id })}
                    onTogglePin={() => void togglePin(p)}
                    onEditCollection={() => setCollectionTarget(p)}
                    onRepurpose={() => setRepurposeId(p.id)}
                    onDuplicate={() => setDuplicateTarget(p)}
                    onToggleArchive={() => void toggleArchive(p, !p.archived)}
                    onRemove={() => void remove(p)}
                  />
                ))}
              </ul>
            )}
            {shown.length > 0 && prefs.groupBy !== 'none' && (
              <div className="pl-groups">
                {groups.map((g) => {
                  const collapsed = Boolean(collapsedGroups[g.key])
                  return (
                    <div key={g.key} className="pl-group">
                      <button type="button" className="pl-group__head" aria-expanded={!collapsed} onClick={() => toggleGroup(g.key)}>
                        <Icon name={collapsed ? 'chevron-right' : 'chevron-down'} size="sm" />
                        <span className="pl-group__label">{g.label}</span>
                        <span className="qr-badge qr-badge--plain pl-group__count">{g.items.length}</span>
                      </button>
                      {!collapsed && (
                        <ul className={prefs.density === 'compact' ? 'pl pl--compact' : 'pl'}>
                          {g.items.map((p) => (
                            <ProjectRow
                              key={p.id}
                              p={p}
                              surah={surahOf(p)}
                              surahs={surahs}
                              compact={prefs.density === 'compact'}
                              onOpen={() => go({ name: 'project', id: p.id })}
                              onTogglePin={() => void togglePin(p)}
                              onEditCollection={() => setCollectionTarget(p)}
                              onRepurpose={() => setRepurposeId(p.id)}
                              onDuplicate={() => setDuplicateTarget(p)}
                              onToggleArchive={() => void toggleArchive(p, !p.archived)}
                              onRemove={() => void remove(p)}
                            />
                          ))}
                        </ul>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </section>
        </div>
      </main>
      {blankOpen && <BlankProjectSheet aspect={aspect} script={script} collections={allCollections} onClose={() => setBlankOpen(false)} />}
      {batchOpen && projects && <BatchExportDialog projects={projects} onClose={closeBatch} />}
      {repurposeId && <RepurposeDialog projectId={repurposeId} onClose={() => setRepurposeId(null)} onCreated={() => refresh()} />}
      {duplicateTarget && (
        <DuplicateProjectSheet
          project={duplicateTarget}
          collections={allCollections}
          onClose={() => setDuplicateTarget(null)}
          onCreated={onDuplicateCreated}
        />
      )}
      {collectionTarget && (
        <CollectionSheet
          project={collectionTarget}
          collections={allCollections}
          onClose={() => setCollectionTarget(null)}
          onSaved={onCollectionSaved}
        />
      )}
    </div>
  )
}
