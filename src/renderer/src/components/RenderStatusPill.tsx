import { t } from '@shared/i18n'
import { useJobs } from '../store/jobs'
import { Icon } from './ui'

/** Global header pill showing background export progress, queue count, or recent completion. */
export function RenderStatusPill({ compact = false }: { compact?: boolean }) {
  const items = useJobs((s) => s.items)
  const dismissed = useJobs((s) => s.dismissed)
  const openQueue = useJobs((s) => s.openQueue)

  const list = Object.values(items).filter((j) => !dismissed[j.id])
  const active = list.filter((j) => j.status === 'running' || j.status === 'queued')
  const running = active.find((j) => j.status === 'running') ?? active[0]
  const done = list.filter((j) => j.status === 'done')
  const failed = list.filter((j) => j.status === 'failed')

  if (active.length === 0 && done.length === 0 && failed.length === 0) return null

  if (running) {
    const pct = Math.round(running.progress * 100)
    const full = active.length > 1 ? t('Merender {n} antrean · {pct}%', { n: active.length, pct }) : t('Merender {pct}%', { pct })
    const label = compact ? (active.length > 1 ? `${pct}% · ${active.length}` : `${pct}%`) : full
    return (
      <button type="button" className="qr-btn qr-btn--secondary qr-btn--sm render-pill is-running" onClick={openQueue} title={full} aria-label={t('Buka antrean render: {label}', { label: full })}>
        <span className="qr-spin" aria-hidden="true" />
        <span>{label}</span>
      </button>
    )
  }

  if (failed.length > 0) {
    const full = t('Render gagal')
    return (
      <button type="button" className="qr-btn qr-btn--secondary qr-btn--sm render-pill is-error" onClick={openQueue} title={full} aria-label={full}>
        <Icon name="circle-alert" size="sm" />
        <span>{compact ? t('Gagal') : full}</span>
      </button>
    )
  }

  const full = done.length > 1 ? t('{n} ekspor selesai', { n: done.length }) : t('Ekspor selesai')
  const label = compact ? (done.length > 1 ? t('{n} selesai', { n: done.length }) : t('Selesai')) : full
  return (
    <button type="button" className="qr-btn qr-btn--secondary qr-btn--sm render-pill is-done" onClick={openQueue} title={full} aria-label={full}>
      <Icon name="circle-check" size="sm" />
      <span>{label}</span>
    </button>
  )
}
