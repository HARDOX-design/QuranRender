import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { OPENDUA_EDITION, duaTexts, duaVerses } from '@shared/dua'
import { formatTime } from '@shared/exportRange'
import { msg, t } from '@shared/i18n'
import { reframeSummary } from '@shared/reframe'
import {
  formatClipVerseLabel,
  paddedClipWindow,
  sortedSegments,
  type ClipCandidate,
  type RepurposeClipSpec,
  type RepurposeTheme
} from '@shared/repurpose'
import { fillTranslations } from '@shared/translation'
import type { AiReady, Aspect, Job, ProjectBundle, ProjectSummary, Segment } from '@shared/types'
import { ErrorAlert, Icon, JobProgress, Segmented, Sheet } from '../../components/ui'
import { computeFitReport, splitLongSegments, type FitInfo } from '../../lib/fit'
import { errorText, formatDuration } from '../../lib/format'
import { useAudio } from '../../lib/useAudio'
import { toast, useApp } from '../../store/app'
import { useJobs } from '../../store/jobs'
import { useProject } from '../../store/project'
import { editionTexts, spansOf } from './text/fill'

const ASPECTS: { value: Aspect; label: string }[] = [
  { value: '9:16', label: '9:16 Shorts/Reels' },
  { value: '1:1', label: '1:1 Feed' },
  { value: '16:9', label: '16:9 YouTube' }
]

const DURATIONS: { value: '30-60' | '60-90' | '90-120'; min: number; max: number; label: string }[] = [
  { value: '30-60', min: 30, max: 60, label: msg('30–60 dtk') },
  { value: '60-90', min: 60, max: 90, label: msg('60–90 dtk') },
  { value: '90-120', min: 90, max: 120, label: msg('90–120 dtk') }
]

const COUNTS: { value: '3' | '5' | '8'; n: number; label: string }[] = [
  { value: '3', n: 3, label: '3' },
  { value: '5', n: 5, label: '5' },
  { value: '8', n: 8, label: '8' }
]

const THEMES: { value: RepurposeTheme; label: string }[] = [
  { value: 'auto', label: msg('Otomatis') },
  { value: 'reflection', label: msg('Tadabbur') },
  { value: 'dua', label: msg('Doa & harapan') },
  { value: 'story', label: msg('Kisah') },
  { value: 'calm', label: msg('Menenangkan') }
]

export function RepurposeDialog({
  projectId,
  onClose,
  onCreated
}: {
  projectId: string
  onClose: () => void
  onCreated?: (projects: ProjectSummary[], queued: boolean) => void
}) {
  const go = useApp((s) => s.go)
  const ids = {
    tab: useId(),
    aspect: useId(),
    method: useId(),
    dur: useId(),
    count: useId(),
    theme: useId(),
    reframeAspect: useId(),
    reframeTitle: useId()
  }

  const [bundle, setBundle] = useState<ProjectBundle | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [aiStatus, setAiStatus] = useState<AiReady | null>(null)

  const [tab, setTab] = useState<'shorts' | 'reframe'>('shorts')
  const [targetAspect, setTargetAspect] = useState<Aspect>('9:16')
  const [mode, setMode] = useState<'ai' | 'rule'>('rule')
  const [durationKey, setDurationKey] = useState<'30-60' | '60-90' | '90-120'>('30-60')
  const [countKey, setCountKey] = useState<'3' | '5' | '8'>('5')
  const [theme, setTheme] = useState<RepurposeTheme>('auto')
  const [autoSplitOverflow, setAutoSplitOverflow] = useState(true)

  const [analyzeJob, setAnalyzeJob] = useState<Job | null>(null)
  const [createJob, setCreateJob] = useState<Job | null>(null)
  const [candidates, setCandidates] = useState<ClipCandidate[]>([])
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [analyzeNote, setAnalyzeNote] = useState<string | null>(null)
  const [fitReport, setFitReport] = useState<Record<string, FitInfo>>({})
  const [preparing, setPreparing] = useState(false)
  const [playingId, setPlayingId] = useState<string | null>(null)

  const [reframeAspect, setReframeAspect] = useState<Aspect>('9:16')
  const [reframeTitle, setReframeTitle] = useState('')
  const [reframing, setReframing] = useState(false)
  const [reframeFitReport, setReframeFitReport] = useState<Record<string, FitInfo>>({})

  const analyzeIdRef = useRef<string | null>(null)
  const createIdRef = useRef<string | null>(null)

  useEffect(() => {
    let live = true
    const init = async () => {
      try {
        if (useProject.getState().project?.id === projectId) {
          await useProject.getState().flush()
        }
        const [b, ai] = await Promise.all([window.api.projects.get(projectId), window.api.settings.aiReady()])
        if (!live) return
        setBundle(b)
        setAiStatus(ai)
        setMode(ai.ready ? 'ai' : 'rule')
        const nextAspect: Aspect = b.project.aspect === '9:16' ? '16:9' : '9:16'
        setReframeAspect(nextAspect)
        setReframeTitle(`${b.project.title} (${nextAspect})`)
      } catch (e) {
        if (live) setLoadError(errorText(e))
      }
    }
    void init()
    return () => {
      live = false
    }
  }, [projectId])

  const project = bundle?.project ?? null
  const sourceAsset = project?.sourceAssetId ? bundle?.assets.find((a) => a.id === project.sourceAssetId) : undefined
  const sorted = useMemo(() => (project ? sortedSegments(project.segments) : []), [project])
  const durationMs = sourceAsset?.durationMs ?? (sorted.length > 0 ? Math.max(...sorted.map((s) => s.endMs)) : 0)

  const audio = useAudio(sourceAsset?.url ?? null)
  useEffect(() => {
    if (!audio.playing) setPlayingId(null)
  }, [audio.playing])

  // Check overflow for target Shorts aspect whenever project or targetAspect changes.
  useEffect(() => {
    if (!project || sorted.length === 0) return
    let stale = false
    void computeFitReport({ ...project, aspect: targetAspect }, () => stale).then(
      (r) => {
        if (!stale) setFitReport(r)
      },
      () => {
        if (!stale) setFitReport({})
      }
    )
    return () => {
      stale = true
    }
  }, [project, sorted.length, targetAspect])

  // Check overflow for full-length reframe tab.
  useEffect(() => {
    if (!project || sorted.length === 0 || tab !== 'reframe') return
    let stale = false
    void computeFitReport({ ...project, aspect: reframeAspect }, () => stale).then(
      (r) => {
        if (!stale) setReframeFitReport(r)
      },
      () => {
        if (!stale) setReframeFitReport({})
      }
    )
    return () => {
      stale = true
    }
  }, [project, sorted.length, reframeAspect, tab])

  useEffect(() => {
    const off = window.api.on.job((j) => {
      if (j.id === analyzeIdRef.current) {
        setAnalyzeJob(j)
        if (j.status === 'done') {
          void window.api.repurpose.analyzeResult(j.id).then((res) => {
            if (!res) return
            setCandidates(res.candidates)
            setSelectedIds(res.candidates.map((c) => c.id))
            setAnalyzeNote(res.note ?? null)
          })
        }
      } else if (j.id === createIdRef.current) {
        setCreateJob(j)
        if (j.status === 'done') {
          void window.api.repurpose.createResult(j.id).then((res) => {
            if (!res) return
            for (const qj of res.queuedJobs) useJobs.getState().upsert(qj)
            if (res.queuedJobs.length > 0) {
              toast(
                'success',
                t('{n} proyek Shorts dibuat dan {q} masuk antrean render.', {
                  n: res.projects.length,
                  q: res.queuedJobs.length
                })
              )
              onCreated?.(res.projects, true)
              onClose()
              useJobs.getState().openQueue()
            } else {
              toast('success', t('{n} proyek Shorts berhasil dibuat.', { n: res.projects.length }))
              onCreated?.(res.projects, false)
              onClose()
            }
          })
        }
      }
    })
    return off
  }, [onClose, onCreated])

  const analyzing = analyzeJob?.status === 'queued' || analyzeJob?.status === 'running'
  const creating = preparing || createJob?.status === 'queued' || createJob?.status === 'running'
  const busy = analyzing || creating || reframing

  const runAnalyze = async () => {
    if (!project) return
    audio.pause()
    setAnalyzeNote(null)
    const dur = DURATIONS.find((d) => d.value === durationKey)!
    const cnt = COUNTS.find((c) => c.value === countKey)!
    try {
      const job = await window.api.repurpose.analyze(project.id, {
        mode,
        minSec: dur.min,
        maxSec: dur.max,
        count: cnt.n,
        theme
      })
      analyzeIdRef.current = job.id
      setAnalyzeJob(job)
    } catch (e) {
      toast('error', errorText(e))
    }
  }

  const toggleCandidate = (id: string) => {
    setSelectedIds((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]))
  }

  const updateTitle = (id: string, title: string) => {
    setCandidates((cur) => cur.map((c) => (c.id === id ? { ...c, title } : c)))
  }

  const nudgeCandidate = (id: string, edge: 'from' | 'to', delta: -1 | 1) => {
    if (!project || sorted.length === 0) return
    if (playingId === id) audio.pause()
    setCandidates((cur) =>
      cur.map((c) => {
        if (c.id !== id) return c
        const nextFrom = edge === 'from' ? Math.max(0, Math.min(c.toSegIdx, c.fromSegIdx + delta)) : c.fromSegIdx
        const nextTo = edge === 'to' ? Math.max(nextFrom, Math.min(sorted.length - 1, c.toSegIdx + delta)) : c.toSegIdx
        if (nextFrom === c.fromSegIdx && nextTo === c.toSegIdx) return c
        const win = paddedClipWindow(sorted, nextFrom, nextTo, durationMs)
        const verseLabel = formatClipVerseLabel(sorted, nextFrom, nextTo, project.dua?.title)
        const title = c.title === c.verseLabel ? verseLabel : c.title
        return { ...c, fromSegIdx: nextFrom, toSegIdx: nextTo, fromMs: win.fromMs, toMs: win.toMs, verseLabel, title, warnings: [] }
      })
    )
  }

  const togglePlay = (c: ClipCandidate) => {
    if (playingId === c.id && audio.playing) {
      audio.pause()
      return
    }
    setPlayingId(c.id)
    audio.playRange(c.fromMs, c.toMs)
  }

  const clipSegmentsOf = (c: ClipCandidate): Segment[] =>
    sorted.filter((s) => s.endMs > c.fromMs && s.startMs < c.toMs)

  const clipOverflowCount = (c: ClipCandidate): number =>
    clipSegmentsOf(c).filter((s) => fitReport[s.id]?.overflow).length

  const startCreate = async (queueRender: boolean) => {
    if (!project) return
    const chosen = candidates.filter((c) => selectedIds.includes(c.id))
    if (chosen.length === 0) return
    audio.pause()
    setPreparing(true)
    try {
      const specs: RepurposeClipSpec[] = []
      const needsSplit = autoSplitOverflow && chosen.some((c) => clipOverflowCount(c) > 0)
      let wholeTextsByEdition: Record<string, Record<string, string>> = {}
      let wordCounts: Record<string, number> = {}

      if (needsSplit) {
        const allClipSegs = chosen.flatMap((c) => clipSegmentsOf(c))
        const spans = spansOf(allClipSegs)
        for (const [key, v] of Object.entries(duaVerses(project.dua))) wordCounts[key] = v.words.length
        for (const [s, [f, tAyah]] of spans) {
          for (const v of await window.api.quran.verses(s, f, tAyah, 'kemenag')) {
            wordCounts[`${v.surah}:${v.ayah}`] = v.words.length
          }
        }
        const dTexts = duaTexts(project.dua)
        const loaded = await Promise.all(
          project.editions.map(async (ed) => [ed, ed === OPENDUA_EDITION ? dTexts : await editionTexts(ed, spans)] as const)
        )
        wholeTextsByEdition = Object.fromEntries(loaded)
      }

      const primary = project.editions[0]
      for (const c of chosen) {
        let clipSegs: Segment[] | undefined
        if (autoSplitOverflow && clipOverflowCount(c) > 0) {
          const baseSegs = clipSegmentsOf(c)
          const splitRes = await splitLongSegments(
            { ...project, aspect: targetAspect, segments: baseSegs },
            (primary && wholeTextsByEdition[primary]) || {}
          )
          let filled = splitRes.segments
          for (const ed of project.editions) {
            filled = fillTranslations(filled, ed, wholeTextsByEdition[ed] ?? {}, wordCounts)
          }
          clipSegs = filled
        }
        specs.push({
          title: c.title.trim() || c.verseLabel,
          fromMs: c.fromMs,
          toMs: c.toMs,
          targetAspect,
          reason: c.reason || undefined,
          segments: clipSegs
        })
      }

      const job = await window.api.repurpose.createClips(project.id, {
        targetAspect,
        clips: specs,
        queueRender
      })
      createIdRef.current = job.id
      setCreateJob(job)
    } catch (e) {
      toast('error', errorText(e))
    } finally {
      setPreparing(false)
    }
  }

  const startReframe = async () => {
    if (!project) return
    setReframing(true)
    try {
      const created = await window.api.repurpose.reframe(project.id, {
        targetAspect: reframeAspect,
        title: reframeTitle.trim() || undefined
      })
      toast('success', t('Proyek “{title}” berhasil dibuat.', { title: created.title }))
      onCreated?.([created], false)
      onClose()
      go({ name: 'project', id: created.id })
    } catch (e) {
      toast('error', errorText(e))
    } finally {
      setReframing(false)
    }
  }

  const selectedCount = candidates.filter((c) => selectedIds.includes(c.id)).length
  const reframeInfo = project ? reframeSummary(project, reframeAspect) : null
  const reframeOverflowCount = sorted.filter((s) => reframeFitReport[s.id]?.overflow).length

  return (
    <Sheet
      title={t('Repurpose & Shorts')}
      size="lg"
      onClose={onClose}
      footer={
        tab === 'shorts' ? (
          <>
            <button type="button" className="qr-btn qr-btn--secondary" onClick={onClose}>
              {creating ? t('Tutup, biarkan berjalan') : t('Tutup')}
            </button>
            <button
              type="button"
              className="qr-btn qr-btn--secondary"
              disabled={!project || selectedCount === 0 || busy}
              onClick={() => void startCreate(false)}
            >
              <Icon name="copy" />
              {t('Buat {n} proyek', { n: selectedCount })}
            </button>
            <button
              type="button"
              className="qr-btn qr-btn--primary"
              disabled={!project || selectedCount === 0 || busy}
              title={t('Ekspor bawaan: 1080p, 30 fps, folder ekspor bawaan')}
              onClick={() => void startCreate(true)}
            >
              <Icon name="film" />
              {t('Buat & antre render')}
            </button>
          </>
        ) : (
          <>
            <button type="button" className="qr-btn qr-btn--secondary" onClick={onClose}>
              {t('Tutup')}
            </button>
            <button
              type="button"
              className="qr-btn qr-btn--primary"
              disabled={!project || busy}
              onClick={() => void startReframe()}
            >
              <Icon name="copy" />
              {t('Buat salinan proyek')}
            </button>
          </>
        )
      }
    >
      {loadError ? (
        <ErrorAlert title={t('Gagal memuat proyek')} message={loadError} />
      ) : !project ? (
        <p className="qr-help">{t('Memuat data proyek…')}</p>
      ) : (
        <div className="stack rp-body">
          <div className="rp-tabs">
            <Segmented<'shorts' | 'reframe'>
              ariaLabel={t('Mode repurpose')}
              value={tab}
              onChange={(next) => {
                audio.pause()
                setTab(next)
              }}
              options={[
                { value: 'shorts', label: t('Potong jadi Shorts') },
                { value: 'reframe', label: t('Ubah rasio utuh') }
              ]}
            />
          </div>

          {tab === 'shorts' ? (
            <div className="stack">
              <div className="grid-2 rp-config">
                <div className="qr-fieldset">
                  <span className="qr-label" id={ids.aspect}>
                    {t('Rasio target')}
                  </span>
                  <Segmented<Aspect>
                    labelledBy={ids.aspect}
                    value={targetAspect}
                    onChange={setTargetAspect}
                    options={ASPECTS.map((a) => ({ ...a, disabled: busy }))}
                  />
                </div>
                <div className="qr-fieldset">
                  <span className="qr-label" id={ids.method}>
                    {t('Pemilihan momen')}
                  </span>
                  <Segmented<'ai' | 'rule'>
                    labelledBy={ids.method}
                    value={mode}
                    onChange={setMode}
                    options={[
                      { value: 'ai', label: t('AI'), disabled: busy || !aiStatus?.ready, title: aiStatus && !aiStatus.ready ? aiStatus.hint : undefined },
                      { value: 'rule', label: t('Otomatis (tanpa AI)'), disabled: busy }
                    ]}
                  />
                  {aiStatus && !aiStatus.ready && <span className="qr-help">{aiStatus.hint}</span>}
                </div>
              </div>

              <div className="grid-2 rp-config">
                <div className="qr-fieldset">
                  <span className="qr-label" id={ids.dur}>
                    {t('Durasi target')}
                  </span>
                  <Segmented<'30-60' | '60-90' | '90-120'>
                    labelledBy={ids.dur}
                    value={durationKey}
                    onChange={setDurationKey}
                    options={DURATIONS.map((d) => ({ value: d.value, label: t(d.label), disabled: busy }))}
                  />
                </div>
                <div className="qr-fieldset">
                  <span className="qr-label" id={ids.count}>
                    {t('Jumlah klip')}
                  </span>
                  <Segmented<'3' | '5' | '8'>
                    labelledBy={ids.count}
                    value={countKey}
                    onChange={setCountKey}
                    options={COUNTS.map((c) => ({ value: c.value, label: c.label, disabled: busy }))}
                  />
                </div>
              </div>

              {mode === 'ai' && (
                <div className="qr-fieldset">
                  <span className="qr-label" id={ids.theme}>
                    {t('Fokus tema')}
                  </span>
                  <Segmented<RepurposeTheme>
                    labelledBy={ids.theme}
                    value={theme}
                    onChange={setTheme}
                    options={THEMES.map((th) => ({ value: th.value, label: t(th.label), disabled: busy }))}
                  />
                </div>
              )}

              <div className="rp-run">
                <button type="button" className="qr-btn qr-btn--primary" disabled={busy || sorted.length === 0} onClick={() => void runAnalyze()}>
                  <Icon name={candidates.length > 0 ? 'rotate-ccw' : 'scissors'} />
                  {candidates.length > 0 ? t('Cari ulang') : t('Cari momen')}
                </button>
                {analyzing && analyzeJob && (
                  <button type="button" className="qr-btn qr-btn--secondary" onClick={() => void window.api.jobs.cancel(analyzeJob.id)}>
                    {t('Batalkan')}
                  </button>
                )}
              </div>

              {analyzeJob && (analyzing || analyzeJob.status === 'failed') && (
                <>
                  <JobProgress job={analyzeJob} label={t('Mencari momen klip')} />
                  {analyzeJob.status === 'failed' && <ErrorAlert title={t('Pencarian momen gagal')} message={errorText(analyzeJob.error ?? '')} />}
                </>
              )}

              {analyzeNote && (
                <div className="qr-alert" role="status">
                  <Icon name="info" />
                  <div className="qr-alert__content">
                    <span className="qr-alert__body">{analyzeNote}</span>
                  </div>
                </div>
              )}

              {candidates.length > 0 && (
                <div className="stack">
                  <div className="be-head">
                    <span className="qr-label">{t('{n} kandidat klip ditemukan', { n: candidates.length })}</span>
                    <div className="card-actions">
                      <button type="button" className="qr-btn qr-btn--ghost qr-btn--sm" disabled={busy} onClick={() => setSelectedIds(candidates.map((c) => c.id))}>
                        {t('Pilih semua')}
                      </button>
                      <button type="button" className="qr-btn qr-btn--ghost qr-btn--sm" disabled={busy} onClick={() => setSelectedIds([])}>
                        {t('Kosongkan')}
                      </button>
                    </div>
                  </div>

                  <label className="qr-choice">
                    <input
                      type="checkbox"
                      className="qr-check"
                      checked={autoSplitOverflow}
                      disabled={busy}
                      onChange={(e) => setAutoSplitOverflow(e.target.checked)}
                    />
                    {t('Pecah otomatis ayat yang terlalu panjang untuk rasio baru')}
                  </label>

                  <ul className="rp-list">
                    {candidates.map((c, idx) => {
                      const checked = selectedIds.includes(c.id)
                      const isPlaying = playingId === c.id && audio.playing
                      const overflowN = clipOverflowCount(c)
                      return (
                        <li key={c.id} className={checked ? 'rp-card is-selected' : 'rp-card'}>
                          <div className="rp-card__top">
                            <input
                              type="checkbox"
                              className="qr-check"
                              aria-label={t('Pilih klip {title}', { title: c.title })}
                              checked={checked}
                              disabled={busy}
                              onChange={() => toggleCandidate(c.id)}
                            />
                            <span className="qr-field rp-card__title">
                              <input
                                type="text"
                                aria-label={t('Judul klip {n}', { n: idx + 1 })}
                                value={c.title}
                                disabled={busy}
                                onChange={(e) => updateTitle(c.id, e.target.value)}
                              />
                            </span>
                            <span className="qr-badge qr-badge--plain">{c.verseLabel}</span>
                            <span className="qr-badge qr-badge--plain">{formatDuration(c.toMs - c.fromMs)}</span>
                            <span className={c.source === 'ai' ? 'qr-badge qr-badge--accent' : 'qr-badge qr-badge--plain'}>
                              {c.source === 'ai' ? 'AI' : t('Otomatis')}
                            </span>
                          </div>

                          {(c.reason || c.theme || overflowN > 0 || c.warnings.length > 0) && (
                            <div className="rp-card__meta">
                              {c.theme && <span className="qr-badge qr-badge--plain">{c.theme}</span>}
                              {c.reason && <span className="rp-card__reason">{c.reason}</span>}
                              {overflowN > 0 && (
                                <span className="qr-badge qr-badge--warning">
                                  {autoSplitOverflow
                                    ? t('{n} segmen panjang akan dipecah otomatis', { n: overflowN })
                                    : t('{n} segmen terlalu panjang untuk {aspect}', { n: overflowN, aspect: targetAspect })}
                                </span>
                              )}
                              {c.warnings.map((w, wi) => (
                                <span key={wi} className="rp-card__warn">
                                  <Icon name="triangle-alert" size="sm" />
                                  {w}
                                </span>
                              ))}
                            </div>
                          )}

                          <div className="rp-card__foot">
                            <button
                              type="button"
                              className="qr-btn qr-btn--secondary qr-btn--sm"
                              disabled={!sourceAsset}
                              onClick={() => togglePlay(c)}
                            >
                              <Icon name={isPlaying ? 'pause' : 'play'} size="sm" />
                              {isPlaying ? t('Jeda') : t('Putar cuplikan')}
                            </button>
                            <span className="mono muted">{`${formatTime(c.fromMs)} – ${formatTime(c.toMs)}`}</span>
                            <span className="spacer" />
                            <div className="rp-nudge">
                              <button
                                type="button"
                                className="qr-btn qr-btn--ghost qr-btn--sm"
                                disabled={busy || c.fromSegIdx === 0}
                                title={t('Tambah 1 segmen di awal')}
                                onClick={() => nudgeCandidate(c.id, 'from', -1)}
                              >
                                {t('Awal -')}
                              </button>
                              <button
                                type="button"
                                className="qr-btn qr-btn--ghost qr-btn--sm"
                                disabled={busy || c.fromSegIdx >= c.toSegIdx}
                                title={t('Kurangi 1 segmen di awal')}
                                onClick={() => nudgeCandidate(c.id, 'from', 1)}
                              >
                                {t('Awal +')}
                              </button>
                              <button
                                type="button"
                                className="qr-btn qr-btn--ghost qr-btn--sm"
                                disabled={busy || c.toSegIdx <= c.fromSegIdx}
                                title={t('Kurangi 1 segmen di akhir')}
                                onClick={() => nudgeCandidate(c.id, 'to', -1)}
                              >
                                {t('Akhir -')}
                              </button>
                              <button
                                type="button"
                                className="qr-btn qr-btn--ghost qr-btn--sm"
                                disabled={busy || c.toSegIdx >= sorted.length - 1}
                                title={t('Tambah 1 segmen di akhir')}
                                onClick={() => nudgeCandidate(c.id, 'to', 1)}
                              >
                                {t('Akhir +')}
                              </button>
                            </div>
                          </div>
                        </li>
                      )
                    })}
                  </ul>
                </div>
              )}

              {(creating || createJob?.status === 'failed') && (
                <>
                  <JobProgress job={createJob} label={t('Membuat proyek Shorts')} />
                  {createJob?.status === 'failed' && <ErrorAlert title={t('Gagal membuat klip')} message={errorText(createJob.error ?? '')} />}
                </>
              )}
            </div>
          ) : (
            <div className="stack">
              <div className="qr-fieldset">
                <span className="qr-label" id={ids.reframeAspect}>
                  {t('Rasio tujuan')}
                </span>
                <Segmented<Aspect>
                  labelledBy={ids.reframeAspect}
                  value={reframeAspect}
                  onChange={(a) => {
                    setReframeAspect(a)
                    setReframeTitle(`${project.title} (${a})`)
                  }}
                  options={ASPECTS.map((a) => ({ ...a, disabled: busy }))}
                />
              </div>

              <div className="qr-fieldset">
                <label className="qr-label" htmlFor={ids.reframeTitle}>
                  {t('Judul proyek salinan')}
                </label>
                <span className="qr-field">
                  <input
                    id={ids.reframeTitle}
                    type="text"
                    value={reframeTitle}
                    disabled={busy}
                    onChange={(e) => setReframeTitle(e.target.value)}
                  />
                </span>
              </div>

              {reframeInfo && (
                <div className="st-note stack">
                  <span className="qr-label">{t('Penyesuaian otomatis')}</span>
                  <p className="qr-help">
                    {reframeInfo.overlayCount > 0
                      ? t('{n} overlay akan disesuaikan ulang ke area aman rasio baru.', { n: reframeInfo.overlayCount })
                      : t('Belum ada overlay pada proyek ini.')}
                  </p>
                  {reframeInfo.backgroundWillCrop && (
                    <p className="qr-help">
                      {t('Latar media atau video sumber akan dipotong otomatis ke tengah agar memenuhi bingkai {aspect}.', { aspect: reframeAspect })}
                    </p>
                  )}
                  {reframeOverflowCount > 0 && (
                    <p className="qr-help exp-range__warn">
                      <Icon name="triangle-alert" size="sm" />
                      {t('{n} segmen terlihat terlalu panjang untuk {aspect}; kamu bisa memecahnya di langkah Teks setelah proyek dibuka.', {
                        n: reframeOverflowCount,
                        aspect: reframeAspect
                      })}
                    </p>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </Sheet>
  )
}
