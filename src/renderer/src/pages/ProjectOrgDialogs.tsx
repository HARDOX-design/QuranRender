import { useId, useState } from 'react'
import { t } from '@shared/i18n'
import type { ProjectSummary } from '@shared/types'
import { Icon, Sheet } from '../components/ui'
import { errorText } from '../lib/format'
import { toast } from '../store/app'

export function DuplicateProjectSheet({
  project,
  collections,
  onClose,
  onCreated
}: {
  project: ProjectSummary
  collections: string[]
  onClose: () => void
  onCreated: (copy: ProjectSummary, openAfter: boolean) => void
}) {
  const ids = { title: useId(), coll: useId(), list: useId(), open: useId() }
  const defaultTitle = t('{title} (salinan)', { title: project.title })
  const [title, setTitle] = useState(defaultTitle)
  const [collection, setCollection] = useState(project.collection ?? '')
  const [openAfter, setOpenAfter] = useState(false)
  const [busy, setBusy] = useState(false)

  const submit = async () => {
    if (busy) return
    setBusy(true)
    try {
      const copy = await window.api.projects.duplicate(project.id, {
        title: title.trim() || defaultTitle,
        collection: collection.trim() || null
      })
      onCreated(copy, openAfter)
    } catch (e) {
      toast('error', errorText(e))
      setBusy(false)
    }
  }

  return (
    <Sheet
      title={t('Duplikat proyek')}
      size="sm"
      onClose={busy ? () => {} : onClose}
      footer={
        <>
          <button type="button" className="qr-btn qr-btn--secondary" disabled={busy} onClick={onClose}>
            {t('Batal')}
          </button>
          <button
            type="button"
            className={`qr-btn qr-btn--primary${busy ? ' is-loading' : ''}`}
            disabled={busy}
            onClick={() => void submit()}
          >
            <Icon name="copy" />
            {busy ? t('Menduplikat…') : t('Duplikat')}
          </button>
        </>
      }
    >
      <p className="qr-help">{t('Salinan baru akan membawa rekaman, segmen, terjemahan, gaya, dan overlay dari “{title}”.', { title: project.title })}</p>
      <div className="qr-fieldset">
        <label className="qr-label" htmlFor={ids.title}>
          {t('Nama salinan')}
        </label>
        <span className="qr-field">
          <input
            id={ids.title}
            data-autofocus
            value={title}
            placeholder={defaultTitle}
            disabled={busy}
            onChange={(e) => setTitle(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !busy) void submit()
            }}
          />
        </span>
      </div>
      <div className="qr-fieldset">
        <label className="qr-label" htmlFor={ids.coll}>
          {t('Koleksi (opsional)')}
        </label>
        <span className="qr-field">
          <input
            id={ids.coll}
            list={collections.length > 0 ? ids.list : undefined}
            value={collection}
            placeholder={t('Contoh: Live Streaming, Ramadhan')}
            disabled={busy}
            onChange={(e) => setCollection(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !busy) void submit()
            }}
          />
        </span>
        {collections.length > 0 && (
          <datalist id={ids.list}>
            {collections.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
        )}
      </div>
      <label className="qr-choice" htmlFor={ids.open}>
        <input id={ids.open} type="checkbox" className="qr-check" checked={openAfter} disabled={busy} onChange={(e) => setOpenAfter(e.target.checked)} />
        <span>{t('Langsung buka setelah diduplikat')}</span>
      </label>
    </Sheet>
  )
}

export function CollectionSheet({
  project,
  collections,
  onClose,
  onSaved
}: {
  project: ProjectSummary
  collections: string[]
  onClose: () => void
  onSaved: (updated: ProjectSummary) => void
}) {
  const ids = { coll: useId(), list: useId() }
  const [collection, setCollection] = useState(project.collection ?? '')
  const [busy, setBusy] = useState(false)
  const trimmed = collection.trim()

  const save = async (next: string | null) => {
    if (busy) return
    setBusy(true)
    try {
      const updated = await window.api.projects.organize(project.id, { collection: next })
      onSaved(updated)
    } catch (e) {
      toast('error', errorText(e))
      setBusy(false)
    }
  }

  return (
    <Sheet
      title={t('Atur koleksi')}
      size="sm"
      onClose={busy ? () => {} : onClose}
      footer={
        <>
          <button type="button" className="qr-btn qr-btn--secondary" disabled={busy} onClick={onClose}>
            {t('Batal')}
          </button>
          {project.collection && (
            <button type="button" className="qr-btn qr-btn--secondary" disabled={busy} onClick={() => void save(null)}>
              {t('Keluarkan')}
            </button>
          )}
          <button type="button" className="qr-btn qr-btn--primary" disabled={busy} onClick={() => void save(trimmed || null)}>
            <Icon name="check" />
            {t('Simpan')}
          </button>
        </>
      }
    >
      <p className="qr-help">{t('Kelompokkan “{title}” ke dalam koleksi atau seri agar mudah dicari.', { title: project.title })}</p>
      <div className="qr-fieldset">
        <label className="qr-label" htmlFor={ids.coll}>
          {t('Nama koleksi')}
        </label>
        <span className="qr-field">
          <input
            id={ids.coll}
            data-autofocus
            list={collections.length > 0 ? ids.list : undefined}
            value={collection}
            placeholder={t('Contoh: Live Streaming, Ramadhan')}
            disabled={busy}
            onChange={(e) => setCollection(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !busy) void save(trimmed || null)
            }}
          />
        </span>
        {collections.length > 0 && (
          <datalist id={ids.list}>
            {collections.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
        )}
      </div>
      {collections.length > 0 && (
        <div className="qr-fieldset">
          <span className="qr-label">{t('Koleksi yang ada')}</span>
          <div className="pl-coll-picks">
            {collections.map((c) => (
              <button
                key={c}
                type="button"
                className="qr-btn qr-btn--secondary qr-btn--sm"
                aria-pressed={trimmed === c}
                disabled={busy}
                onClick={() => setCollection(c)}
              >
                <Icon name="folder" size="sm" />
                {c}
              </button>
            ))}
          </div>
        </div>
      )}
    </Sheet>
  )
}
