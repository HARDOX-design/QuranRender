import { useEffect, useId, useState } from 'react'
import { t } from '@shared/i18n'
import type { AlignProvider } from '@shared/types'
import { ErrorAlert, Icon, JobProgress } from '../../../components/ui'
import { errorText } from '../../../lib/format'
import { confirmDialog, toast, useApp } from '../../../store/app'
import { useActiveJob, useProject } from '../../../store/project'

type Model = 'base' | 'large'

const DEFAULT_QUA_URL = 'https://hetchyy-quranic-universal-aligner.hf.space'

function isLocalEndpoint(url: string): boolean {
  try {
    return ['localhost', '127.0.0.1', '::1'].includes(new URL(url).hostname)
  } catch {
    return false
  }
}

/** "Sinkron otomatis (AI)": runs the cloud aligner (QUA or Whisper API) over the source and shows its progress or last failure. */
export function AlignPanel() {
  const isDua = useProject((s) => !!s.project?.dua)
  const projectId = useProject((s) => s.project?.id)
  const go = useApp((s) => s.go)
  const providerId = useId()
  const modelId = useId()
  const [provider, setProvider] = useState<AlignProvider>('qua')
  const [model, setModel] = useState<Model>('base')
  const [setupState, setSetupState] = useState({ loaded: false, quaConfigured: false, whisperConfigured: false })
  const [dismissed, setDismissed] = useState<string | null>(null)
  const active = useActiveJob('align')
  const last = useProject((s) =>
    Object.values(s.jobs)
      .filter((j) => j.kind === 'align')
      .sort((a, b) => b.createdAt - a.createdAt)[0]
  )

  useEffect(() => {
    let live = true
    void Promise.all([
      window.api.settings.get(),
      window.api.settings.alignerToken(),
      window.api.settings.whisperKey(),
      window.api.settings.aiKey()
    ]).then(([st, hfToken, whisperKey, aiKey]) => {
      if (!live) return
      if (st.alignProvider === 'qua' || st.alignProvider === 'whisper') setProvider(st.alignProvider)
      const quaServer = (st.alignerUrl?.trim() || DEFAULT_QUA_URL).replace(/\/+$/, '')
      const quaConfigured = quaServer !== DEFAULT_QUA_URL || hfToken.configured || aiKey.configured
      const whisperUrl = st.whisperBaseUrl?.trim() || st.aiBaseUrl || ''
      const whisperConfigured = Boolean(whisperUrl) && (whisperKey.configured || aiKey.configured || isLocalEndpoint(whisperUrl))
      setSetupState({ loaded: true, quaConfigured, whisperConfigured })
    })
    return () => {
      live = false
    }
  }, [])

  if (isDua) {
    return (
      <section className="sync-ai stack" aria-labelledby="sync-ai-title">
        <h2 className="pn-h" id="sync-ai-title">
          {t('Sinkronisasi doa')}
        </h2>
        <p className="pn-note">{t('Audio dan teks doa dari OpenDua sudah terpasang. Bila doanya panjang, belah segmen di pemutar atau di langkah Teks.')}</p>
      </section>
    )
  }

  const start = async () => {
    const st = useProject.getState()
    if (!st.project) return
    if (st.project.segments.length > 0) {
      const ok = await confirmDialog({
        title: t('Ganti segmen yang ada?'),
        body: t(
          'Proyek ini sudah punya {n} segmen. Sinkron otomatis akan menggantinya dengan hasil baru, termasuk suntingan waktu dan terjemahan per segmen. Anda masih bisa membatalkannya dengan Urungkan.',
          { n: st.project.segments.length }
        ),
        confirmLabel: t('Ganti segmen'),
        danger: true
      })
      if (!ok) return
    }
    try {
      await st.flush()
      const job = await window.api.sync.align(st.project.id, model, provider)
      useProject.getState().upsertJob(job)
    } catch (e) {
      toast('error', errorText(e))
    }
  }

  const needsSetup = setupState.loaded && (provider === 'qua' ? !setupState.quaConfigured : !setupState.whisperConfigured)
  const failed = last && last.status === 'failed' && last.id !== dismissed ? last : null
  const done = last && last.status === 'done' && last.message && last.id !== dismissed ? last : null

  return (
    <section className="sync-ai stack" aria-labelledby="sync-ai-title">
      <h2 className="pn-h" id="sync-ai-title">
        {t('Sinkron otomatis (AI)')}
      </h2>
      <div className="qr-fieldset">
        <label className="qr-label" htmlFor={providerId}>
          {t('Layanan penyelaras')}
        </label>
        <span className="qr-field">
          <select id={providerId} value={provider} onChange={(e) => setProvider(e.target.value as AlignProvider)}>
            <option value="qua">QUA (HF Space)</option>
            <option value="whisper">Whisper API</option>
          </select>
        </span>
      </div>
      {provider === 'qua' && (
        <div className="qr-fieldset">
          <label className="qr-label" htmlFor={modelId}>
            {t('Model penyelaras')}
          </label>
          <span className="qr-field">
            <select id={modelId} value={model} onChange={(e) => setModel(e.target.value as Model)}>
              <option value="base">{t('Base (lebih cepat)')}</option>
              <option value="large">{t('Large (lebih teliti)')}</option>
            </select>
          </span>
        </div>
      )}
      {needsSetup && (
        <>
          <p className="pn-note">
            {provider === 'qua'
              ? t('Audio dikirim ke server Quranic Universal Aligner (bawaan: Hugging Face Space publik, bisa diganti ke server sendiri di Pengaturan).')
              : t('Audio ditranskripsi lewat Whisper API (Groq / OpenAI) lalu dicocokkan secara lokal ke teks quran.db.')}
          </p>
          <button
            type="button"
            className="bp-link"
            onClick={() => go({ name: 'settings', back: projectId ? { name: 'project', id: projectId } : { name: 'home' } })}
          >
            {t('Atur server & kunci di Pengaturan')}
          </button>
        </>
      )}
      <button type="button" className="qr-btn qr-btn--primary" disabled={!!active} onClick={() => void start()}>
        <Icon name="audio-waveform" />
        {t('Mulai sinkron otomatis')}
      </button>
      <JobProgress job={active} label={t('Menyinkronkan')} />
      {!active && failed && (
        <ErrorAlert title={t('Sinkron otomatis gagal')} message={failed.error ?? t('Terjadi kesalahan.')} onClose={() => setDismissed(failed.id)} />
      )}
      {!active && done && (
        <div className="qr-alert qr-alert--success" role="status">
          <Icon name="circle-check" />
          <div className="qr-alert__content">
            <span className="qr-alert__body">{done.message}</span>
          </div>
          <span className="qr-alert__actions">
            <button type="button" className="qr-btn qr-btn--ghost qr-btn--sm" onClick={() => setDismissed(done.id)}>
              {t('Tutup')}
            </button>
          </span>
        </div>
      )}
    </section>
  )
}
