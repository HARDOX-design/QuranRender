import { randomUUID } from 'node:crypto'
import { t } from '@shared/i18n'
import { sanitizePresetBackground, type CustomPreset } from '@shared/presets'
import { DEFAULT_STYLE, type StyleSettings } from '@shared/style'
import type { Background } from '@shared/types'
import { getDb } from './db'
import { handle } from './ipc'

const MAX_NAME_LENGTH = 60

interface PresetRow {
  id: string
  name: string
  data_json: string
  created_at: number
  updated_at: number
}

interface StoredPresetData {
  style: StyleSettings
  background: Background
}

const toCustomPreset = (r: PresetRow): CustomPreset => {
  const data = JSON.parse(r.data_json) as StoredPresetData
  return {
    id: r.id,
    name: r.name,
    description: '',
    style: { ...DEFAULT_STYLE, ...data.style, presetId: r.id },
    background: sanitizePresetBackground(data.background),
    custom: true,
    createdAt: r.created_at,
    updatedAt: r.updated_at
  }
}

export function listCustomPresets(): CustomPreset[] {
  const rows = getDb()
    .prepare('SELECT id, name, data_json, created_at, updated_at FROM custom_presets ORDER BY updated_at DESC')
    .all() as PresetRow[]
  return rows.map(toCustomPreset)
}

export function saveCustomPreset(input: {
  id?: string
  name: string
  style: StyleSettings
  background: Background
}): CustomPreset {
  const name = input.name.trim().slice(0, MAX_NAME_LENGTH)
  if (!name) throw new Error(t('Nama preset tidak boleh kosong.'))

  const db = getDb()
  const now = Date.now()
  const id = input.id?.trim()
  if (id) {
    const existing = db
      .prepare('SELECT id, created_at FROM custom_presets WHERE id = ?')
      .get(id) as { id: string; created_at: number } | undefined
    if (!existing) throw new Error(t('Preset tidak ditemukan.'))
    const data: StoredPresetData = {
      style: { ...DEFAULT_STYLE, ...input.style, presetId: id },
      background: sanitizePresetBackground(input.background)
    }
    db.prepare('UPDATE custom_presets SET name = ?, data_json = ?, updated_at = ? WHERE id = ?').run(
      name,
      JSON.stringify(data),
      now,
      id
    )
    return {
      id,
      name,
      description: '',
      style: data.style,
      background: data.background,
      custom: true,
      createdAt: existing.created_at,
      updatedAt: now
    }
  }

  const newId = `custom:${randomUUID()}`
  const data: StoredPresetData = {
    style: { ...DEFAULT_STYLE, ...input.style, presetId: newId },
    background: sanitizePresetBackground(input.background)
  }
  db.prepare(
    'INSERT INTO custom_presets (id, name, data_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
  ).run(newId, name, JSON.stringify(data), now, now)
  return {
    id: newId,
    name,
    description: '',
    style: data.style,
    background: data.background,
    custom: true,
    createdAt: now,
    updatedAt: now
  }
}

export function removeCustomPreset(id: string): void {
  getDb().prepare('DELETE FROM custom_presets WHERE id = ?').run(id)
}

export function registerPresetsIpc(): void {
  handle('presets', 'list', () => listCustomPresets())
  handle('presets', 'save', (input) => saveCustomPreset(input))
  handle('presets', 'remove', (id) => removeCustomPreset(id))
}
