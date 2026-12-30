import { t } from '@shared/i18n'
import { app, ipcMain, shell } from 'electron'
import type { StudioApi } from '@shared/api'
import { registerExportIpc } from './exporter'
import { cancelJob, pauseJob, resumeJob } from './jobs'
import { aiReady, testAi } from './ai'
import { cliStatus } from './cli'
import { registerImageIpc } from './imagegen'
import { registerPresetsIpc } from './presets'
import { registerPublishIpc } from './publish'
import { registerQuranIpc } from './quran'
import { registerRepurposeIpc } from './repurpose'
import { bundle, createProject, duplicateProject, listProjects, organizeProject, recentExportJobs, removeProject, saveProject } from './repo'
import {
  aiKeyStatus,
  alignerTokenStatus,
  clearAiKey,
  clearAlignerToken,
  clearWhisperKey,
  getSettings,
  setAiKey,
  setAlignerToken,
  setSettings,
  setWhisperKey,
  whisperKeyStatus
} from './settings'
import { registerSourcesIpc } from './sources'
import { registerAmbientIpc } from './ambient'
import { registerSpectrumIpc } from './spectrum'
import { registerStockIpc } from './stock'
import { registerStorageIpc } from './storage'
import { registerSyncIpc } from './sync'
import { registerTextIpc } from './text'
import { registerUpdaterIpc } from './updater'

type Group = Exclude<keyof StudioApi, 'files' | 'on'>
type Fn = (...args: never[]) => unknown

/** Typed ipcMain.handle for `${group}:${method}`; the handler gets exactly the renderer's arguments. */
export function handle<G extends Group, M extends keyof StudioApi[G]>(
  group: G,
  method: M,
  fn: StudioApi[G][M] extends Fn ? (...args: Parameters<StudioApi[G][M]>) => ReturnType<StudioApi[G][M]> | Awaited<ReturnType<StudioApi[G][M]>> : never
): void {
  ipcMain.handle(`${group}:${String(method)}`, (_e, ...args) => (fn as unknown as (...a: unknown[]) => unknown)(...args))
}

export function registerIpc(): void {
  handle('projects', 'list', () => listProjects())
  handle('projects', 'create', (init) => createProject(init))
  handle('projects', 'get', (id) => bundle(id))
  handle('projects', 'save', (p) => saveProject(p))
  handle('projects', 'remove', (id) => removeProject(id))
  handle('projects', 'duplicate', (id, options) => duplicateProject(id, options))
  handle('projects', 'organize', (id, patch) => organizeProject(id, patch))

  handle('settings', 'get', () => getSettings())
  handle('settings', 'set', (patch) => setSettings(patch))
  handle('settings', 'aiReady', () => aiReady())
  handle('settings', 'aiKey', () => aiKeyStatus())
  handle('settings', 'setAiKey', (key) => {
    if (!key.trim()) throw new Error(t('Kunci AI kosong.'))
    setAiKey(key.trim())
    return aiKeyStatus()
  })
  handle('settings', 'clearAiKey', () => {
    clearAiKey()
    return aiKeyStatus()
  })
  handle('settings', 'alignerToken', () => alignerTokenStatus())
  handle('settings', 'setAlignerToken', (token) => {
    if (!token.trim()) throw new Error(t('Token Hugging Face kosong.'))
    setAlignerToken(token.trim())
    return alignerTokenStatus()
  })
  handle('settings', 'clearAlignerToken', () => {
    clearAlignerToken()
    return alignerTokenStatus()
  })
  handle('settings', 'whisperKey', () => whisperKeyStatus())
  handle('settings', 'setWhisperKey', (key) => {
    if (!key.trim()) throw new Error(t('Kunci API Whisper kosong.'))
    setWhisperKey(key.trim())
    return whisperKeyStatus()
  })
  handle('settings', 'clearWhisperKey', () => {
    clearWhisperKey()
    return whisperKeyStatus()
  })
  handle('settings', 'testAi', () => testAi())
  handle('settings', 'cliStatus', () => cliStatus(true))

  handle('jobs', 'list', () => recentExportJobs())
  handle('jobs', 'cancel', (id) => cancelJob(id))
  handle('jobs', 'pause', (id) => pauseJob(id))
  handle('jobs', 'resume', (id) => resumeJob(id))

  handle('app', 'openExternal', async (url) => {
    if (!/^https:\/\//i.test(url)) throw new Error(t('Hanya alamat https yang bisa dibuka.'))
    await shell.openExternal(url)
  })
  handle('app', 'version', () => app.getVersion())

  registerQuranIpc()
  registerPresetsIpc()
  registerSourcesIpc()
  registerSyncIpc()
  registerTextIpc()
  registerExportIpc()
  registerPublishIpc()
  registerStockIpc()
  registerImageIpc()
  registerSpectrumIpc()
  registerAmbientIpc()
  registerStorageIpc()
  registerUpdaterIpc()
  registerRepurposeIpc()
}
